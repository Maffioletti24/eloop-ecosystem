import { useMemo, useState } from "react";
import { Bar, BarChart, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ShieldAlert } from "lucide-react";
import type { listSavedEstimates } from "@/lib/metals.functions";

type Row = Awaited<ReturnType<typeof listSavedEstimates>>[number];
const COLORS = ["#1DB954", "#4FA8E8", "#F5B544", "#E8664F", "#9B7BE8", "#4FD1C5", "#C9D44F", "#E84FA8", "#7A9E7A"];
const CONF = { baixa: "#E8664F", media: "#F5B544", alta: "#1DB954" } as Record<string, string>;
const CONF_L = { baixa: "Baixa", media: "Média", alta: "Alta" } as Record<string, string>;
const num = new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 3 });
const lotKey = (r: Row) => r.batchQr ? `Lote ${r.batchQr.slice(0, 12)}` : `Registro ${r.eventId?.slice(0, 8)}`;

export function MetalCharts({ rows }: { rows: Row[] }) {
  const [lot, setLot] = useState("");
  const [period, setPeriod] = useState("");
  const lots = useMemo(() => [...new Set(rows.map(lotKey))], [rows]);
  const periods = useMemo(() => [...new Set(rows.map((r) => r.savedAt.slice(0, 7)))].sort().reverse(), [rows]);
  const sel = rows.filter((r) => (!lot || lotKey(r) === lot) && (!period || r.savedAt.startsWith(period)));
  const weighed = sel.filter((r) => r.weightKg !== null);
  const byMass = weighed.length > 0;

  const pie = useMemo(() => {
    const acc = new Map<string, { name: string; value: number }>();
    for (const r of byMass ? weighed : sel) for (const m of r.metals) {
      const v = byMass ? m.grams ?? 0 : m.gramsPerKg / Math.max(1, sel.length);
      const cur = acc.get(m.symbol) ?? { name: `${m.name} (${m.symbol})`, value: 0 };
      cur.value += v; acc.set(m.symbol, cur);
    }
    const all = [...acc.values()].sort((a, b) => b.value - a.value);
    const top = all.slice(0, 8);
    const rest = all.slice(8).reduce((s, x) => s + x.value, 0);
    if (rest > 0) top.push({ name: "Outros", value: rest });
    return top;
  }, [sel, weighed, byMass]);
  const total = pie.reduce((s, x) => s + x.value, 0);

  const conf = (["baixa", "media", "alta"] as const).map((c) => ({
    nivel: CONF_L[c],
    Identificação: sel.filter((r) => r.identificationConfidence === c).length,
    Composição: sel.filter((r) => r.compositionConfidence === c).length,
  }));

  const select = "h-10 w-full rounded-md border border-input bg-background px-2 text-xs";
  return <div className="mt-4 space-y-4 rounded-xl border border-border p-4">
    <h3 className="text-sm font-semibold">Painel de metais estimados</h3>
    <div className="grid grid-cols-2 gap-2">
      <select aria-label="Filtrar por lote" value={lot} onChange={(e) => setLot(e.target.value)} className={select}>
        <option value="">Todos os lotes</option>{lots.map((l) => <option key={l}>{l}</option>)}</select>
      <select aria-label="Filtrar por período" value={period} onChange={(e) => setPeriod(e.target.value)} className={select}>
        <option value="">Todo o período</option>{periods.map((p) => <option key={p} value={p}>{p.slice(5)}/{p.slice(0, 4)}</option>)}</select>
    </div>
    {sel.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma estimativa neste filtro.</p> : <>
      <div>
        <p className="text-xs font-medium">% por tipo de metal</p>
        <p className="text-[11px] text-muted-foreground">{byMass
          ? `Massa estimada de ${weighed.length} de ${sel.length} estimativa(s) com peso medido · total ${num.format(total)} g`
          : `Sem peso medido: % da composição média (g/kg) de ${sel.length} estimativa(s)`}</p>
        <div className="h-64"><ResponsiveContainer>
          <PieChart><Pie data={pie} dataKey="value" nameKey="name" innerRadius={45} outerRadius={85} paddingAngle={1}>
            {pie.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie>
            <Tooltip formatter={(v) => `${num.format(Number(v) / total * 100)}% · ${num.format(Number(v))} ${byMass ? "g" : "g/kg"}`} />
            <Legend wrapperStyle={{ fontSize: 10 }} /></PieChart>
        </ResponsiveContainer></div>
      </div>
      <div>
        <p className="text-xs font-medium">Níveis de confiança</p>
        <div className="h-40"><ResponsiveContainer>
          <BarChart data={conf} layout="vertical" margin={{ left: 8 }}>
            <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} /><YAxis type="category" dataKey="nivel" tick={{ fontSize: 10 }} width={50} />
            <Tooltip /><Legend wrapperStyle={{ fontSize: 10 }} />
            <Bar dataKey="Identificação" fill="#4FA8E8" /><Bar dataKey="Composição" fill="#F5B544" />
          </BarChart>
        </ResponsiveContainer></div>
        <p className="text-[11px] text-muted-foreground">Composição é sempre <span style={{ color: CONF.baixa }}>baixa</span> por equipamento: vem da média da categoria.</p>
      </div>
    </>}
    <div className="flex gap-2 border-l-2 border-warn pl-3 text-[11px] leading-relaxed text-muted-foreground">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
      <p>Limitações: composição média por categoria (FutuRaM, Europa 2023, cenário BAU), não análise laboratorial. Metal contido ≠ metal recuperável. Sem peso medido não há massa total. Não comprova recuperação nem conformidade.</p>
    </div>
  </div>;
}
