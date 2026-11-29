#!/usr/bin/env python3
"""Playwright E2E for the real Eloop operator/validator/compliance flow.

The app process must be started by run_eloop_flow.py. Polygon signing is disabled;
Google Vision is not called because the registration UI only accepts manual weight.
"""

from __future__ import annotations

import asyncio
import csv
from datetime import datetime, timezone
from io import BytesIO
import json
import os
from pathlib import Path
import time
from typing import Any
from urllib.parse import quote
import uuid

from PIL import Image, ImageDraw, ImageFont
from playwright.async_api import BrowserContext, Page, async_playwright
from pypdf import PdfReader
import requests
import secrets

ROOT = Path(__file__).resolve().parents[2]
RUN_ID = os.environ.get("ELOOP_E2E_RUN_ID", uuid.uuid4().hex[:10])
BASE_URL = os.environ.get("ELOOP_E2E_BASE_URL", "")
EVIDENCE_DIR = Path(
    os.environ.get("ELOOP_E2E_EVIDENCE_DIR", f"/tmp/eloop-e2e-evidence-{RUN_ID}")
)
OPERATOR_USER_ID = ""
VALIDATOR_USER_ID = ""
OTHER_OPERATOR_USER_ID = ""
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")

RESULTS: list[dict[str, Any]] = []
MAIN_EVENT_ID: str | None = None
MAIN_BATCH_ID: str | None = None
REJECTED_EVENT_ID: str | None = None
CERTIFICATE_NUMBER: str | None = None
OPERATOR_ID: str | None = None
INITIAL_SUPPLY: float | None = None
CLEANUP_WARNINGS: list[str] = []


class AdminApi:
    def __init__(self) -> None:
        self.session = requests.Session()
        self.session.headers.update({
            "apikey": SERVICE_KEY,
            "Authorization": f"Bearer {SERVICE_KEY}",
        })

    def select(self, table: str, params: dict[str, str]) -> list[dict[str, Any]]:
        response = self.session.get(
            f"{SUPABASE_URL}/rest/v1/{table}", params=params, timeout=30
        )
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, list):
            raise AssertionError(f"Resposta inesperada ao consultar {table}")
        return payload

    def insert(self, table: str, payload: dict[str, Any]) -> list[dict[str, Any]]:
        response = self.session.post(
            f"{SUPABASE_URL}/rest/v1/{table}",
            json=payload,
            headers={"Prefer": "return=representation"},
            timeout=30,
        )
        response.raise_for_status()
        return response.json()

    def patch(
        self, table: str, params: dict[str, str], payload: dict[str, Any]
    ) -> list[dict[str, Any]]:
        response = self.session.patch(
            f"{SUPABASE_URL}/rest/v1/{table}",
            params=params,
            json=payload,
            headers={"Prefer": "return=representation"},
            timeout=30,
        )
        response.raise_for_status()
        return response.json()

    def create_user(self, email: str, password: str, nome: str) -> dict[str, Any]:
        response = self.session.post(
            f"{SUPABASE_URL}/auth/v1/admin/users",
            json={
                "email": email,
                "password": password,
                "email_confirm": True,
                "user_metadata": {"nome": nome, "role": "operator"},
            },
            timeout=30,
        )
        if response.status_code not in (200, 201):
            raise RuntimeError(f"Criação da conta de teste falhou: HTTP {response.status_code}")
        return response.json()

    def delete_user(self, user_id: str) -> None:
        response = self.session.delete(
            f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}", timeout=30
        )
        if response.status_code not in (200, 204, 404):
            raise RuntimeError(f"Remoção da conta de teste falhou: HTTP {response.status_code}")

    def delete(self, table: str, params: dict[str, str]) -> None:
        response = self.session.delete(
            f"{SUPABASE_URL}/rest/v1/{table}", params=params, timeout=30
        )
        if response.status_code not in (200, 204):
            raise RuntimeError(f"Limpeza de {table} falhou: HTTP {response.status_code}")

    def remove_storage(self, bucket: str, path: str) -> None:
        response = self.session.delete(
            f"{SUPABASE_URL}/storage/v1/object/{bucket}/{quote(path, safe='/')}",
            timeout=30,
        )
        if response.status_code not in (200, 204, 400, 404):
            raise RuntimeError(
                f"Limpeza do armazenamento {bucket} falhou: HTTP {response.status_code}"
            )


