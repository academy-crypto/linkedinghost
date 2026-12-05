import { useEffect, useState } from "react";
import { BookOpen, Database, FileText, Layers, ShieldCheck, Users } from "lucide-react";
import { useAppStore, type Page } from "../lib/appState";

interface EquityStats {
  voiceConfigured: boolean;
  topicDnaConfigured: boolean;
  nicheLabel: string;
  bannedFramingsCount: number;
  keywordsCount: number;
  contentTotal: number;
  publishedCount: number;
  draftsCount: number;
  mediaCount: number;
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
  compact?: boolean;
  onNavigate?: (page: Page) => void;
}

export default function EditorialEquityCard({
  compact = false,
  onNavigate,
}: EditorialEquityCardProps) {
  const ws = useAppStore((s) => s.workspace);
  const store = useAppStore((s) => s.store);
  const setPage = useAppStore((s) => s.setPage);
  const lastSyncAt = useAppStore((s) => s.lastSync?.at);
  const draftUpdatedAt = useAppStore((s) => s.draft?.item?.updatedAt);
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
      typeof store.listContent === "function"
        ? store.listContent(ws.id).catch(() => [])
        : Promise.resolve([]),
      typeof store.getKeywordProfile === "function"
        ? store.getKeywordProfile(ws.id).catch(() => null)
        : Promise.resolve(null),
      typeof store.listMediaItems === "function"
        ? store.listMediaItems(ws.id).catch(() => [])
        : Promise.resolve([]),
    ]).then(([stories, evidences, rules, contacts, leads, snaps, contentItems, kw, mediaItems]) => {
      if (cancelled) return;
      const niche = ws.profile?.niche?.trim() ?? "";
      const bannedCount = ws.profile?.bannedFramings?.length ?? 0;
      const kwCount =
        (kw?.priorityKeywords?.length ?? 0) + (kw?.differentiationKeywords?.length ?? 0);
      const publishedCount = contentItems.filter((c) => c.status === "published").length;
      setStats({
        voiceConfigured: Boolean(ws.voice.tone.trim() && ws.voice.audience.trim()),
        topicDnaConfigured: Boolean(niche || bannedCount > 0 || kwCount > 0),
        nicheLabel: niche,
        bannedFramingsCount: bannedCount,
        keywordsCount: kwCount,
        contentTotal: contentItems.length,
        publishedCount,
        draftsCount: contentItems.length - publishedCount,
        mediaCount: mediaItems.length,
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
  }, [
    ws?.id,
    ws?.updatedAt,
    ws?.voice.tone,
    ws?.voice.audience,
    ws?.profile?.niche,
    ws?.profile?.bannedFramings?.length,
    lastSyncAt,
    draftUpdatedAt,
    store,
  ]);

  if (!ws) return null;

  if (!stats) {
    return (
      <section
        data-testid="editorial-equity-loading"
        aria-label="A carregar património editorial"
        className={`rounded-md border border-outline-variant bg-surface-container ${compact ? "p-4 space-y-2.5" : "p-5 space-y-3"}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="h-4 w-36 rounded bg-surface-container-high animate-pulse motion-reduce:animate-none" />
          <div className="h-3.5 w-16 rounded bg-surface-container-high animate-pulse motion-reduce:animate-none" />
        </div>
        <div className="h-24 rounded-md bg-surface-container-low animate-pulse motion-reduce:animate-none" />
      </section>
    );
  }

  const dnaValue = stats.topicDnaConfigured
    ? stats.nicheLabel
      ? "Voz + Nicho"
      : "Voz + DNA"
    : stats.voiceConfigured
      ? "Voz ativa"
      : "Por definir";

  const dnaSub = [
    stats.nicheLabel || ws.voice.tone || "Sem tom definido",
    `${stats.keywordsCount} kw`,
    `${stats.bannedFramingsCount} veto(s)`,
  ].join(" · ");

  const items = [
    {
      label: "Voice & Topic DNA",
      value: dnaValue,
      sub: dnaSub,
      icon: Layers,
      target: "settings" as Page,
    },
    {
      label: "Conteúdos",
      value: String(stats.contentTotal),
      sub: `${stats.publishedCount} pub. · ${stats.draftsCount} rasc.`,
      icon: FileText,
      target: "calendar" as Page,
    },
    {
      label: "Acervo & Media",
      value: `${stats.storiesCount} / ${stats.mediaCount}`,
      sub: `${stats.storiesReuses} usos · ${stats.mediaCount} media`,
      icon: BookOpen,
      target: "vault" as Page,
    },
    {
      label: "Evidências & NDA",
      value: `${stats.evidenceCount} / ${stats.ndaRulesCount}`,
      sub: `${stats.evidenceCount} métrica(s) · ${stats.ndaRulesCount} NDA`,
      icon: ShieldCheck,
      target: "settings" as Page,
    },
    {
      label: "Rede & Histórico",
      value: `${stats.contactsCount + stats.leadsCount}`,
      sub: `${stats.warmContactsCount} quentes · ${stats.snapshotsCount} reg.`,
      icon: Users,
      target: "contacts" as Page,
    },
  ];

  if (compact) {
    return (
      <section
        data-testid="editorial-equity-card"
        aria-label="Património Editorial acumulado"
        className="rounded-md border border-outline-variant bg-surface-container p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="font-serif text-base font-medium text-on-surface">
              Património Editorial
            </h2>
          </div>
          <span className="font-mono text-xs tabular-nums text-on-surface-variant">
            {stats.contentTotal +
              stats.storiesCount +
              stats.evidenceCount +
              stats.mediaCount +
              stats.ndaRulesCount +
              stats.contactsCount +
              stats.leadsCount}{" "}
            ativos
          </span>
        </div>

        <div className="divide-y divide-outline-variant rounded-md bg-surface-container-low">
          {items.map((c) => {
            const CardIcon = c.icon;
            return (
              <button
                key={c.label}
                type="button"
                onClick={() => navigate(c.target)}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-surface-container-high first:rounded-t-md last:rounded-b-md"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <CardIcon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0">
                    <span className="block truncate font-sans text-xs font-medium text-on-surface">
                      {c.label}
                    </span>
                    <span className="block truncate font-sans text-xs text-on-surface-variant">
                      {c.sub}
                    </span>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-on-surface">
                  {c.value}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section
      data-testid="editorial-equity-card"
      aria-label="Património Editorial acumulado"
      className="rounded-md border border-outline-variant bg-surface-container p-5 space-y-4"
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

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {items.map((c) => {
          const CardIcon = c.icon;
          return (
            <button
              key={c.label}
              type="button"
              onClick={() => navigate(c.target)}
              className="flex flex-col justify-between gap-2 rounded-md bg-surface-container-low p-3.5 text-left transition-colors hover:bg-surface-container-high"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                  {c.label}
                </span>
                <CardIcon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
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
