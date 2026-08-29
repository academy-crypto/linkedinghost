import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { SourceBadge } from "./components/SourceBadge";
import { generateConciergePackage, type ConciergePackage } from "@ghost/concierge";

/**
 * Concierge (P1/P2): pacote mensal em bloco — auditoria + calendário +
 * rascunhos, com gate integrado (RF-03).
 */
export default function ConciergePage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [pkg, setPkg] = useState<ConciergePackage | null>(null);
  const [loading, setLoading] = useState(false);

  const weekKey = (() => {
    const d = new Date();
    const day = (d.getDay() + 6) % 7; // segunda = 0
    const monday = new Date(d);
    monday.setDate(d.getDate() - day);
    return monday.toISOString().slice(0, 10);
  })();

  const generate = async () => {
    if (!ws) return;
    setLoading(true);
    try {
      const profile = await appState.store.getProfile(ws.id);
      const keywordProfile = await appState.store.getKeywordProfile(ws.id);
      const stories = await appState.store.listStories(ws.id);
      const redactionRules = await appState.store.listRedactionRules(ws.id);

      if (!profile || !keywordProfile || stories.length === 0) {
        setPkg(null);
        return;
      }

      const result = generateConciergePackage({
        workspaceId: ws.id,
        profile,
        keywordProfile,
        stories: stories.map((s) => ({
          id: s.id,
          title: s.title,
          context: s.context,
          fact: s.fact,
          number: s.number,
          categories: s.categories,
          reuseCount: s.reuseCount,
        })),
        voice: ws.voice,
        redactionRules: redactionRules.map((r) => ({
          forbiddenTerm: r.forbiddenTerm,
          substituteTerm: r.substituteTerm,
          isActive: r.isActive,
        })),
        weekKey,
      });
      setPkg(result);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void generate();
  }, [ws?.id]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Concierge — pacote mensal</h1>
        <button
          onClick={() => void generate()}
          disabled={loading}
          className="rounded bg-slate-800 px-4 py-1.5 text-sm text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {loading ? "A gerar..." : "Regenerar pacote"}
        </button>
      </div>
      <p className="text-xs text-slate-400">
        Entrega em bloco: auditoria + calendário + rascunhos. Semana de {new Date(weekKey).toLocaleDateString()}.
      </p>

      {!pkg && !loading && (
        <p className="rounded-lg border bg-white p-4 text-sm text-slate-400">
          Completa o onboarding (perfil, keywords e histórias) para gerar o pacote.
        </p>
      )}

      {pkg && (
        <>
          {/* Resumo */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border bg-white p-4 shadow-sm">
              <div className="text-2xl font-bold text-slate-700">{pkg.audit.completenessScore}</div>
              <div className="text-xs text-slate-400">Score de auditoria</div>
            </div>
            <div className="rounded-lg border bg-white p-4 shadow-sm">
              <div className="text-2xl font-bold text-slate-700">{pkg.metadata.draftsApproved}</div>
              <div className="text-xs text-slate-400">Rascunhos aprovados</div>
            </div>
            <div className="rounded-lg border bg-white p-4 shadow-sm">
              <div className="text-2xl font-bold text-slate-700">{pkg.metadata.draftsFailed}</div>
              <div className="text-xs text-slate-400">Com falhas no gate</div>
            </div>
            <div className="rounded-lg border bg-white p-4 shadow-sm">
              <div className="text-2xl font-bold text-slate-700">{pkg.calendar.length}</div>
              <div className="text-xs text-slate-400">Temas no calendário</div>
            </div>
          </div>

          {/* Calendário */}
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-lg font-semibold">Calendário editorial</h2>
            {pkg.calendar.map((c) => (
              <div key={c.id} className="flex items-center justify-between border-b py-2 text-sm last:border-0">
                <span className="text-slate-700">{c.topic}</span>
                <span className="text-xs text-slate-400">
                  {new Date(c.scheduledFor).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>

          {/* Rascunhos com gate */}
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-lg font-semibold">Rascunhos ({pkg.drafts.length})</h2>
            {pkg.drafts.map((d) => (
              <div key={d.item.id} className="border-b py-3 text-sm last:border-0">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800">{d.item.topic}</span>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-medium ${
                      d.gateResult.status === "approved"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    Gate: {d.gateResult.status.toUpperCase()}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                  <SourceBadge source={d.item.source} />
                  <span>{d.item.body.slice(0, 160)}…</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