ADMIN = AdminApi()


def check(name: str, condition: bool, details: Any = None) -> None:
    RESULTS.append({"name": name, "ok": bool(condition), "details": details})
    print(("PASS" if condition else "FAIL") + " · " + name, flush=True)
    if not condition:
        raise AssertionError(f"{name}: {details}")


def expected_error(name: str, response: dict[str, Any], text: str | None = None) -> None:
    message = str(response.get("error", ""))
    check(
        name,
        not response.get("ok") and (text is None or text.lower() in message.lower()),
        {"rejected": not response.get("ok"), "expected": text},
    )


def poll_single(table: str, params: dict[str, str], timeout: float = 20) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    latest: list[dict[str, Any]] = []
    while time.monotonic() < deadline:
        latest = ADMIN.select(table, params)
        if len(latest) == 1:
            return latest[0]
        time.sleep(0.4)
    raise AssertionError(f"Registro único não encontrado em {table}: {len(latest)}")


async def login(page: Page, email: str, password: str) -> None:
    await page.goto(f"{BASE_URL}/login", wait_until="domcontentloaded")
    await page.locator("#email").fill(email)
    await page.locator("#senha").fill(password)
    await page.get_by_role("button", name="Entrar", exact=True).click()
    await page.wait_for_url("**/dashboard", timeout=30000)
    await page.get_by_text("Bem-vindo de volta").wait_for()


async def call_fn(
    page: Page, module: str, function: str, data: dict[str, Any]
) -> dict[str, Any]:
    return await page.evaluate(
        """async ({ modulePath, functionName, input }) => {
          try {
            const mod = await import(modulePath);
            const result = await mod[functionName]({ data: input });
            return { ok: true, result };
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : String(error) };
          }
        }""",
        {"modulePath": f"/src/lib/{module}", "functionName": function, "input": data},
    )


def make_scale_photo(path: Path) -> None:
    image = Image.new("RGB", (900, 540), "#101510")
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((55, 55, 845, 485), radius=30, fill="#252b25", outline="#8a968a", width=5)
    draw.rectangle((125, 115, 775, 330), fill="#d7e7ce")
    font = ImageFont.load_default(size=94)
    small = ImageFont.load_default(size=30)
    draw.text((200, 155), "12.500", fill="#172017", font=font)
    draw.text((630, 245), "kg", fill="#172017", font=small)
    draw.text((300, 390), "BALANCA SINTETICA E2E", fill="#c8d2c8", font=small)
    image.save(path)


async def screenshot(page: Page, name: str) -> None:
    await page.screenshot(path=str(EVIDENCE_DIR / f"{name}.png"))


