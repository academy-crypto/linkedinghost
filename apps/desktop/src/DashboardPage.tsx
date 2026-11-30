import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "./lib/appState";
import { estadoGate, rotuloGate } from "./lib/copy";
import { runSync } from "./lib/syncService";
import { useToast } from "./components/ToastProvider";
import { DraftEditor } from "./components/DraftEditor";
import { MediaGalleryPicker } from "./components/MediaGalleryPicker";
import { PublishDialog } from "./components/PublishDialog";
import ProfileBusinessCard from "./components/ProfileBusinessCard";
import {
  CheckCircle2,
  Circle,
  ClipboardList,
  Clock,
  FileText,
  History,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UnfoldVertical,
} from "lucide-react";
import type {
  ContentGateResult,
  ContentItem,
  KeywordProfile,
  PersonaType,
  PostEngagement,
  Profile,
  PromptEvidence,
  RedactionRule,
} from "@ghost/domain";
import { PERSONA_PRESETS, PLANS, runGate, type PlanTier } from "@ghost/domain";

type PipelineFilter = "all" | "drafts" | "validated" | "scheduled";

function buildUpdatedDraftItem(item: ContentItem, bodyText: string): ContentItem {
  const trimmed = bodyText.trim();
  const paragraphs = trimmed.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
  const hook = paragraphs[0] ?? trimmed;
  const conclusion = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1]! : hook;
  const development = paragraphs.length > 2 ? paragraphs.slice(1, -1).join("\n\n") : hook;
  const lines = trimmed
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const lastLine = lines[lines.length - 1] ?? "";
  const cta = lastLine.includes("?") ? lastLine : (item.cta ?? "");
  const hashtags = Array.from(new Set(trimmed.match(/#[\p{L}\p{N}_]+/gu) ?? []));
  return {
    ...item,
    body: bodyText,
    structure: trimmed
      ? {
        hook: hook.slice(0, 300),
        development: development.slice(0, 4000),
        conclusion: conclusion.slice(0, 500),
      }
      : item.structure,
    cta: cta.slice(0, 300),
    hashtags,
    updatedAt: new Date().toISOString(),
  };
}

export default function DashboardPage() {
  const store = useAppStore((s) => s.store);
  const workspace = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const draft = useAppStore((s) => s.draft);
  const audit = useAppStore((s) => s.audit);
  const isPlatformAdmin = useAppStore((s) => s.isPlatformAdmin);
  const lastSync = useAppStore((s) => s.lastSync);
  const setDraft = useAppStore((s) => s.setDraft);
  const setPage = useAppStore((s) => s.setPage);
  const setLastSync = useAppStore((s) => s.setLastSync);
  const toast = useToast();
  const [items, setItems] = useState<ContentItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<PipelineFilter>("all");
  const [publishingItem, setPublishingItem] = useState<ContentItem | null>(null);
  const [editingDraft, setEditingDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [engagements, setEngagements] = useState<PostEngagement[]>([]);
  const [engagementInputs, setEngagementInputs] = useState<Record<string, { likes: string; comments: string }>>({});
  const [profile, setProfile] = useState<Profile | null>(null);
  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [activePlan, setActivePlan] = useState<PlanTier>("free");
  const [pendingRequests, setPendingRequests] = useState<number>(0);
  const [keywordProfile, setKeywordProfile] = useState<KeywordProfile | null>(null);
  const [redactionRules, setRedactionRules] = useState<RedactionRule[]>([]);
  const [evidence, setEvidence] = useState<PromptEvidence[]>([]);

  const activeDraft = draft && draft.item.workspaceId === workspace?.id ? draft : null;

  useEffect(() => {
    setItems([]);
    setEditingDraft(false);
    setPublishingItem(null);
    setEngagements([]);
    setProfile(null);
    setCreditBalance(0);
    setKeywordProfile(null);
    setRedactionRules([]);
    setEvidence([]);

    if (workspace) {
      let cancelled = false;
      store
        .listContent(workspace.id)
        .then((list) => {
          if (cancelled) return;
          setItems(list);
        })
        .catch(() => {
          // Mantém estado vazio em caso de falha na leitura local
        });
      return () => {
        cancelled = true;
      };
    }
  }, [workspace?.id, store]);

  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    void Promise.all([
      store.listEngagements(workspace.id),
      store.getCreditBalance(workspace.id),
      store.getActivePlan(workspace.id),
      store.getProfile(workspace.id),
      store.getKeywordProfile(workspace.id).catch(() => null),
      store.listRedactionRules(workspace.id).catch(() => [] as RedactionRule[]),
      store.listEvidence(workspace.id).catch(() => []),
    ]).then(([engs, bal, plan, prof, kw, rules, ev]) => {
      if (cancelled) return;
      setEngagements(engs);
      setCreditBalance(bal);
      setActivePlan(plan);
      setProfile(prof);
      setKeywordProfile(kw);
      setRedactionRules(rules);
      setEvidence(
        ev.map((e) => ({
          claim: e.claim,
          number: e.number,
          source: e.source,
          date: e.date,
        })),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [workspace?.id, store]);

  // Fase 5 (opcional): badge de pedidos de subscrição pendentes, visível só
  // para platform admin (tabela platform_admins). Cliente comum não vê.
  useEffect(() => {
    if (!isPlatformAdmin) {
      setPendingRequests(0);
      return;
    }
    let cancelled = false;
    store
      .listBillingRequests()
      .then((reqs) => {
        if (!cancelled) setPendingRequests(reqs.filter((r) => r.status === "pending").length);
      })
      .catch(() => {
        if (!cancelled) setPendingRequests(0);
      });
    return () => {
      cancelled = true;
    };
  }, [isPlatformAdmin, workspace?.id, store]);

  const handleRecordEngagement = async (itemId: string) => {
    if (!workspace) return;
    const input = engagementInputs[itemId];
    const likes = Number(input?.likes ?? "0");
    const comments = Number(input?.comments ?? "0");
    if (Number.isNaN(likes) || Number.isNaN(comments) || likes < 0 || comments < 0) return;
    const eng = await store.recordEngagement({
      id: crypto.randomUUID(),
      workspaceId: workspace.id,
      contentItemId: itemId,
      likes,
      comments,
      shares: 0,
      impressions: 0,
      recordedAt: new Date().toISOString(),
    });
    setEngagements((prev) => [eng, ...prev]);
    setEngagementInputs((prev) => ({ ...prev, [itemId]: { likes: "", comments: "" } }));
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const summary = await runSync(store, user);
      setLastSync({ sent: summary.sent, failed: summary.failed, error: summary.error });
    } finally {
      setSyncing(false);
    }
  };

  // Persona label
  const personaKey: PersonaType = (workspace?.persona as PersonaType) || "P2";
  const personaLabel = PERSONA_PRESETS[personaKey]?.label ?? "Líder & Gestor";

  // Publicações reais do store (+ rascunho em memória do workspace se houver)
  const displayItems: ContentItem[] = useMemo(() => {
    if (items.length > 0) return items;
    if (activeDraft?.item) return [activeDraft.item];
    return [];
  }, [items, activeDraft?.item]);

  const evaluateGateForItem = (
    item: ContentItem,
    kw: KeywordProfile | null = keywordProfile,
    rules: RedactionRule[] = redactionRules,
    ev: PromptEvidence[] = evidence,
  ): ContentGateResult => {
    return runGate({
      content: item,
      keywordProfile: { priorityKeywords: kw?.priorityKeywords ?? [] },
      redactionRules: rules,
      language: workspace?.voice.language ?? "pt-PT",
      evidence: ev,
    });
  };

  const persistAndValidateDraft = async (
    itemToSave: ContentItem,
  ): Promise<{ item: ContentItem; gate: ContentGateResult }> => {
    if (!workspace) throw new Error("Workspace não carregado.");
    const [kw, rules, rawEv] = await Promise.all([
      store.getKeywordProfile(workspace.id).catch(() => keywordProfile),
      store.listRedactionRules(workspace.id).catch(() => redactionRules),
      store.listEvidence(workspace.id).catch(() => []),
    ]);
    const ev: PromptEvidence[] = rawEv.length > 0
      ? rawEv.map((e) => ({ claim: e.claim, number: e.number, source: e.source, date: e.date }))
      : evidence;
    const freshGate = evaluateGateForItem(itemToSave, kw, rules, ev);
    const saved = await store.saveDraft({
      item: itemToSave,
      gateResult: freshGate,
      correctionIterations: 0,
    });
    setDraft({ item: saved.item, gate: saved.gate });
    setItems((prev) =>
      prev.some((i) => i.id === saved.item.id)
        ? prev.map((i) => (i.id === saved.item.id ? saved.item : i))
        : [saved.item, ...prev],
    );
    return saved;
  };

  const handleFinishEditing = async () => {
    if (!activeDraft) {
      setEditingDraft(false);
      return null;
    }
    setSavingDraft(true);
    try {
      const saved = await persistAndValidateDraft(activeDraft.item);
      setEditingDraft(false);
      if (saved.gate.status === "approved") {
        toast.success("Rascunho guardado e validado pelo Gate.");
      } else {
        toast.info("Rascunho guardado, mas ainda tem critérios do Gate por cumprir.");
      }
      return saved;
    } catch (e) {
      toast.error(`Erro ao guardar rascunho: ${(e as Error).message}`);
      return null;
    } finally {
      setSavingDraft(false);
    }
  };

  const handleRequestPublish = async (targetItem: ContentItem) => {
    if (!workspace) return;
    let itemToPublish = targetItem;
    let gateStatus: ContentGateResult["status"] | undefined =
      activeDraft?.item.id === targetItem.id ? activeDraft.gate?.status : undefined;

    if (editingDraft && activeDraft && activeDraft.item.id === targetItem.id) {
      const saved = await handleFinishEditing();
      if (!saved) return;
      itemToPublish = saved.item;
      gateStatus = saved.gate.status;
    } else if (activeDraft?.item.id === targetItem.id || !targetItem.lastGateResultId) {
      const saved = await persistAndValidateDraft(targetItem);
      itemToPublish = saved.item;
      gateStatus = saved.gate.status;
    } else {
      const freshGate = evaluateGateForItem(targetItem);
      gateStatus = freshGate.status;
    }

    if (gateStatus !== "approved") {
      toast.error("Publicação bloqueada: o rascunho não passou no Gate editorial.");
      return;
    }
    setPublishingItem(itemToPublish);
  };

  const filteredItems = useMemo(() => {
    if (activeFilter === "drafts") return displayItems.filter((i) => i.status === "draft");
    if (activeFilter === "validated") return displayItems.filter((i) => i.status === "ready");
    if (activeFilter === "scheduled") return displayItems.filter((i) => i.status === "scheduled");
    return displayItems;
  }, [displayItems, activeFilter]);

  // Auditoria Score
  const completenessScore = audit?.completenessScore ?? null;

  // Published count real
  const publishedCount = displayItems.filter((i) => i.status === "published").length;

  // Credits instead of tokens
  const planCreditsTotal = PLANS[activePlan].limits.aiCredits;
  const creditsPercentAvailable = planCreditsTotal > 0
    ? Math.max(0, Math.min(100, Math.round((creditBalance / planCreditsTotal) * 100)))
    : 0;

  // Weekly trend calculation
  const lastWeekPublishedCount = useMemo(() => {
    const now = new Date();
    const dayOfWeek = (now.getDay() + 6) % 7; // 0 = Seg, 6 = Dom
    const monday = new Date(now);
    monday.setDate(now.getDate() - dayOfWeek);
    monday.setHours(0, 0, 0, 0);
    const startOfLastWeek = new Date(monday);
    startOfLastWeek.setDate(startOfLastWeek.getDate() - 7);

    return displayItems.filter((i) => {
      if (i.status !== "published" || !i.publishedAt) return false;
      const d = new Date(i.publishedAt);
      return d >= startOfLastWeek && d < monday;
    }).length;
  }, [displayItems]);

  const weekTrend = publishedCount - lastWeekPublishedCount;

  // Weekly goal based on plan
  const weeklyGoal = Math.max(1, Math.round(PLANS[activePlan].limits.maxPosts / 4));

  // Engajamento real dos últimos registos
  const totalLikes = useMemo(
    () => engagements.reduce((acc, curr) => acc + (curr.likes ?? 0), 0),
    [engagements],
  );
  const totalComments = useMemo(
    () => engagements.reduce((acc, curr) => acc + (curr.comments ?? 0), 0),
    [engagements],
  );
  const totalInteractions = totalLikes + totalComments;
  const avgEngagementRate = useMemo(() => {
    if (engagements.length === 0) return null;
    const totalImpressions = engagements.reduce((acc, curr) => acc + (curr.impressions || 0), 0);
    if (totalImpressions > 0) {
      return ((totalInteractions / totalImpressions) * 100).toFixed(1);
    }
    return (totalInteractions / engagements.length).toFixed(1);
  }, [engagements, totalInteractions]);

  // Publicações por dia da semana (Segunda a Domingo)
  const weekDayStatus = useMemo(() => {
    const days = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
    const now = new Date();
    // Encontra a segunda-feira da semana atual
    const dayOfWeek = (now.getDay() + 6) % 7; // 0 = Seg, 6 = Dom
    const monday = new Date(now);
    monday.setDate(now.getDate() - dayOfWeek);
    monday.setHours(0, 0, 0, 0);

    return days.map((dayLabel, idx) => {
      const targetDate = new Date(monday);
      targetDate.setDate(monday.getDate() + idx);
      const isToday = idx === dayOfWeek;
      const isPast = idx <= dayOfWeek;
      const hasPost = displayItems.some((item) => {
        if (item.status !== "published" || !item.publishedAt) return false;
        const postDate = new Date(item.publishedAt);
        return postDate.toDateString() === targetDate.toDateString();
      });
      return { dayLabel, hasPost, isToday, isPast };
    });
  }, [displayItems]);

  return (
    <div className="mx-auto max-w-7xl space-y-8 pb-12">
      {/* ─── Top Header Bar ─────────────────────────────────────────────── */}
      <header className="flex flex-col justify-between gap-4 border-b border-outline-variant/20 pb-6 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-serif text-3xl font-normal tracking-tight text-on-surface md:text-4xl">
              Dashboard Editorial
            </h1>
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing}
              title={
                lastSync && lastSync.failed > 0
                  ? `A última sincronização não terminou (${lastSync.failed} por enviar). Clica para tentar de novo.`
                  : "Clica para sincronizar agora"
              }
              className={`flex min-h-[28px] items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs transition-all ${lastSync && lastSync.failed > 0
                  ? "border-error/40 bg-error/10 text-error hover:bg-error/20"
                  : "border-secondary/30 bg-secondary/10 text-secondary hover:bg-secondary/20"
                }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${syncing ? "animate-spin" : ""} ${lastSync && lastSync.failed > 0 ? "bg-error" : "bg-secondary"
                }`} />
              {syncing
                ? "A sincronizar..."
                : lastSync && lastSync.failed > 0
                  ? `${lastSync.failed} por sincronizar`
                  : "Tudo sincronizado"}
            </button>
          </div>
          <p className="mt-1 font-sans text-sm text-on-surface-variant">
            {user?.name || workspace?.name || "Autor Executivo"} •{" "}
            <span className="font-medium text-on-surface">{personaLabel} &amp; Thought Leadership</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Platform Admin: badge de pedidos pendentes (Fase 5) */}
          {isPlatformAdmin && pendingRequests > 0 && (
            <button
              type="button"
              onClick={() => setPage("admin")}
              title={`${pendingRequests} pedido(s) de subscrição pendente(s) — gerir na Consola de Administração`}
              className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 font-mono text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
            >
              <ClipboardList className="h-4 w-4" />
              <span>{pendingRequests} pendente{pendingRequests === 1 ? "" : "s"}</span>
            </button>
          )}

          {/* Workspace Switcher Pill */}
          <button
            type="button"
            onClick={() => setPage("settings")}
            className="flex min-h-[36px] items-center gap-2 rounded-xl border border-outline-variant/30 bg-surface-container px-3 py-2 transition-colors hover:border-outline"
            title="Definições do Workspace"
          >
            <FileText className="h-4 w-4 text-outline" />
            <span className="font-sans text-xs font-semibold text-on-surface">
              {workspace?.name ? `${PLANS[activePlan].label} • ${workspace.name}` : `${PLANS[activePlan].label} • Novo Workspace`}
            </span>
            <UnfoldVertical className="h-3.5 w-3.5 text-outline" />
          </button>

          {/* Primary CTA Button */}
          <button
            type="button"
            onClick={() => setPage("architect")}
            className="flex min-h-[36px] items-center gap-2 rounded-xl bg-primary px-4 py-2.5 font-sans text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-active"
          >
            <Plus className="h-4 w-4" />
            <span>Novo Rascunho</span>
          </button>
        </div>
      </header>

      {/* ─── Executive Metrics Row (Bento Style) ─────────────────────────── */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {/* Metric Card 1: Publicados Esta Semana */}
        <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-outline-variant/30 bg-surface-container-low p-6 transition-all hover:border-outline-variant/60">
          <div className="flex items-start justify-between">
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
              Publicados Esta Semana
            </span>
            <span className="flex items-center gap-1 rounded border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-xs text-success">
              <TrendingUp className="h-3 w-3" /> {weekTrend > 0 ? "+" : ""}{weekTrend} vs anterior
            </span>
          </div>
          <div className="my-4">
            <div className="font-serif text-5xl font-normal text-on-surface">{publishedCount}</div>
            <p className="mt-1 font-sans text-xs text-on-surface-variant">Meta semanal: {weeklyGoal} {weeklyGoal === 1 ? "artigo" : "artigos"}</p>
          </div>
          {/* 7-Segment Bar Breakdown Real */}
          <div className="grid grid-cols-7 gap-1.5 border-t border-outline-variant/20 pt-3">
            {weekDayStatus.map((d) => (
              <div
                key={d.dayLabel}
                className={`h-1.5 rounded-full ${d.hasPost
                    ? "bg-primary"
                    : d.isToday
                      ? "bg-outline border border-primary/40"
                      : "bg-surface-variant"
                  }`}
                title={`${d.dayLabel}: ${d.hasPost ? "Publicado" : d.isPast ? "Sem publicação" : "Agendado/Futuro"}`}
              />
            ))}
          </div>
        </div>

        {/* Metric Card 2: Créditos Disponíveis */}
        <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-outline-variant/30 bg-surface-container-low p-6 transition-all hover:border-outline-variant/60">
          <div className="flex items-start justify-between">
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
              Créditos Disponíveis
            </span>
            <span className="rounded border border-secondary/30 bg-secondary/10 px-2 py-0.5 font-mono text-xs text-secondary">
              {PLANS[activePlan].label}
            </span>
          </div>
          <div className="my-4">
            <div className="flex items-baseline gap-2">
              <span className="font-serif text-3xl text-on-surface md:text-4xl">
                {creditBalance}
              </span>
              <span className="font-mono text-xs text-on-surface-variant">créditos de {PLANS[activePlan].label}</span>
            </div>
            {creditBalance === 0 ? (
              <button
                type="button"
                onClick={() => setPage("billing")}
                className="mt-2 min-h-[28px] rounded-lg bg-secondary/10 px-2.5 py-1 font-mono text-xs text-secondary hover:bg-secondary/20"
              >
                Carregar créditos
              </button>
            ) : (
              <p className="mt-1 font-sans text-xs text-on-surface-variant">
                {creditsPercentAvailable}% da quota mensal disponível
              </p>
            )}
          </div>
        </div>

        {/* Metric Card 3: Taxa Média de Engajamento */}
        <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-outline-variant/30 bg-surface-container-low p-6 transition-all hover:border-outline-variant/60">
          <div className="flex items-start justify-between">
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
              Taxa Média de Engajamento
            </span>
            <span className="rounded border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-xs text-accent">
              {engagements.length > 0 ? `${totalInteractions} interações` : "Registo Manual (0)"}
            </span>
          </div>
          <div className="my-4 flex items-baseline justify-between gap-3">
            <div>
              <div className="font-serif text-5xl font-normal tabular-nums text-on-surface">
                {avgEngagementRate ? `${avgEngagementRate}%` : "0.0%"}
              </div>
              <p className="mt-1 font-sans text-xs text-on-surface-variant">
                {engagements.length > 0
                  ? `${totalInteractions} interações em ${engagements.length} publicação(ões)`
                  : "Sem métricas registadas ainda"}
              </p>
            </div>
            {/* Detalhe real tabular (sem sparkline decorativa hardcoded) */}
            {engagements.length > 0 ? (
              <dl className="shrink-0 space-y-1 text-right font-mono text-xs tabular-nums text-on-surface-variant">
                <div>
                  <dt className="sr-only">Likes</dt>
                  <dd className="text-on-surface">{totalLikes} likes</dd>
                </div>
                <div>
                  <dt className="sr-only">Comentários</dt>
                  <dd>{totalComments} coment.</dd>
                </div>
              </dl>
            ) : (
              <span className="shrink-0 rounded-lg border border-dashed border-outline-variant/40 px-2.5 py-1.5 font-mono text-xs text-on-surface-variant">
                Sem histórico
              </span>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-outline-variant/20 pt-2 text-on-surface-variant">
            <span className="font-mono text-xs">Período: Últimos 30 dias</span>
            <span className="font-mono text-xs text-primary">Nicho {workspace?.persona ?? "Líder"}</span>
          </div>
        </div>
      </section>

      {/* ─── Profile Health & Business Card Row ────────────────────────── */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Auditoria do Perfil Scorecard */}
        <div className="flex flex-col justify-between rounded-2xl border border-outline-variant/30 bg-surface-container-low p-6">
          <div>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium text-on-surface">Auditoria do perfil</h2>
              <ShieldCheck className="h-5 w-5 text-outline" />
            </div>

            {/* Score Display */}
            <div className="mb-6 flex items-baseline gap-2">
              <span className="font-serif text-5xl font-semibold text-primary">
                {completenessScore !== null ? completenessScore : "—"}
              </span>
              <span className="font-mono text-sm text-on-surface-variant">/ 100</span>
            </div>

            <div className="space-y-3">
              <span className="block font-mono text-xs uppercase tracking-widest text-primary">
                Otimizações Críticas
              </span>
              {profile === null ? (
                <div className="text-on-surface-variant text-xs">
                  <p>Preenche o teu perfil para veres a tua auditoria real.</p>
                  <button
                    type="button"
                    onClick={() => setPage("settings")}
                    className="mt-2 min-h-[28px] rounded-lg bg-secondary/10 px-2.5 py-1 font-mono text-xs text-secondary hover:bg-secondary/20"
                  >
                    Preencher perfil
                  </button>
                </div>
              ) : (
                <ul className="space-y-2.5 font-sans text-xs text-on-surface-variant">
                  <li className="flex items-center gap-2">
                    {profile?.headline && profile.headline.length > 20 ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-secondary" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-accent" />
                    )}
                    <span>Headline preenchida</span>
                  </li>
                  <li className="flex items-center gap-2">
                    {profile?.summary && profile.summary.length > 100 ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-secondary" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-accent" />
                    )}
                    <span>Resumo preenchido</span>
                  </li>
                  <li className="flex items-center gap-2">
                    {(profile?.skills?.length ?? 0) >= 3 ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-secondary" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-accent" />
                    )}
                    <span>Competências adicionadas</span>
                  </li>
                  <li className="flex items-center gap-2">
                    {audit?.weaknesses?.[0] ? (
                      <Circle className="h-4 w-4 shrink-0 text-accent" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-secondary" />
                    )}
                    <span>
                      {audit?.weaknesses?.[0] ?? "Experiência com métricas de impacto"}
                    </span>
                  </li>
                </ul>
              )}
            </div>
          </div>

          <div className="mt-6 border-t border-outline-variant/20 pt-6">
            <button
              type="button"
              onClick={() => setPage("settings")}
              className="flex w-full min-h-[36px] items-center justify-center gap-2 rounded-xl border border-outline-variant/40 bg-surface-container px-3 py-2 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Re-analisar Perfil LinkedIn</span>
            </button>
          </div>
        </div>

        {/* Profile Business Card */}
        <ProfileBusinessCard />
      </section>

      {/* ─── Quality Gate & Latest Draft Panel ─────────────────────────── */}
      <section className="flex flex-col justify-between rounded-2xl border border-outline-variant/30 bg-surface-container-low p-6">
        {!activeDraft?.item && displayItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 px-4 text-center my-auto">
            <div className="w-12 h-12 rounded-2xl bg-surface-container-high border border-outline-variant/60 flex items-center justify-center text-outline mb-3">
              <FileText className="h-6 w-6 text-primary/70" />
            </div>
            <h2 className="font-serif text-lg font-medium text-on-surface">Nenhum rascunho em validação</h2>
            <p className="font-sans text-xs text-on-surface-variant mt-1 max-w-md">
              Ainda não tens rascunhos criados. Cria uma publicação no Arquiteto ou regista tópicos no Banco de Histórias para começar.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setPage("architect")}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Criar com Arquiteto
              </button>
              <button
                type="button"
                onClick={() => setPage("stories")}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant/40 bg-surface-container px-3.5 py-2 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
              >
                Banco de Histórias
              </button>
            </div>
          </div>
        ) : (
          (() => {
            const activeItem = activeDraft?.item ?? displayItems[0];
            const activeGate = activeDraft?.gate;
            const isGateApproved = activeGate?.status === "approved";
            return (
              <>
                <div>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="font-serif text-xl font-medium text-on-surface">
                        {isGateApproved ? "Último rascunho aprovado" : "Rascunho por validar pelo Gate"}
                      </h2>
                      <span className="flex items-center gap-1 rounded border border-outline-variant/40 bg-surface-container px-2 py-0.5 font-mono text-xs text-on-surface-variant">
                        <Sparkles className="h-3 w-3" /> {activeItem?.source === "ai_generated" ? "Gerado por IA" : "Gerado offline"}
                      </span>
                    </div>
                    {activeGate ? (
                      <span
                        className={`rounded border px-2 py-0.5 font-mono text-xs font-bold ${isGateApproved
                            ? "border-success/30 bg-success/10 text-success"
                            : "border-warning/30 bg-warning/10 text-warning"
                          }`}
                      >
                        Gate editorial: {estadoGate(activeGate.status)}
                      </span>
                    ) : (
                      <span className="rounded border border-outline-variant/40 bg-surface-container px-2 py-0.5 font-mono text-xs font-semibold text-on-surface-variant">
                        Gate editorial: Por validar
                      </span>
                    )}
                  </div>

                  {/* Prose Preview or Editor */}
                  {editingDraft && activeDraft ? (
                    <div className="mb-4 rounded-xl border border-outline-variant/30 bg-surface-container p-4">
                      <DraftEditor
                        initialText={activeDraft.item.body}
                        outputType="post"
                        label="Editar Rascunho Executivo"
                        onChange={(t) => {
                          const updatedItem = buildUpdatedDraftItem(activeDraft.item, t);
                          const updatedGate = evaluateGateForItem(updatedItem);
                          setDraft({
                            item: updatedItem,
                            gate: updatedGate,
                          });
                        }}
                      />
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleFinishEditing()}
                          disabled={savingDraft}
                          className="rounded-lg bg-surface-container-high px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-bright disabled:opacity-50"
                        >
                          {savingDraft ? "A guardar..." : "Concluir Edição"}
                        </button>
                      </div>
                      {/* Bloco 2: galeria/carrossel — várias imagens por post,
                            ordem = seleção (junção post_media). */}
                      <MediaGalleryPicker
                        workspaceId={activeDraft.item.workspaceId}
                        postId={activeDraft.item.id}
                      />
                    </div>
                  ) : (
                    <div className="mb-4 space-y-2 rounded-xl border border-outline-variant/20 bg-surface-container p-4">
                      {activeItem?.topic && (
                        <h3 className="font-serif text-sm font-semibold text-primary mb-1">{activeItem.topic}</h3>
                      )}
                      <p className="font-sans text-sm leading-relaxed text-on-surface whitespace-pre-line">
                        {activeItem?.body ?? "Sem conteúdo de texto."}
                      </p>
                      {(() => {
                        if (!activeItem?.hashtags || activeItem.hashtags.length === 0) return null;
                        const bodyHashtags = new Set(
                          (activeItem.body.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.toLowerCase()),
                        );
                        const extraHashtags = activeItem.hashtags.filter(
                          (ht) => !bodyHashtags.has(`#${ht.replace(/^#/, "").toLowerCase()}`),
                        );
                        if (extraHashtags.length === 0) return null;
                        return (
                          <div className="flex flex-wrap gap-2 pt-2">
                            {extraHashtags.map((ht) => (
                              <span key={ht} className="font-mono text-xs text-primary">#{ht.replace(/^#/, "")}</span>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* Gate Check Matrix (apenas se houver gate real avaliado) */}
                  {activeGate && activeGate.checks.length > 0 && (
                    <div className="grid grid-cols-1 gap-2 font-sans text-xs text-on-surface-variant md:grid-cols-2">
                      {activeGate.checks.map((chk) => (
                        <div key={chk.key} className="flex items-center gap-2 rounded-lg border border-outline-variant/20 bg-surface-container p-2">
                          <CheckCircle2 className={`h-4 w-4 shrink-0 ${chk.passed ? "text-secondary" : "text-outline"}`} />
                          <span>
                            <strong className="text-on-surface">{rotuloGate(chk.key)}:</strong> {chk.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/20 pt-5">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${isGateApproved ? "bg-success" : "bg-warning"}`} />
                    <span className="font-mono text-xs text-on-surface-variant">
                      {isGateApproved ? "Pronto para publicação" : "Rascunho por validar pelo Gate"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeDraft && (
                      <button
                        onClick={() => {
                          if (editingDraft) {
                            void handleFinishEditing();
                          } else {
                            setEditingDraft(true);
                          }
                        }}
                        disabled={savingDraft}
                        className="rounded-lg border border-outline-variant/30 px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container disabled:opacity-50"
                      >
                        {editingDraft ? (savingDraft ? "A guardar..." : "Fechar Editor") : "Editar"}
                      </button>
                    )}
                    {activeItem && (
                      <button
                        onClick={() => void handleRequestPublish(activeItem)}
                        disabled={!isGateApproved || savingDraft}
                        title={!isGateApproved ? "O Gate editorial tem de estar aprovado antes de publicar." : undefined}
                        className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Publicar
                      </button>
                    )}
                  </div>
                </div>
              </>
            );
          })()
        )}
      </section>

      {/* ─── Active Pipeline & Editorial Queue Section ──────────────────── */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <h2 className="font-serif text-2xl font-normal text-on-surface">
              Pipeline Ativo de Publicações
            </h2>
            <span className="rounded-full bg-surface-container px-2 py-0.5 font-mono text-xs text-on-surface-variant">
              {displayItems.length} {displayItems.length === 1 ? "item" : "itens"}
            </span>
          </div>

          {/* Queue Filter Tabs */}
          <div className="flex items-center rounded-xl border border-outline-variant/30 bg-surface-container-low p-1">
            <button
              onClick={() => setActiveFilter("all")}
              className={`rounded-lg px-3 py-1 font-sans text-xs font-semibold transition-colors ${activeFilter === "all"
                  ? "border border-outline-variant/40 bg-surface-container text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
                }`}
            >
              Todos ({displayItems.length})
            </button>
            <button
              onClick={() => setActiveFilter("drafts")}
              className={`rounded-lg px-3 py-1 font-sans text-xs font-semibold transition-colors ${activeFilter === "drafts"
                  ? "border border-outline-variant/40 bg-surface-container text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
                }`}
            >
              Rascunhos ({displayItems.filter((i) => i.status === "draft").length})
            </button>
            <button
              onClick={() => setActiveFilter("validated")}
              className={`rounded-lg px-3 py-1 font-sans text-xs font-semibold transition-colors ${activeFilter === "validated"
                  ? "border border-outline-variant/40 bg-surface-container text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
                }`}
            >
              Em Validação ({displayItems.filter((i) => i.status === "ready").length})
            </button>
            <button
              onClick={() => setActiveFilter("scheduled")}
              className={`rounded-lg px-3 py-1 font-sans text-xs font-semibold transition-colors ${activeFilter === "scheduled"
                  ? "border border-outline-variant/40 bg-surface-container text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
                }`}
            >
              Agendados ({displayItems.filter((i) => i.status === "scheduled").length})
            </button>
          </div>
        </div>

        {/* Post Cards List */}
        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center rounded-xl border border-dashed border-outline-variant/40 bg-surface-container-low">
            <div className="w-12 h-12 rounded-2xl bg-surface-container-high border border-outline-variant/60 flex items-center justify-center text-outline mb-3">
              <Clock className="h-6 w-6 text-outline" />
            </div>
            <h3 className="font-serif text-lg font-medium text-on-surface">Ainda sem publicações no pipeline</h3>
            <p className="font-sans text-xs text-on-surface-variant mt-1 max-w-sm">
              Nenhuma publicação encontrada para o filtro selecionado. Cria uma nova publicação no Arquiteto para iniciar a tua presença executiva.
            </p>
            <button
              type="button"
              onClick={() => setPage("architect")}
              className="mt-4 flex min-h-[36px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Criar Primeira Publicação
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-outline-variant/30 bg-surface-container-low p-5 transition-all hover:border-primary/40 md:flex-row md:items-center"
              >
                <div className="max-w-2xl space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status === "ready" && (
                      <span className="rounded border border-secondary/30 bg-secondary/10 px-2 py-0.5 font-mono text-xs text-secondary">
                        Validado pelo Gate
                      </span>
                    )}
                    {item.status === "draft" && (
                      <span className="rounded border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-xs text-accent">
                        Rascunho Editorial
                      </span>
                    )}
                    {item.status === "scheduled" && (
                      <span className="rounded border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-xs text-primary">
                        Agendado
                      </span>
                    )}
                    {item.status === "published" && (
                      <span className="rounded border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-xs text-success">
                        Publicado
                      </span>
                    )}

                    <span className="flex items-center gap-1 font-mono text-xs text-on-surface-variant">
                      {item.status === "scheduled" ? (
                        <>
                          <Clock className="h-3 w-3" /> Agendado
                        </>
                      ) : (
                        <>
                          <History className="h-3 w-3" /> Atualizado recentemente
                        </>
                      )}
                    </span>
                  </div>

                  <h3 className="font-serif text-lg text-on-surface">
                    {item.topic}
                  </h3>
                  <p className="line-clamp-2 font-sans text-xs text-on-surface-variant">{item.body}</p>

                  {/* Se publicado, área de registo de interações */}
                  {item.status === "published" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 pt-2">
                      <label htmlFor={`dashboard-likes-${item.id}`} className="sr-only">
                        Likes de {item.topic}
                      </label>
                      <input
                        id={`dashboard-likes-${item.id}`}
                        value={engagementInputs[item.id]?.likes ?? ""}
                        onChange={(e) =>
                          setEngagementInputs((prev) => ({
                            ...prev,
                            [item.id]: { likes: e.target.value, comments: prev[item.id]?.comments ?? "" },
                          }))
                        }
                        placeholder="Likes"
                        type="number"
                        min={0}
                        className="w-20 rounded border border-outline-variant bg-surface px-2 py-1 text-xs text-on-surface"
                      />
                      <label htmlFor={`dashboard-comments-${item.id}`} className="sr-only">
                        Comentários de {item.topic}
                      </label>
                      <input
                        id={`dashboard-comments-${item.id}`}
                        value={engagementInputs[item.id]?.comments ?? ""}
                        onChange={(e) =>
                          setEngagementInputs((prev) => ({
                            ...prev,
                            [item.id]: { likes: prev[item.id]?.likes ?? "", comments: e.target.value },
                          }))
                        }
                        placeholder="Comentários"
                        type="number"
                        min={0}
                        className="w-24 rounded border border-outline-variant bg-surface px-2 py-1 text-xs text-on-surface"
                      />
                      <button
                        type="button"
                        onClick={() => void handleRecordEngagement(item.id)}
                        className="min-h-[28px] rounded border border-outline-variant bg-surface px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-container"
                      >
                        Registar
                      </button>
                      <EngagementSummary itemId={item.id} engagements={engagements} />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const evaluatedGate = evaluateGateForItem(item);
                      setDraft({ item, gate: evaluatedGate });
                      setPage("architect");
                    }}
                    className="flex min-h-[32px] items-center gap-1.5 rounded-lg border border-secondary/30 bg-secondary/10 px-3 py-1.5 font-sans text-xs font-semibold text-secondary transition-colors hover:bg-secondary/20"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Revisar com IA</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const evaluatedGate = evaluateGateForItem(item);
                      setDraft({ item, gate: evaluatedGate });
                      setEditingDraft(true);
                    }}
                    className="min-h-[32px] rounded-lg border border-outline-variant/30 px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container"
                  >
                    Editar
                  </button>
                  {(() => {
                    const itemGateApproved =
                      activeDraft?.item.id === item.id
                        ? activeDraft.gate?.status === "approved"
                        : item.lastGateResultId !== null;
                    return (
                      <button
                        type="button"
                        onClick={() => void handleRequestPublish(item)}
                        disabled={!itemGateApproved || savingDraft}
                        title={
                          !itemGateApproved
                            ? "O Gate editorial tem de estar aprovado antes de publicar."
                            : undefined
                        }
                        className="flex min-h-[32px] items-center gap-1.5 rounded-lg border border-outline-variant/40 bg-surface-container px-3.5 py-1.5 font-sans text-xs font-semibold text-primary transition-colors hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Publicar</span>
                      </button>
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ─── Modal Publish Dialog ───────────────────────────────────────── */}
      {publishingItem && (
        <PublishDialog
          item={publishingItem}
          accessToken={user?.accessToken}
          onClose={() => setPublishingItem(null)}
          onPublishedReal={(id) => {
            store.updateContentStatus(id, "published").then((updated) => {
              setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
            });
            setPublishingItem(null);
          }}
          // Fase 1: "confirmo que saiu", depois de um estado ambíguo. Mesmo efeito
          // no conteúdo, origem diferente na confirmação: aqui foi o utilizador
          // que foi ver o perfil e viu o post.
          onConfirmedManual={(id) => {
            store.updateContentStatus(id, "published").then((updated) => {
              setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
            });
            setPublishingItem(null);
          }}
          onGoToSettings={() => setPage("settings")}
        />
      )}

      {/* ─── Footer ─────────────────────────────────────────────────────── */}
      <footer className="mt-12 border-t border-outline-variant/20 bg-transparent pt-6">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-center md:justify-start">
          <p className="font-mono text-xs uppercase tracking-widest text-on-surface-variant text-left">
            SESSÃO SEGURA E ENCRIPTADA. OS TEUS DADOS SINCRONIZAM ENTRE O DESKTOP E A WEB.
          </p>
        </div>
      </footer>
    </div>
  );
}

function EngagementSummary({ itemId, engagements }: { itemId: string; engagements: PostEngagement[] }) {
  const mine = engagements.filter((e) => e.contentItemId === itemId);
  if (mine.length === 0)
    return <span className="font-mono text-xs text-on-surface-variant">sem interações registadas</span>;
  const latest = mine[0]!;
  const total = mine.reduce((acc, e) => acc + e.likes + e.comments + e.shares, 0);
  return (
    <span className="font-mono text-xs text-on-surface-variant" role="status">
      {latest.likes} likes · {latest.comments} coment. · {latest.shares} partilhas ({total} total)
    </span>
  );
}
