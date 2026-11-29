#!/usr/bin/env python3
"""Start an isolated local app process with Polygon disabled and run the E2E flow."""

from __future__ import annotations

import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time

import requests

ROOT = Path(__file__).resolve().parents[2]


def required_env(names: list[str]) -> None:
    missing = [name for name in names if not os.environ.get(name)]
    if missing:
        raise SystemExit(
            "Variáveis obrigatórias ausentes: " + ", ".join(missing)
            + ". Consulte tests/e2e/README.md."
        )


def wait_until_ready(base_url: str, process: subprocess.Popen[bytes]) -> None:
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError("O processo local de teste terminou antes de ficar pronto.")
        try:
            response = requests.get(f"{base_url}/login", timeout=2)
            if response.status_code == 200:
                return
        except requests.RequestException:
            pass
        time.sleep(0.5)
    raise TimeoutError("O aplicativo local de teste não ficou pronto em 90 segundos.")


def main() -> int:
    required_env(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"])

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = int(sock.getsockname()[1])

    base_url = f"http://127.0.0.1:{port}"
    env = os.environ.copy()
    # This is a hard safety boundary: the child app cannot sign a Polygon transaction.
    env["POLYGON_PRIVATE_KEY"] = ""
    env["ELOOP_E2E_DISABLE_ONCHAIN"] = "1"
    env["ELOOP_E2E_BASE_URL"] = base_url
    env["PYTHONUNBUFFERED"] = "1"

    log_path = Path("/tmp/eloop-e2e-vite.log")
    with log_path.open("wb") as log:
        process = subprocess.Popen(
            [
                "node",
                str(ROOT / "node_modules/vite/bin/vite.js"),
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--strictPort",
            ],
            cwd=ROOT,
            env=env,
            stdout=log,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        try:
            wait_until_ready(base_url, process)
            completed = subprocess.run(
                [sys.executable, str(ROOT / "tests/e2e/eloop_flow.py")],
                cwd=ROOT,
                env=env,
                check=False,
            )
            return completed.returncode
        finally:
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)


if __name__ == "__main__":
    raise SystemExit(main())