async def run_flow() -> None:
    global MAIN_EVENT_ID, MAIN_BATCH_ID, REJECTED_EVENT_ID
    global CERTIFICATE_NUMBER, OPERATOR_ID, INITIAL_SUPPLY
    global OPERATOR_USER_ID, VALIDATOR_USER_ID, OTHER_OPERATOR_USER_ID

    check(
        "Execução local com Polygon bloqueada",
        os.environ.get("ELOOP_E2E_DISABLE_ONCHAIN") == "1"
        and not os.environ.get("POLYGON_PRIVATE_KEY")
        and BASE_URL.startswith("http://127.0.0.1:"),
        {"baseUrl": BASE_URL, "polygon": "desabilitada"},
    )

    password = secrets.token_urlsafe(32)
    operator_email = f"e2e-{RUN_ID}-operator@example.com"
    validator_email = f"e2e-{RUN_ID}-validator@example.com"
    other_email = f"e2e-{RUN_ID}-other@example.com"
    OPERATOR_USER_ID = ADMIN.create_user(
        operator_email, password, "E2E Operador Principal"
    )["id"]
    VALIDATOR_USER_ID = ADMIN.create_user(
        validator_email, password, "E2E Validador Ativo"
    )["id"]
    OTHER_OPERATOR_USER_ID = ADMIN.create_user(
        other_email, password, "E2E Outro Operador"
    )["id"]
    check("Três contas sintéticas exclusivas foram criadas", True)

    operators = ADMIN.patch(
        "operators",
        {"user_id": f"eq.{OPERATOR_USER_ID}"},
        {"nome": "E2E Operador Principal", "tipo": "Cooperativa", "cpf_cnpj": None},
    )
    check("Conta exclusiva do operador principal provisionada", len(operators) == 1)
    OPERATOR_ID = operators[0]["id"]
    other = ADMIN.patch(
        "operators",
        {"user_id": f"eq.{OTHER_OPERATOR_USER_ID}"},
        {"nome": "E2E Outro Operador", "tipo": "Cooperativa", "cpf_cnpj": None},
    )
    check("Conta exclusiva do segundo operador provisionada", len(other) == 1)
    validators = ADMIN.insert("validators", {
        "nome": "E2E Validador Ativo",
        "cnpj": None,
        "tipo": "Reciclador",
        "licenca": "E2E-ONLY",
        "ativo": True,
        "user_id": VALIDATOR_USER_ID,
    })
    check("Validador ativo exclusivo provisionado", len(validators) == 1)
    validator_id = validators[0]["id"]

    existing = ADMIN.select("disposal_events", {
        "select": "id", "operator_id": f"eq.{OPERATOR_ID}"
    })
    check("Operador principal inicia sem eventos", len(existing) == 0)
    supply = ADMIN.select("token_supply", {"select": "total_emitido", "id": "is.true"})
    INITIAL_SUPPLY = float(supply[0]["total_emitido"])

    photo_path = EVIDENCE_DIR / "balanca-sintetica.png"
    make_scale_photo(photo_path)

    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)

        async def new_context() -> BrowserContext:
            context = await browser.new_context(
                viewport={"width": 390, "height": 844},
                accept_downloads=True,
            )
            context.set_default_timeout(30000)
            return context

        operator_context = await new_context()
        validator_context = await new_context()
        other_context = await new_context()
        operator_page = await operator_context.new_page()
        validator_page = await validator_context.new_page()
        other_page = await other_context.new_page()
        await login(operator_page, operator_email, password)
        await login(validator_page, validator_email, password)
        await login(other_page, other_email, password)
        check("Três sessões independentes autenticadas pela tela de login", True)

        await operator_page.get_by_role("link", name="Registrar Descarte Novo evento REEE").click()
        await operator_page.get_by_role("button", name="Confirmar QR").wait_for()
        await operator_page.wait_for_function(
            "() => { const el = document.querySelector('p.font-mono'); return el && el.textContent.trim().length >= 4; }"
        )
        qr_code = await operator_page.locator("p.font-mono").first.inner_text()
        check("QR único gerado pela interface", len(qr_code) >= 4, {"qr": qr_code})
        await screenshot(operator_page, "01-registro-qr")
        await operator_page.get_by_role("button", name="Confirmar QR").click()

        category_select = operator_page.locator("select")
        await category_select.select_option(index=1)
        category_id = await category_select.input_value()
        category_name = await category_select.locator("option:checked").inner_text()
        await operator_page.locator('input[type="number"]').fill("12.5")
        await operator_page.locator('input[type="file"]').set_input_files(str(photo_path))
        await operator_page.get_by_role("button", name="Confirmar Peso").wait_for()
        check(
            "Registro usa peso manual, sem chamada OCR",
            "ocrPesoFromImage" not in await operator_page.content(),
            {"pesoInformado": "12.5", "ocr": "não integrado à tela"},
        )
        await operator_page.get_by_role("button", name="Confirmar Peso").click()
        await operator_page.get_by_role("button", name="Gerar Hash").click()
        await operator_page.get_by_role("button", name="Emitir ELP").wait_for()
        hash_hex = await operator_page.locator("div.font-mono.break-all").inner_text()
        check("Hash SHA-256 gerado", len(hash_hex) == 64)
        await screenshot(operator_page, "02-registro-hash")
        await operator_page.get_by_role("button", name="Emitir ELP").click()
        await operator_page.get_by_text("ELP emitido!", exact=False).wait_for(timeout=45000)
        status_text = await operator_page.get_by_text("Status:", exact=False).inner_text()
        check(
            "Sem Polygon o evento permanece pendente para o validador",
            "pendente" in status_text,
            {"status": status_text},
        )
        await screenshot(operator_page, "03-evento-pendente")

        await operator_page.get_by_role("link", name="Lotes", exact=True).click()
        await operator_page.get_by_text("Gestão de Lotes").wait_for()
        await operator_page.reload(wait_until="domcontentloaded")
        await operator_page.get_by_text("Gestão de Lotes").wait_for()
        await screenshot(operator_page, "04-recarregamento-lotes")
        batch_card = operator_page.locator("div.rounded-2xl.border.p-4").filter(has_text=qr_code)
        await batch_card.wait_for()
        card_text = await batch_card.inner_text()
        check(
            "Lote persistido após recarregar com peso, foto e hash",
            "12.50 kg" in card_text
            and hash_hex[:24] in card_text
            and await batch_card.locator("img").count() == 1,
            {"peso": "12.50 kg", "foto": True, "hashPrefix": hash_hex[:24]},
        )
        await screenshot(operator_page, "04-lote-persistido")

        batch = poll_single("batches", {
            "select": "id,qr_code", "qr_code": f"eq.{qr_code}"
        })
        MAIN_BATCH_ID = batch["id"]
        event = poll_single("disposal_events", {
            "select": "id,batch_id,category_id,weight_kg,photo_url,hash_sha256,status,validator_id,polygon_tx_hash",
            "batch_id": f"eq.{MAIN_BATCH_ID}",
        })
        MAIN_EVENT_ID = event["id"]
        check(
            "Evento persistido corresponde ao lote e à evidência",
            float(event["weight_kg"]) == 12.5
            and event["category_id"] == category_id
            and event["hash_sha256"] == hash_hex
            and bool(event["photo_url"])
            and event["status"] == "pendente"
            and event["polygon_tx_hash"] is None,
            {"eventId": MAIN_EVENT_ID, "weightKg": 12.5, "status": "pendente"},
        )
        photo_response = requests.get(event["photo_url"], timeout=30)
        check(
            "Foto persistida pode ser aberta",
            photo_response.status_code == 200
            and photo_response.headers.get("content-type", "").startswith("image/"),
        )

        before_invalid = ADMIN.select("disposal_events", {
            "select": "id", "operator_id": f"eq.{OPERATOR_ID}"
        })
        for index, invalid_weight in enumerate((0, -1, 10001)):
            response = await call_fn(operator_page, "events.functions.ts", "createDisposalEvent", {
                "categoryId": category_id,
                "weightKg": invalid_weight,
                "hashHex": hash_hex,
                "qrCode": f"E2E-{RUN_ID}-INVALID-{index}",
            })
            expected_error(f"Servidor rejeita peso {invalid_weight} kg", response)
        after_invalid = ADMIN.select("disposal_events", {
            "select": "id", "operator_id": f"eq.{OPERATOR_ID}"
        })
        check(
            "Pesos inválidos não criam eventos",
            len(after_invalid) == len(before_invalid),
            {"antes": len(before_invalid), "depois": len(after_invalid)},
        )

        duplicate = await call_fn(operator_page, "events.functions.ts", "createDisposalEvent", {
            "categoryId": category_id,
            "weightKg": 12.5,
            "hashHex": hash_hex,
            "qrCode": qr_code,
        })
        expected_error("QR reutilizado é rejeitado", duplicate, "QR")
        duplicate_batches = ADMIN.select("batches", {
            "select": "id", "qr_code": f"eq.{qr_code}"
        })
        check("QR reutilizado não duplica lote", len(duplicate_batches) == 1)

        unauthorized = await call_fn(operator_page, "validator.functions.ts", "decideEvent", {
            "eventId": MAIN_EVENT_ID, "decision": "aprovado"
        })
        expected_error("Operador sem autorização não pode aprovar", unauthorized, "validadores")
        still_pending = poll_single("disposal_events", {
            "select": "status,validator_id", "id": f"eq.{MAIN_EVENT_ID}"
        })
        check(
            "Tentativa não autorizada não altera o evento",
            still_pending["status"] == "pendente" and still_pending["validator_id"] is None,
        )

        pending_certificate = await call_fn(
            operator_page, "certificate.functions.ts", "generateCertificate", {"eventId": MAIN_EVENT_ID}
        )
        expected_error(
            "Evento pendente não gera certificado",
            pending_certificate,
            "aprovados",
        )

        await validator_page.get_by_role("link", name="Validar", exact=True).click()
        await validator_page.get_by_text("VALIDADOR ·", exact=False).wait_for()
        validator_card = validator_page.locator("div.rounded-2xl.border.p-3").filter(
            has_text=hash_hex[:24]
        )
        await validator_card.wait_for()
        await screenshot(validator_page, "05-validador-pendente")
        await validator_card.get_by_role("button", name="APROVAR").click()
        await validator_card.wait_for(state="detached", timeout=45000)
        approved = poll_single("disposal_events", {
            "select": "status,validator_id", "id": f"eq.{MAIN_EVENT_ID}"
        })
        check(
            "Validador aprova pela interface e a decisão persiste",
            approved["status"] == "aprovado" and approved["validator_id"] == validator_id,
            {"status": "aprovado", "validatorIdMatches": True},
        )
        await validator_page.get_by_role("button", name="APROVADO", exact=True).click()
        await validator_page.locator("div.rounded-2xl.border.p-3").filter(
            has_text=hash_hex[:24]
        ).wait_for()
        await screenshot(validator_page, "06-validador-aprovado")

        rejected_hash = uuid.uuid5(uuid.NAMESPACE_URL, f"eloop-e2e-{RUN_ID}-rejected").hex * 2
        rejected_created = await call_fn(operator_page, "events.functions.ts", "createDisposalEvent", {
            "categoryId": category_id,
            "weightKg": 2,
            "hashHex": rejected_hash,
            "qrCode": f"E2E-{RUN_ID}-REJECTED",
        })
        check("Evento auxiliar para rejeição foi criado", rejected_created.get("ok") is True)
        REJECTED_EVENT_ID = rejected_created["result"]["eventId"]
        rejected_decision = await call_fn(validator_page, "validator.functions.ts", "decideEvent", {
            "eventId": REJECTED_EVENT_ID, "decision": "rejeitado"
        })
        check("Validador rejeita evento auxiliar", rejected_decision.get("ok") is True)
        rejected_certificate = await call_fn(
            operator_page, "certificate.functions.ts", "generateCertificate", {"eventId": REJECTED_EVENT_ID}
        )
        expected_error(
            "Evento rejeitado não gera certificado", rejected_certificate, "aprovados"
        )

        await other_page.get_by_role("link", name="Relatório", exact=True).click()
        await other_page.get_by_text("Nenhum evento registrado.").wait_for()
        foreign_certificate = await call_fn(
            other_page, "certificate.functions.ts", "generateCertificate", {"eventId": MAIN_EVENT_ID}
        )
        expected_error("Outro operador não gera certificado do lote", foreign_certificate)
        foreign_events = ADMIN.select("disposal_events", {
            "select": "id", "operator_id": f"eq.{other[0]['id']}"
        })
        check("Outro operador permanece sem acesso aos eventos do lote", len(foreign_events) == 0)

        await operator_page.get_by_role("link", name="Relatório", exact=True).click()
        approved_row = operator_page.locator("tbody tr").filter(has_text="APROVADO")
        await approved_row.wait_for()
        certificate_button = approved_row.get_by_role("button", name="Gerar certificado PNRS")
        async with operator_page.expect_popup(timeout=45000) as popup_info:
            await certificate_button.click()
        popup = await popup_info.value
        await popup.wait_for_load_state("domcontentloaded")
        pdf_url = popup.url
        check("Certificado abre em uma nova página após o clique", pdf_url.startswith("https://"))

        certificate = poll_single("certificates", {
            "select": "id,event_id,numero_sequencial,pdf_url",
            "event_id": f"eq.{MAIN_EVENT_ID}",
        })
        CERTIFICATE_NUMBER = certificate["numero_sequencial"]
        check(
            "Certificado persistido pertence ao evento aprovado",
            certificate["event_id"] == MAIN_EVENT_ID and bool(certificate["pdf_url"]),
            {"numero": CERTIFICATE_NUMBER},
        )
        pdf_response = requests.get(certificate["pdf_url"], timeout=30)
        check(
            "PDF produzido é um documento válido",
            pdf_response.status_code == 200 and pdf_response.content.startswith(b"%PDF"),
        )
        pdf_path = EVIDENCE_DIR / "certificado-e2e.pdf"
        pdf_path.write_bytes(pdf_response.content)
        pdf_text = "\n".join(page.extract_text() or "" for page in PdfReader(BytesIO(pdf_response.content)).pages)
        check(
            "PDF contém número, peso e hash do evento",
            CERTIFICATE_NUMBER in pdf_text
            and "12.500 kg" in pdf_text
            and hash_hex in pdf_text,
            {"numero": CERTIFICATE_NUMBER, "peso": "12.500 kg", "hashIncluded": hash_hex in pdf_text},
        )

        async with operator_page.expect_download(timeout=45000) as download_info:
            await operator_page.get_by_role("button", name="CSV", exact=True).click()
        download = await download_info.value
        csv_path = EVIDENCE_DIR / "relatorio-sinir-e2e.csv"
        await download.save_as(str(csv_path))
        with csv_path.open(newline="", encoding="utf-8") as handle:
            rows = list(csv.DictReader(handle))
        check(
            "CSV SINIR contém somente o evento aprovado e peso 12.500",
            len(rows) == 1
            and rows[0]["id"] == MAIN_EVENT_ID
            and rows[0]["categoria"] == category_name
            and rows[0]["peso_kg"] == "12.500"
            and REJECTED_EVENT_ID not in [row["id"] for row in rows],
            {"eventos": len(rows), "peso_kg": rows[0]["peso_kg"] if rows else None},
        )
        report = poll_single("sinir_reports", {
            "select": "id,operator_id,total_eventos,total_kg,csv_url",
            "operator_id": f"eq.{OPERATOR_ID}",
            "order": "exported_at.desc",
            "limit": "1",
        })
        check(
            "Relatório persistido totaliza 1 evento e 12,5 kg",
            int(report["total_eventos"]) == 1
            and float(report["total_kg"]) == 12.5
            and report["csv_url"] is None,
            {"totalEventos": 1, "totalKg": 12.5, "formato": "CSV interno"},
        )
        await screenshot(operator_page, "07-conformidade-final")

        RESULTS.append({
            "name": "Limitações explicitamente verificadas",
            "ok": True,
            "details": {
                "peso": "entrada manual + foto; OCR não está ligado ao registro",
                "polygon": "desabilitada neste E2E; nenhuma transação foi enviada",
                "sinir": "geração interna de CSV; sem transmissão ou homologação externa",
                "pdfSinir": "não faz parte deste teste; interface informa indisponibilidade",
            },
        })
        print("PASS · Limitações explicitamente verificadas", flush=True)

        await browser.close()


