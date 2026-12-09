import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Atom, Download, ExternalLink, Loader2, Save, ShieldAlert, Sparkles } from "lucide-react";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { requireAuth } from "@/lib/require-auth";
import { equipmentInputSchema, type MetalEstimate } from "@/lib/metals";
import { estimateEquipmentMetals, listEstimateTargets, saveMetalEstimate } from "@/lib/metals.functions";

export const Route = createFileRoute("/metais")({
  ssr: false,
  beforeLoad: requireAuth,
  head: () => ({ meta: [
    { title: "Metais por equipamento — Eloop Token" },
    { name: "description", content: "Estimativa científica de metais em equipamentos eletrônicos, com identificação por IA, confiança qualitativa e fontes rastreáveis." },
    { property: "og:title", content: "Metais por equipamento — Eloop Token" },
    { property: "og:description", content: "Composição provável de REEE com fonte FutuRaM e limites explícitos por equipamento." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: MetalsPage,
});

const confidenceLabels = { baixa: "Baixa", media: "Média", alta: "Alta" };
const number = new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 4 });

function MetalsPage() {
  const estimateMetals = useServerFn(estimateEquipmentMetals);
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [model, setModel] = useState("");
  const [weight, setWeight] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MetalEstimate | null>(null);
  const listTargets = useServerFn(listEstimateTargets);
  const saveEstimate = useServerFn(saveMetalEstimate);
  const [targets, setTargets] = useState<{ batches: { id: string; label: string }[]; events: { id: string; label: string }[] } | null>(null);
  const [target, setTarget] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { listTargets().then(setTargets).catch(() => setTargets({ batches: [], events: [] })); }, [listTargets]);

  async function save() {
    if (!result || !target || saving) return;
    const [kind, id] = target.split(":") as ["batch" | "event", string];
    setSaving(true); setSaveMsg(null);
    try {
      const r = await saveEstimate({ data: { input: result.input, classification: result.classification, generatedAt: result.generatedAt, target: { kind, id } } });
      setSaveMsg(r.ok ? { ok: true, text: `Estimativa salva para auditoria em ${new Date(r.savedAt).toLocaleString("pt-BR")}.` } : { ok: false, text: r.error });
    } catch {
      setSaveMsg({ ok: false, text: "Não foi possível salvar. Verifique sua sessão e tente novamente." });
    } finally { setSaving(false); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const parsed = equipmentInputSchema.safeParse({ label, description, model,
      weightKg: weight.trim() ? Number(weight.replace(",", ".")) : null });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Revise os dados do equipamento.");
      return;
    }
    setPending(true);
    setError(null);
    setResult(null);
    setSaveMsg(null);
    try {
      const response = await estimateMetals({ data: parsed.data });
      if (response.ok) setResult(response.estimate);
      else setError(response.error);
    } catch {
      setError("Não foi possível concluir a análise. Verifique sua sessão e conexão. Seus dados permanecem preenchidos.");
    } finally {
      setPending(false);
    }
  }

  function download() {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "eloop-estimativa-metais.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  return <PageShell title="Metais por equipamento">
    <div className="mb-5 flex items-center gap-3 border-b border-border pb-4">
      <Atom className="h-9 w-9 shrink-0 text-primary" aria-hidden="true" />
      <div><h2 className="text-lg font-semibold">Composição provável</h2>
        <p className="text-xs text-muted-foreground">Referência científica · FutuRaM / UNITAR</p></div>
    </div>
    <form onSubmit={submit} className="space-y-4">
      <fieldset disabled={pending} className="space-y-4 disabled:opacity-60">
        <div><label htmlFor="equipment-label" className="mb-1.5 block text-xs text-muted-foreground">Rótulo do equipamento</label>
          <Input id="equipment-label" maxLength={500} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex.: computador desktop" className="h-11" /></div>
        <div><label htmlFor="equipment-model" className="mb-1.5 block text-xs text-muted-foreground">Marca / modelo</label>
          <Input id="equipment-model" maxLength={200} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Ex.: Dell OptiPlex 7010" className="h-11" /></div>
        <div><label htmlFor="equipment-description" className="mb-1.5 block text-xs text-muted-foreground">Descrição</label>
          <Textarea id="equipment-description" maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: gabinete completo, sem monitor, com placa e fonte" rows={3} /></div>
        <div><label htmlFor="equipment-weight" className="mb-1.5 block text-xs text-muted-foreground">Peso medido do equipamento (kg, opcional)</label>
          <Input id="equipment-weight" type="text" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="Ex.: 5,2" className="h-11" /></div>
      </fieldset>
      <div className="flex gap-2 border-l-2 border-warn pl-3 text-xs leading-relaxed text-muted-foreground">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
        <p>Estimativa por categoria, não análise laboratorial. Não comprova recuperação de metais nem substitui MTR/CDF. Evite dados pessoais.</p>
      </div>
      <Button type="submit" disabled={pending || !(label.trim() || description.trim() || model.trim())} className="h-11 w-full">
        {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Sparkles />}
        {pending ? "Analisando equipamento…" : "Estimar metais"}
      </Button>
    </form>
    {pending && <p className="mt-3 text-xs text-muted-foreground" role="status">Identificando a categoria e conferindo a composição científica…</p>}
    {error && <div role="alert" className="mt-4 rounded-md border border-destructive p-3 text-sm text-destructive">{error}</div>}
    {result && <section aria-label="Resultado da estimativa" className="mt-7 space-y-5 border-t border-border pt-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="text-xs text-primary">Resultado estimado</p>
          <h2 className="mt-1 break-words text-lg font-semibold">{result.classification.equipment}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{result.categoryName ?? "Sem categoria confiável"}</p></div>
        <Button variant="outline" size="icon" onClick={download} title="Baixar estimativa e fontes" aria-label="Baixar estimativa e fontes" className="shrink-0"><Download /></Button>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-xs">
        <div><dt className="text-muted-foreground">Identificação por IA</dt><dd className="mt-1 font-semibold">Confiança {confidenceLabels[result.classification.identificationConfidence]}</dd></div>
        <div><dt className="text-muted-foreground">Composição individual</dt><dd className="mt-1 font-semibold text-warn">Confiança baixa</dd></div>
      </dl>
      <p className="text-xs leading-relaxed text-muted-foreground">{result.classification.reasoning}</p>
      {!result.supported ? <div className="border-l-2 border-warn pl-3 text-sm">Não há identificação suficiente para calcular quantitativos. Informe o tipo, a condição e os componentes presentes.</div> : <>
        <div><h3 className="text-sm font-semibold">Metais potencialmente contidos</h3>
          <p className="mt-1 text-xs text-muted-foreground">{result.input.weightKg === null ? "Composição em gramas por kg; peso não informado." : `Referência para ${number.format(result.input.weightKg)} kg de equipamento.`}</p></div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Quantitativos estimados de metais com fonte FutuRaM e confiança baixa por equipamento</caption>
            <thead className="border-b border-border text-muted-foreground"><tr>
              <th className="pb-2 font-medium">Metal / fonte</th><th className="pb-2 text-right font-medium">g/kg</th>
              {result.input.weightKg !== null && <th className="pb-2 pl-2 text-right font-medium">Total (g)</th>}
            </tr></thead>
            <tbody>{result.metals.map((metal) => <tr key={metal.symbol} className="border-b border-border/60">
              <td className="py-2.5"><span className="font-medium">{metal.name} ({metal.symbol})</span>
                <div className="mt-0.5 text-[10px] text-muted-foreground">Baixa · <a href={result.source.url} target="_blank" rel="noreferrer" className="text-primary underline">[1]</a></div></td>
              <td className="py-2.5 text-right tabular-nums">{number.format(metal.gramsPerKg)}</td>
              {metal.grams !== null && <td className="py-2.5 pl-2 text-right tabular-nums">{number.format(metal.grams)}</td>}
            </tr>)}</tbody>
          </table>
        </div>
      </>}
      {result.supported && <div className="space-y-2 rounded-md border border-border p-3">
        <label htmlFor="estimate-target" className="block text-sm font-semibold">Salvar no lote ou registro</label>
        <p className="text-xs text-muted-foreground">Guarda a estimativa com fonte, confiança, modelo e data para auditoria. Não pode ser editada depois.</p>
        <select id="estimate-target" value={target} onChange={(e) => { setTarget(e.target.value); setSaveMsg(null); }} className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
          <option value="">{targets === null ? "Carregando…" : "Escolha um lote ou registro"}</option>
          {targets && targets.batches.length > 0 && <optgroup label="Lotes">{targets.batches.map((b) => <option key={b.id} value={`batch:${b.id}`}>{b.label}</option>)}</optgroup>}
          {targets && targets.events.length > 0 && <optgroup label="Registros de descarte">{targets.events.map((e) => <option key={e.id} value={`event:${e.id}`}>{e.label}</option>)}</optgroup>}
        </select>
        <Button type="button" onClick={save} disabled={!target || saving || saveMsg?.ok === true} className="h-11 w-full">
          {saving ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Save />}
          {saving ? "Salvando…" : saveMsg?.ok ? "Salva" : "Salvar estimativa"}
        </Button>
        {saveMsg && <p role="status" className={`text-xs ${saveMsg.ok ? "text-primary" : "text-destructive"}`}>{saveMsg.text}</p>}
      </div>}
      {result.classification.assumptions.length > 0 && <div><h3 className="text-sm font-semibold">Premissas da identificação</h3>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted-foreground">{result.classification.assumptions.map((item, i) => <li key={i}>{item}</li>)}</ul></div>}
      <div className="border-t border-border pt-4"><h3 className="text-sm font-semibold">Fonte rastreável [1]</h3>
        <a href={result.source.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-start gap-1 text-xs text-primary underline">{result.source.title}<ExternalLink className="h-3 w-3 shrink-0" /></a>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{result.source.authors}<br />Versão {result.source.version} · {result.source.license} · referência {result.source.referenceYear} / {result.source.scenario}</p>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-2 text-xs text-primary">
          <a href={result.source.fileUrl} target="_blank" rel="noreferrer" className="underline">Dados originais</a>
          <a href={result.source.methodologyUrl} target="_blank" rel="noreferrer" className="underline">Metodologia</a>
          <a href={result.source.categoryKeyUrl} target="_blank" rel="noreferrer" className="underline">Categorias</a>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">Cálculo: g/kg = ppm ÷ 1.000. Total (g) = peso medido (kg) × g/kg. Sem peso, não se estima a massa total.</p>
        <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer text-foreground">Proveniência e limitações</summary>
          <p className="mt-2">Modelo: {result.model}<br />Análise: {new Date(result.generatedAt).toLocaleString("pt-BR")}</p>
          <p className="mt-2 break-all font-mono text-[10px]">SHA-256 da fonte: {result.source.sha256}</p>
          <ul className="mt-3 list-disc space-y-2 pl-4 leading-relaxed">{result.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
        </details>
      </div>
    </section>}
  </PageShell>;
}