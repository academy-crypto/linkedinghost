import { useEffect, useState } from "react";
import { BookOpen, Database, Layers, ShieldCheck, Users } from "lucide-react";
import { useAppStore, type Page } from "../lib/appState";

interface EquityStats {
  voiceConfigured: boolean;
  storiesCount: number;
  storiesReuses: number;
  evidenceCount: number;
  ndaRulesCount: number;
  contactsCount: number;
  warmContactsCount: number;
  leadsCount: number;
  snapshotsCount: number;
}

interface EditorialEquityCardProps {
  onNavigate?: (page: Page) => void;
}

export default function EditorialEquityCard({ onNavigate }: EditorialEquityCardProps) {
  const ws = useAppStore((s) => s.workspace);
  const store = useAppStore((s) => s.store);
  const setPage = useAppStore((s) => s.setPage);
  const navigate = onNavigate ?? setPage;

  const [stats, setStats] = useState<EquityStats | null>(null);

  useEffect(() => {
    if (!ws?.id) {
      setStats(null);
      return;
    }
    let cancelled = false;
    void Promise.all([
      store.listStories(ws.id).catch(() => []),
      store.listEvidence(ws.id).catch(() => []),
      store.listRedactionRules(ws.id).catch(() => []),
      store.listContacts(ws.id).catch(() => []),
      store.listLeads(ws.id).catch(() => []),
      store.listMaturitySnapshots(ws.id).catch(() => []),
    ]).then(([stories, evidences, rules, contacts, leads, snaps]) => {
      if (cancelled) return;
      setStats({
        voiceConfigured: Boolean(ws.voice.tone.trim() && ws.voice.audience.trim()),
        storiesCount: stories.length,
        storiesReuses: stories.reduce((acc, s) => acc + (s.reuseCount ?? 0), 0),
        evidenceCount: evidences.length,
        ndaRulesCount: rules.filter((r) => r.isActive).length,
        contactsCount: contacts.length,
        warmContactsCount: contacts.filter(
          (c) => c.connectionPhase === "connected" || c.connectionPhase === "relationship",
        ).length,
        leadsCount: leads.length,
        snapshotsCount: snaps.length,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [ws?.id, ws?.voice.tone, ws?.voice.audience, store]);

  if (!ws || !stats) return null;

  const cards = [
    {
      label: "Voice DNA",
      value: stats.voiceConfigured ? "Calibrada" : "Por definir",
      sub: ws.voice.tone || "Sem tom definido",
      icon: Layers,
      target: "settings" as Page,
    },
    {
      label: "Banco de Histórias",
      value: String(stats.storiesCount),
      sub: `${stats.storiesReuses} reutilização(ões) acumuladas`,
      icon: BookOpen,
      target: "stories" as Page,
    },
    {
      label: "Evidências & NDA",
      value: `${stats.evidenceCount} / ${stats.ndaRulesCount}`,
      sub: `${stats.evidenceCount} métrica(s) · ${stats.ndaRulesCount} regra(s) NDA`,
      icon: ShieldCheck,
      target: "settings" as Page,
    },
    {
      label: "Rede & Histórico",
      value: `${stats.contactsCount + stats.leadsCount}`,
      sub: `${stats.warmContactsCount} ligação(ões) quentes · ${stats.snapshotsCount} registo(s)`,
      icon: Users,
      target: "contacts" as Page,
    },
  ];

  return (
    <section
      data-testid="editorial-equity-card"
      aria-label="Património Editorial acumulado"
      className="rounded-xl border border-outline-variant bg-surface-container p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="font-serif text-lg font-medium text-on-surface">
            Património Editorial
          </h2>
        </div>
        <span className="font-mono text-xs text-on-surface-variant">
          Ativos acumulados que calibram a tua voz e protegem a tua marca
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => {
          const CardIcon = c.icon;
          return (
            <button
              key={c.label}
              type="button"
              onClick={() => navigate(c.target)}
              className="flex flex-col justify-between gap-2 rounded-lg border border-outline-variant bg-surface-container-low p-3.5 text-left transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                  {c.label}
                </span>
                <CardIcon className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              </div>
              <div>
                <p className="font-serif text-xl font-normal tabular-nums text-on-surface">
                  {c.value}
                </p>
                <p className="mt-0.5 truncate font-sans text-xs text-on-surface-variant">
                  {c.sub}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