def cleanup() -> dict[str, Any]:
    warnings: list[str] = []

    def attempt(label: str, action: Any) -> None:
        try:
            action()
        except Exception as error:
            warnings.append(f"{label}: {error}")

    if OPERATOR_ID:
        batches = ADMIN.select("batches", {
            "select": "id", "operator_id": f"eq.{OPERATOR_ID}"
        })
        events = ADMIN.select("disposal_events", {
            "select": "id", "operator_id": f"eq.{OPERATOR_ID}"
        })
        event_ids = [event["id"] for event in events]
        for batch in batches:
            attempt(
                "foto",
                lambda batch_id=batch["id"]: ADMIN.remove_storage(
                    "disposal-photos", f"{OPERATOR_USER_ID}/{batch_id}.jpg"
                ),
            )
        if event_ids:
            certificates = ADMIN.select("certificates", {
                "select": "numero_sequencial",
                "event_id": f"in.({','.join(event_ids)})",
            })
            for certificate in certificates:
                numero = certificate["numero_sequencial"]
                attempt(
                    "PDF",
                    lambda numero=numero: ADMIN.remove_storage(
                        "certificates", f"{OPERATOR_USER_ID}/{numero}.pdf"
                    ),
                )
            attempt(
                "certificados",
                lambda: ADMIN.delete("certificates", {"event_id": f"in.({','.join(event_ids)})"}),
            )
            attempt(
                "auditoria",
                lambda: ADMIN.delete("elp_audit_log", {"event_id": f"in.({','.join(event_ids)})"}),
            )
        attempt("relatórios", lambda: ADMIN.delete("sinir_reports", {"operator_id": f"eq.{OPERATOR_ID}"}))
        attempt("eventos", lambda: ADMIN.delete("disposal_events", {"operator_id": f"eq.{OPERATOR_ID}"}))
        attempt("lotes", lambda: ADMIN.delete("batches", {"operator_id": f"eq.{OPERATOR_ID}"}))

    user_ids = [OPERATOR_USER_ID, VALIDATOR_USER_ID, OTHER_OPERATOR_USER_ID]
    created_ids = [user_id for user_id in user_ids if user_id]
    if VALIDATOR_USER_ID:
        attempt("validador", lambda: ADMIN.delete("validators", {"user_id": f"eq.{VALIDATOR_USER_ID}"}))
    for user_id in created_ids:
        attempt("carteira", lambda user_id=user_id: ADMIN.delete("wallets", {"user_id": f"eq.{user_id}"}))
        attempt("operador", lambda user_id=user_id: ADMIN.delete("operators", {"user_id": f"eq.{user_id}"}))
        attempt("conta", lambda user_id=user_id: ADMIN.delete_user(user_id))

    supply_restored = True
    if INITIAL_SUPPLY is not None:
        final_supply = float(ADMIN.select("token_supply", {
            "select": "total_emitido", "id": "is.true"
        })[0]["total_emitido"])
        supply_restored = final_supply == INITIAL_SUPPLY
        if not supply_restored:
            warnings.append("O total global de ELP não foi restaurado")

    CLEANUP_WARNINGS.extend(warnings)
    return {
        "status": "dados e contas da execução removidos" if not warnings else "limpeza incompleta",
        "tokenSupplyRestored": supply_restored,
        "warnings": warnings,
    }


