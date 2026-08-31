import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { SourceBadge } from "./components/SourceBadge";
import { Card, CardHeader, Button, EmptyState, LoadingState, PageHeader } from "./components/ui";
import { generateConciergePackage, type ConciergePackage } from "@ghost/concierge";
import { formatWeekKey } from "./lib/dates";

/**
 * Concierge (P1/P2): pacote mensal em bloco — auditoria + calendário +
 * rascunhos, com gate integrado (RF-03).
 */
export default function ConciergePage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [pkg, setPkg] = useState<ConciergePackage | null>(null);
  const [loading, setLoading] = useState(false);

  const weekKey = formatWeekKey();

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

      // Persistir rascunhos aprovados na store (RF-03: gate integrado).
      for (const draft of result.drafts) {
        await appState.store.saveDraft(draft);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void generate();
  }, [ws?.id]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Concierge — pacote mensal"
        subtitle={`Semana de ${new Date(weekKey).toLocaleDateString()}`}
        action={
          <Button variant="primary" onClick={() => void generate()} disabled={loading} aria-label="Regenerar pacote concierge">
            {loading ? "A gerar..." : "Regenerar pacote"}
          </Button>
        }
      />

      {loading && <LoadingState message="A gerar pacote concierge..." />}

      {!pkg && !loading && (
        <Card>
          <EmptyState
            icon="📋"
            message="Perfil, keywords e histórias necessários. Completa o onboarding primeiro."
          />
        </Card>
      )}

      {pkg && (
        <>
          {/* Resumo */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card>
              <div className="text-2xl font-bold text-slate-700">{pkg.audit.completenessScore}</div>
              <div className="text-xs text-slate-400">Score de auditoria</div>
            </Card>
            <Card>
              <div className="text-2xl font-bold text-slate-700">{pkg.metadata.draftsApproved}</div>
              <div className="text-xs text-slate-400">Rascunhos aprovados</div>
            </Card>
            <Card>
              <div className="text-2xl font-bold text-slate-700">{pkg.metadata.draftsFailed}</div>
              <div className="text-xs text-slate-400">Com falhas no gate</div>
            </Card>
            <Card>
              <div className="text-2xl font-bold text-slate-700">{pkg.calendar.length}</div>
              <div className="text-xs text-slate-400">Temas no calendário</div>
            </Card>
          </div>

          {/* Calendário */}
          <Card>
            <CardHeader>Calendário editorial</CardHeader>
            {pkg.calendar.length === 0 ? (
              <EmptyState message="Sem temas no calendário." icon="📅" />
            ) : (
              <ul className="divide-y">
                {pkg.calendar.map((c) => (
                  <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                    <span className="text-slate-700">{c.topic}</span>
                    <span className="text-xs text-slate-400">
                      {new Date(c.scheduledFor).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Rascunhos com gate */}
          <Card>
            <CardHeader>Rascunhos ({pkg.drafts.length})</CardHeader>
            {pkg.drafts.length === 0 ? (
              <EmptyState message="Nenhum rascunho gerado." icon="📝" />
            ) : (
              <ul className="divide-y">
                {pkg.drafts.map((d) => (
                  <li key={d.item.id} className="py-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-800">{d.item.topic}</span>
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-medium ${
                          d.gateResult.status === "approved"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-red-100 text-red-700"
                        }`}
                        role="status"
                        aria-live="polite"
                      >
                        Gate: {d.gateResult.status.toUpperCase()}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                      <SourceBadge source={d.item.source} />
                      <span className="truncate">{d.item.body.slice(0, 160)}…</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
