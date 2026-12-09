"""Real AI Gateway smoke check. Creates no disposal events or Polygon transactions.

Run lovable auth-session --json --create-test-user first, then:
python3 tests/e2e/metals_estimate.py
Two explicit AI analyses consume workspace credits; there are no automatic retries.
Evidence and downloaded JSON stay under /tmp/browser/metals.
"""
import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright
from lovable_playwright_defaults import signed_in_context

OUT = Path('/tmp/browser/metals')


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        context = await signed_in_context(browser, viewport={'width': 390, 'height': 844})
        page = await context.new_page()
        await page.goto('http://localhost:8080/registro', wait_until='networkidle')
        await page.get_by_role('link', name='Estimar metais do equipamento').click()
        await page.get_by_label('Marca / modelo', exact=True).fill('Dell Latitude 5420 (notebook completo)')
        async with page.expect_request(lambda r: r.method == 'POST' and '_serverFn' in r.url) as captured:
            await page.get_by_role('button', name='Estimar metais', exact=True).click()
        request = await captured.value
        region = page.get_by_role('region', name='Resultado da estimativa')
        await region.wait_for(timeout=180000)
        assert 'Telas e monitores' in await region.inner_text()
        assert 'peso não informado' in await region.inner_text()
        assert await page.locator('body').evaluate('(el)=>el.scrollWidth<=window.innerWidth')
        await region.scroll_into_view_if_needed()
        await page.screenshot(path=str(OUT / 'mobile.png'))
        async with page.expect_download() as download_event:
            await page.get_by_role('button', name='Baixar estimativa e fontes').click()
        download = await download_event.value
        await download.save_as(str(OUT / 'estimate.json'))
        estimate = json.loads((OUT / 'estimate.json').read_text())
        assert estimate['model'] == 'openai/gpt-6-astra'
        assert estimate['classification']['category'] == 'WEEE_Cat2'
        assert estimate['metals'] and all(m['grams'] is None for m in estimate['metals'])
        assert estimate['source']['url'] == 'https://doi.org/10.5281/zenodo.17789750'
        assert len(estimate['source']['sha256']) == 64
        anonymous = await browser.new_context()
        denied = await anonymous.request.post(request.url, data=request.post_data,
            headers={'content-type': request.headers.get('content-type', 'application/json')})
        denied_text = await denied.text()
        assert 'Unauthorized' in denied_text and 'gramsPerKg' not in denied_text
        signed_out = await anonymous.new_page()
        await signed_out.goto('http://localhost:8080/metais', wait_until='networkidle')
        assert signed_out.url.endswith('/login')
        await page.get_by_label('Marca / modelo', exact=True).fill('')
        await page.get_by_label('Descrição', exact=True).fill(
            'Computador desktop completo, sem monitor, gabinete de 30 cm, placa-mãe e fonte presentes.')
        await page.get_by_label('Peso medido do equipamento (kg, opcional)').fill('2')
        await page.get_by_role('button', name='Estimar metais', exact=True).click()
        await region.wait_for(timeout=180000)
        assert 'TI e telecomunicações de pequeno porte' in await region.inner_text()
        assert '63,96' in await region.inner_text()
        print('PASS: real notebook and desktop estimates, measured-weight calculation, source provenance, mobile layout, download and anonymous denial.')
        await browser.close()


asyncio.run(main())