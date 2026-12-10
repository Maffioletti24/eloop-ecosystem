import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ShieldAlert } from "lucide-react";
import { PageShell } from "@/components/PageShell";
import { requireAuth } from "@/lib/require-auth";
import { pageMeta } from "@/lib/page-meta";
import { supabase } from "@/integrations/supabase/client";
import { estimarCO2e } from "@/lib/elp";

export const Route = createFileRoute("/esg")({
  ssr: false,
  beforeLoad: requireAuth,
  head: () => ({ meta: pageMeta("Impacto ESG — Eloop Token", "Indicadores ambientais e mitigação estimada de carbono (GHG Protocol, Escopo 3) da rastreabilidade de REEE no Eloop Token.") }),
  component: EsgPage,
});

type Ev = { weight_kg: number; status: string; created_at: string; elp_amount: number | null; categories: { nome: string; risk_level: "alto" | "medio" | "baixo" } | null };
const COLORS = ["#1DB954", "#4FA8E8", "#F5B544", "#E8664F", "#9B7BE8", "#4FD1C5", "#C9D44F", "#E84FA8"];
const n = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const card = { borderColor: "#1f2a1f", background: "#0F1A0F" };

function EsgPage() {
  const [events, setEvents] = useState<Ev[] | null>(null);
  useEffect(() => {
    supabase.from("disposal_events").select("weight_kg, status, created_at, elp_amount, categories(nome, risk_level)")
      .order("created_at", { ascending: true }).limit(1000)
      .then(({ data }) => setEvents((data ?? []) as Ev[]));
  }, []);

  const d = useMemo(() => {
    const all = events ?? [];
    const ok = all.filter((e) => e.status === "aprovado");
    const co2 = (e: Ev) => estimarCO2e(Number(e.weight_kg), e.categories?.risk_level ?? "baixo");
    const months = new Map<string, { mes: string; validado: number; pendente: number }>();
    const cats = new Map<string, number>();
    for (const e of all) {
      const k = e.created_at.slice(0, 7);
      const m = months.get(k) ?? { mes: `${k.slice(5)}/${k.slice(2, 4)}`, validado: 0, pendente: 0 };
      if (e.status === "aprovado") { m.validado += co2(e); const c = e.categories?.nome ?? "Sem categoria"; cats.set(c, (cats.get(c) ?? 0) + co2(e)); }
      else if (e.status !== "rejeitado") m.pendente += co2(e);
      months.set(k, m);
    }
    return {
      kg: ok.reduce((s, e) => s + Number(e.weight_kg), 0), co2: ok.reduce((s, e) => s + co2(e), 0),
      elp: ok.reduce((s, e) => s + Number(e.elp_amount ?? 0), 0), count: ok.length,
      monthly: [...months.entries()].sort().map(([, v]) => ({ ...v, validado: Math.round(v.validado), pendente: Math.round(v.pendente) })),
      byCat: [...cats.entries()].map(([name, value]) => ({ name, value: Math.round(value * 10) / 10 })).sort((a, b) => b.value - a.value),
    };
  }, [events]);

  const metrics = [
    { label: "REEE validado", value: `${n.format(d.kg)} kg`, sub: "PNRS Art. 33" },
    { label: "CO₂e evitado (est.)", value: `${n.format(d.co2 / 1000)} t`, sub: "GHG Protocol · Escopo 3" },
    { label: "ELP emitido", value: n.format(d.elp), sub: "lastro auditável" },
    { label: "Eventos validados", value: String(d.count), sub: "hash on-chain" },
  ];
  return (
    <PageShell title="Indicadores ESG">
      <p className="text-xs mb-4" style={{ color: "#7a8a7a" }}>Mitigação estimada de carbono dos seus descartes de REEE, organizada para relato no GHG Protocol (Escopo 3) e normas internacionais.</p>
      <div className="grid grid-cols-2 gap-3">
        {metrics.map((m) => <div key={m.label} className="rounded-2xl p-4 border" style={card}>
          <div className="text-[11px]" style={{ color: "#7a8a7a" }}>{m.label}</div>
          <div className="text-lg font-bold mt-1" style={{ color: "#1DB954" }}>{events ? m.value : "…"}</div>
          <div className="text-[9px] font-semibold tracking-wider mt-1" style={{ color: "#7A9E7A" }}>{m.sub}</div>
        </div>)}
      </div>

      <div className="mt-6 rounded-2xl border p-4" style={card}>
        <div className="text-sm font-semibold">CO₂e evitado por mês (kg)</div>
        <div className="text-[11px] mb-2" style={{ color: "#7a8a7a" }}>Validado conta para relato; pendente ainda não.</div>
        {d.monthly.length === 0 ? <p className="text-xs" style={{ color: "#7a8a7a" }}>Sem eventos ainda.</p> :
          <div className="h-56"><ResponsiveContainer><BarChart data={d.monthly}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1f2a1f" /><XAxis dataKey="mes" tick={{ fontSize: 10, fill: "#7a8a7a" }} />
            <YAxis tick={{ fontSize: 10, fill: "#7a8a7a" }} width={40} /><Tooltip contentStyle={{ background: "#0F1A0F", border: "1px solid #1f2a1f", fontSize: 11 }} />
            <Legend wrapperStyle={{ fontSize: 10 }} />
            <Bar dataKey="validado" name="Validado" stackId="a" fill="#1DB954" /><Bar dataKey="pendente" name="Pendente" stackId="a" fill="#F5B544" />
          </BarChart></ResponsiveContainer></div>}
      </div>

      <div className="mt-4 rounded-2xl border p-4" style={card}>
        <div className="text-sm font-semibold">% do CO₂e evitado por categoria</div>
        {d.byCat.length === 0 ? <p className="mt-1 text-xs" style={{ color: "#7a8a7a" }}>Disponível após o primeiro evento validado.</p> :
          <div className="h-64"><ResponsiveContainer><PieChart>
            <Pie data={d.byCat} dataKey="value" nameKey="name" innerRadius={45} outerRadius={85}>{d.byCat.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie>
            <Tooltip formatter={(v) => `${n.format(Number(v) / d.co2 * 100)}% · ${n.format(Number(v))} kg CO₂e`} contentStyle={{ background: "#0F1A0F", border: "1px solid #1f2a1f", fontSize: 11 }} />
            <Legend wrapperStyle={{ fontSize: 10 }} /></PieChart></ResponsiveContainer></div>}
      </div>

      <div className="mt-4 rounded-2xl border p-4 text-[11px] leading-relaxed" style={{ ...card, color: "#9aaa9a" }}>
        <div className="text-sm font-semibold mb-2" style={{ color: "#e5efe5" }}>Enquadramento para relato</div>
        <ul className="list-disc pl-4 space-y-1">
          <li><b>GHG Protocol – Escopo 3, Categoria 5</b> (resíduos gerados nas operações): o gerador do REEE relata a massa e o destino rastreados aqui.</li>
          <li><b>Emissões evitadas</b> pela reciclagem são informadas <b>separadamente</b> e não podem ser descontadas do inventário de Escopos 1, 2 ou 3.</li>
          <li>Referências: ISO 14064-1/-2, GRI 305 e 306, ISSB IFRS S2, CDP e SBTi (não aceita compensação por emissões evitadas nas metas).</li>
        </ul>
        <div className="mt-3 flex gap-2" style={{ color: "#F5B544" }}><ShieldAlert className="h-4 w-4 shrink-0" />
          <p>Limitações: fatores simplificados por nível de risco (1,1 / 2,0 / 3,5 kg CO₂e por kg), sem verificação de terceira parte. Use como indicador de gestão; para relato oficial, substitua por fatores auditados (ex.: ecoinvent, DEFRA, EPA WARM) e verificação independente.</p></div>
      </div>
    </PageShell>
  );
}
