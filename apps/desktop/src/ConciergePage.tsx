import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { SourceBadge } from "./components/SourceBadge";
import { Card, CardHeader, Button, EmptyState, LoadingState, PageHeader } from "./components/ui";
import Icon from "./components/Icon";
import { AlertTriangle, CalendarDays, CheckCircle2, FileText, RefreshCw } from "lucide-react";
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
      <PageHeader
        title="Concierge — pacote mensal"
        subtitle={`Semana de ${new Date(weekKey).toLocaleDateString()}`}
        action={
          <Button variant="primary" onClick={() => void generate()} disabled={loading} aria-label="Regenerar pacote concierge">
            <Icon icon={RefreshCw} className="mr-1.5" />
            {loading ? "A gerar..." : "Regenerar pacote"}
          </Button>
        }
      />

      {loading && <LoadingState message="A gerar pacote concierge..." />}

      {!pkg && !loading && (
        <Card>
          <EmptyState
            icon={<Icon icon={FileText} />}
            message="Perfil, keywords e histórias necessários. Completa o onboarding primeiro."
          />
        </Card>
      )}

      {pkg && (
        <>
          {/* Resumo */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card>
              <div className="font-mono text-2xl font-bold text-primary">{pkg.audit.completenessScore}</div>
              <div className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">Score de auditoria</div>
            </Card>
            <Card>
              <div className="font-mono text-2xl font-bold text-primary">{pkg.metadata.draftsApproved}</div>
              <div className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">Rascunhos aprovados</div>
            </Card>
            <Card>
              <div className="font-mono text-2xl font-bold text-[#e4c56a]">{pkg.metadata.draftsFailed}</div>
              <div className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">Com falhas no gate</div>
            </Card>
            <Card>
              <div className="font-mono text-2xl font-bold text-primary">{pkg.calendar.length}</div>
              <div className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">Temas no calendário</div>
            </Card>
          </div>

          {/* Auditoria */}
          <Card>
            <CardHeader>Auditoria da estratégia</CardHeader>
            {pkg.audit.weaknesses.length > 0 && (
              <div className="mb-2">
                <span className="font-mono text-xs uppercase tracking-widest text-[#e4c56a]">Lacunas</span>
                <ul className="mt-1 list-inside list-disc text-xs text-on-surface-variant">
                  {pkg.audit.weaknesses.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            {pkg.audit.recommendations.length > 0 && (
              <div>
                <span className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                  Recomendações
                </span>
                <ul className="mt-1 list-inside list-disc text-xs text-on-surface-variant">
                  {pkg.audit.recommendations.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          {/* Calendário */}
          <Card>
            <CardHeader>Calendário editorial</CardHeader>
            {pkg.calendar.length === 0 ? (
              <EmptyState message="Sem temas no calendário." icon={<Icon icon={CalendarDays} />} />
            ) : (
              <ul className="divide-y">
                {pkg.calendar.map((c) => (
                  <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                    <span className="text-on-surface">{c.topic}</span>
                    <span className="font-mono text-xs text-on-surface-variant">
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
              <EmptyState message="Nenhum rascunho gerado." icon={<Icon icon={FileText} />} />
            ) : (
              <ul className="divide-y">
                {pkg.drafts.map((d) => {
                  const approved = d.gateResult.status === "approved";
                  return (
                    <li key={d.item.id} className="py-3 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-on-surface">{d.item.topic}</span>
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest ${
                            approved
                              ? "bg-secondary px-2 py-0.5 text-secondary-foreground"
                              : "bg-[#3a2f0a] px-2 py-0.5 text-[#e4c56a]"
                          }`}
                          role="status"
                          aria-live="polite"
                        >
                          <Icon icon={approved ? CheckCircle2 : AlertTriangle} />
                          Gate: {d.gateResult.status.toUpperCase()}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-xs text-on-surface-variant">
                        <SourceBadge source={d.item.source} />
                        <span className="truncate">{d.item.body.slice(0, 160)}…</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
