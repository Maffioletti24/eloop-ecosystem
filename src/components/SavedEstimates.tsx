import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Atom, ExternalLink, FileDown, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exportEstimatesCsv, exportEstimatesPdf } from "@/lib/estimate-export";
import { MetalCharts } from "@/components/MetalCharts";
import { listSavedEstimates } from "@/lib/metals.functions";

type Row = Awaited<ReturnType<typeof listSavedEstimates>>[number];
const conf: Record<string, string> = { baixa: "Baixa", media: "Média", alta: "Alta" };
const num = new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 4 });
const dt = (s: string) => new Date(s).toLocaleString("pt-BR");

export function SavedEstimates() {
  const fetchRows = useServerFn(listSavedEstimates);
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => { fetchRows().then(setRows).catch(() => setRows([])); }, [fetchRows]);

  return <section aria-labelledby="saved-estimates" className="mt-8 border-t border-border pt-5">
    <h2 id="saved-estimates" className="flex items-center gap-2 text-base font-semibold"><Atom className="h-4 w-4 text-primary" />Estimativas de metais salvas</h2>
    {rows && rows.length > 0 && <div className="mt-3 flex gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => exportEstimatesPdf(rows)}><FileText />Exportar PDF</Button>
      <Button type="button" variant="outline" size="sm" onClick={() => exportEstimatesCsv(rows)}><FileDown />Exportar CSV</Button>
    </div>}
    {rows && rows.length > 0 && <MetalCharts rows={rows} />}
    <p className="mt-2 text-xs text-muted-foreground">Registros de auditoria, sem edição. Estimativa por categoria, não análise laboratorial.</p>
    {rows === null ? <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
      : rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Nenhuma estimativa salva ainda.</p>
      : <ul className="mt-4 space-y-3">{rows.map((r) => <li key={r.id} className="rounded-xl border border-border p-4 text-xs">
        <p className="break-words text-sm font-semibold">{r.equipment}</p>
        <p className="mt-0.5 text-muted-foreground">{r.categoryName ?? "Sem categoria"} · {r.batchQr ? `Lote ${r.batchQr.slice(0, 12)}` : `Registro ${r.eventId?.slice(0, 8)}`}</p>
        <dl className="mt-3 grid grid-cols-2 gap-2">
          <div><dt className="text-muted-foreground">Identificação</dt><dd className="font-semibold">Confiança {conf[r.identificationConfidence] ?? r.identificationConfidence}</dd></div>
          <div><dt className="text-muted-foreground">Composição</dt><dd className="font-semibold text-warn">Confiança {conf[r.compositionConfidence] ?? r.compositionConfidence}</dd></div>
          <div><dt className="text-muted-foreground">Análise</dt><dd>{dt(r.generatedAt)}</dd></div>
          <div><dt className="text-muted-foreground">Salva em</dt><dd>{dt(r.savedAt)}</dd></div>
        </dl>
        {r.metals.length > 0 && <p className="mt-3 text-muted-foreground">{r.metals.slice(0, 6).map((m) => `${m.symbol} ${num.format(r.weightKg === null ? m.gramsPerKg : m.grams ?? 0)} ${r.weightKg === null ? "g/kg" : "g"}`).join(" · ")}</p>}
        <details className="mt-3"><summary className="cursor-pointer">Fonte e proveniência</summary>
          <a href={r.sourceUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-start gap-1 text-primary underline">{r.sourceTitle}<ExternalLink className="h-3 w-3 shrink-0" /></a>
          <p className="mt-1 text-muted-foreground">Versão {r.sourceVersion} · {r.license} · Modelo {r.model}</p>
          <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">SHA-256: {r.sourceSha256}</p>
        </details>
      </li>)}</ul>}
  </section>;
}
