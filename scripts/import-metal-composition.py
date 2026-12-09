"""Reproduce the checked-in FutuRaM category snapshot (CC BY 4.0).

Run from project root: python3 scripts/import-metal-composition.py
The original CSV is kept in /tmp, not shipped with the application.
"""
import csv
import hashlib
import io
import json
from pathlib import Path
from urllib.request import urlopen

URL = 'https://zenodo.org/api/records/17789750/files/consolidated%20composition%20v14.2.csv/content'
METALS = {'Fe': 'Ferro', 'Cu': 'Cobre', 'Al': 'Alumínio', 'Ni': 'Níquel',
          'Sn': 'Estanho', 'Mg': 'Magnésio', 'Co': 'Cobalto', 'Ag': 'Prata',
          'Au': 'Ouro', 'Pd': 'Paládio', 'Nd': 'Neodímio', 'Pr': 'Praseodímio',
          'Dy': 'Disprósio', 'Ta': 'Tântalo', 'W': 'Tungstênio', 'In': 'Índio'}
with urlopen(URL, timeout=60) as response:
    raw = response.read()
totals = {}
balances = {}
for row in csv.DictReader(io.StringIO(raw.decode('utf-8-sig'))):
    if (row['Scenario'], row['Year'], row['Stock/Flow ID'], row['parameterCode']) != (
            'BAU', '2023', 'WEEE_generatedDedicated', 'e-m'):
        continue
    assert row['Unit'] == 'ppm'
    category, symbol, value = row['Layer 1'], row['Layer 4'], float(row['Value'])
    assert value >= 0
    balances[category] = balances.get(category, 0) + value
    if symbol in METALS:
        bucket = totals.setdefault(category, {})
        bucket[symbol] = bucket.get(symbol, 0) + value
assert len(balances) == 7
assert all(abs(value - 1_000_000) < 0.01 for value in balances.values())
snapshot = {
    'sourceId': 'futuram-weee-14.2',
    'title': 'FutuRaM — Composition — Consolidated Data — WEEE',
    'authors': 'Schubert, Forti, Hu et al. (UNITAR, UNU, TU Berlin)',
    'url': 'https://doi.org/10.5281/zenodo.17789750',
    'fileUrl': URL,
    'methodologyUrl': 'https://doi.org/10.5281/zenodo.20392742',
    'categoryKeyUrl': 'https://doi.org/10.5281/zenodo.23263855',
    'license': 'CC BY 4.0', 'publishedAt': '2025-12-02',
    'version': '14.2', 'scenario': 'BAU', 'referenceYear': 2023,
    'stockFlow': 'WEEE_generatedDedicated', 'sha256': hashlib.sha256(raw).hexdigest(),
    'method': 'Somar Value das linhas e-m por Layer 1 e Layer 4; valores absolutos em ppm do produto (balanço total = 1.000.000 ppm por categoria). g/kg = ppm / 1000.',
    'categories': {
        category: [{'symbol': symbol, 'name': METALS[symbol], 'ppm': round(value, 8)}
                   for symbol, value in sorted(metals.items(), key=lambda item: -item[1])]
        for category, metals in sorted(totals.items())
    }
}
target = Path('src/data/metal-composition.json')
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + '\n')
print(f'Validated {len(balances)} categories, mass balance, units and source hash; wrote {target}')