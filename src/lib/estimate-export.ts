import type { listSavedEstimates } from "@/lib/metals.functions";

export type SavedEstimate = Awaited<ReturnType<typeof listSavedEstimates>>[number];
const dt = (s: string) => new Date(s).toLocaleString("pt-BR");
const target = (r: SavedEstimate) => (r.batchQr ? `Lote ${r.batchQr}` : `Registro ${r.eventId ?? ""}`);

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const stamp = () => new Date().toISOString().slice(0, 10);

export function exportEstimatesCsv(rows: SavedEstimate[]) {
  const head = ["estimativa_id", "vinculo", "equipamento", "categoria", "confianca_identificacao", "confianca_composicao", "peso_kg", "metal", "simbolo", "g_por_kg", "total_g", "modelo_ia", "fonte", "fonte_url", "fonte_versao", "licenca", "fonte_sha256", "data_analise", "data_salvamento"];
  const esc = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [head.join(",")];
  for (const r of rows) {
    const metals = r.metals.length ? r.metals : [null];
    for (const m of metals) lines.push([r.id, target(r), r.equipment, r.categoryName, r.identificationConfidence, r.compositionConfidence, r.weightKg, m?.name, m?.symbol, m?.gramsPerKg, m?.grams, r.model, r.sourceTitle, r.sourceUrl, r.sourceVersion, r.license, r.sourceSha256, r.generatedAt, r.savedAt].map(esc).join(","));
  }
  save(new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" }), `eloop-estimativas-metais-${stamp()}.csv`);
}

export async function exportEstimatesPdf(rows: SavedEstimate[]) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const clean = (s: string) => s.replace(/[^\x20-\x7E\u00A0-\u00FF·–—…]/g, "?");
  let page = doc.addPage([595, 842]);
  let y = 800;
  const write = (text: string, size = 9, f = font, color = rgb(0.1, 0.1, 0.1)) => {
    const words = clean(text).split(" "); let line = "";
    const flush = () => { if (y < 50) { page = doc.addPage([595, 842]); y = 800; } page.drawText(line, { x: 45, y, size, font: f, color }); y -= size + 4; line = ""; };
    for (const w of words) { const t = line ? `${line} ${w}` : w; if (f.widthOfTextAtSize(t, size) > 505) { flush(); line = w; } else line = t; }
    if (line) flush();
  };
  const grey = rgb(0.4, 0.4, 0.4);
  write("Eloop Token — Relatório de estimativas de metais", 15, bold);
  write(`Gerado em ${dt(new Date().toISOString())} · ${rows.length} estimativa(s)`, 9, font, grey);
  write("Estimativa de composição média por categoria (FutuRaM). Não é análise laboratorial, não comprova recuperação de metais e não substitui MTR/CDF. Confiança qualitativa, não probabilidade estatística.", 8, font, grey);
  y -= 8;
  rows.forEach((r, i) => {
    write(`${i + 1}. ${r.equipment}`, 11, bold);
    write(`${target(r)} · ${r.categoryName ?? "Sem categoria"}`);
    write(`Confiança da identificação: ${r.identificationConfidence} · Confiança da composição: ${r.compositionConfidence} · Peso: ${r.weightKg === null ? "não informado" : `${r.weightKg} kg`}`);
    write(`Data da análise: ${dt(r.generatedAt)} · Salva em: ${dt(r.savedAt)} · Modelo: ${r.model}`);
    if (r.metals.length) write("Metais: " + r.metals.map((m) => `${m.name} (${m.symbol}) ${m.gramsPerKg.toPrecision(4)} g/kg${m.grams === null ? "" : ` = ${m.grams.toPrecision(4)} g`}`).join("; "), 8);
    write(`Fonte: ${r.sourceTitle} · versão ${r.sourceVersion} · ${r.license} · ${r.sourceUrl}`, 8, font, grey);
    write(`SHA-256 da fonte: ${r.sourceSha256} · ID: ${r.id}`, 7, font, grey);
    y -= 8;
  });
  save(new Blob([await doc.save() as BlobPart], { type: "application/pdf" }), `eloop-estimativas-metais-${stamp()}.pdf`);
}