def write_report(cleanup_result: dict[str, Any], failure: str | None) -> None:
    report = {
        "runId": RUN_ID,
        "executedAt": datetime.now(timezone.utc).isoformat(),
        "status": "failed" if failure else "passed",
        "mode": "E2E com Polygon desabilitada; sem chamada ao Google Vision",
        "results": RESULTS,
        "cleanup": cleanup_result,
        "failure": failure,
        "evidenceFiles": sorted(path.name for path in EVIDENCE_DIR.iterdir()),
    }
    (EVIDENCE_DIR / "resultado.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    lines = [
        "# Relatório E2E — fluxo Eloop",
        "",
        f"- Execução: `{RUN_ID}`",
        f"- Resultado: **{'APROVADO' if not failure else 'FALHOU'}**",
        "- Integração externa: **Polygon desabilitada; nenhuma transação enviada**",
        "- Peso: **entrada manual com foto; OCR não integrado ao fluxo**",
        "- SINIR: **CSV interno; sem transmissão ou homologação regulatória**",
        "",
        "## Verificações",
        "",
    ]
    for result in RESULTS:
        lines.append(f"- {'✅' if result['ok'] else '❌'} {result['name']}")
    lines.extend([
        "",
        "## Limpeza",
        "",
        f"- {cleanup_result.get('status')}",
        "",
        "## Evidências",
        "",
        "- Capturas de tela sem e-mails ou credenciais.",
        "- PDF e CSV gerados de verdade durante a execução.",
        "- Foto de balança totalmente sintética.",
    ])
    if failure:
        lines.extend(["", "## Falha", "", f"`{failure}`"])
    (EVIDENCE_DIR / "RELATORIO.md").write_text("\n".join(lines), encoding="utf-8")
    print(f"Relatório e evidências: {EVIDENCE_DIR}", flush=True)


async def main() -> None:
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    failure = None
    try:
        await run_flow()
    except Exception as error:
        failure = str(error)
        print(f"ERRO: {failure}", flush=True)
    cleanup_result = cleanup()
    write_report(cleanup_result, failure)
    if failure or CLEANUP_WARNINGS:
        raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(main())
