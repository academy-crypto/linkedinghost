import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "./lib/appState";
import { estadoGate, rotuloGate } from "./lib/copy";
import { runSync } from "./lib/syncService";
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
import type { ContentItem, ContentStatus, PersonaType, PostEngagement, Profile } from "@ghost/domain";
import { PERSONA_PRESETS, PLANS, type PlanTier } from "@ghost/domain";

type PipelineFilter = "all" | "drafts" | "validated" | "scheduled";

export default function DashboardPage() {
  const appState = useAppStore();
  const [items, setItems] = useState<ContentItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<PipelineFilter>("all");
  const [publishingItem, setPublishingItem] = useState<ContentItem | null>(null);
  const [editingDraft, setEditingDraft] = useState(false);
  const [engagements, setEngagements] = useState<PostEngagement[]>([]);
  const [engagementInputs, setEngagementInputs] = useState<Record<string, { likes: string; comments: string }>>({});
  const [profile, setProfile] = useState<Profile | null>(null);
  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [activePlan, setActivePlan] = useState<PlanTier>("free");
  const [pendingRequests, setPendingRequests] = useState<number>(0);

  const workspace = appState.workspace;
  const user = appState.user;
  const draft = appState.draft;
  const audit = appState.audit;

  useEffect(() => {
    setLoading(true);
    if (workspace) {
      appState.store
        .listContent(workspace.id)
        .then((list) => {
          setItems(list);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [workspace?.id]);

  useEffect(() => {
    if (!workspace) return;
    appState.store.listEngagements(workspace.id).then(setEngagements);
    appState.store.getCreditBalance(workspace.id).then(setCreditBalance);
    appState.store.getActivePlan(workspace.id).then(setActivePlan);
    appState.store.getProfile(workspace.id).then(setProfile);
  }, [workspace?.id]);

  // Fase 5 (opcional): badge de pedidos de subscrição pendentes, visível só
  // para platform admin (tabela platform_admins). Cliente comum não vê.
  useEffect(() => {
    if (!appState.isPlatformAdmin) {
      setPendingRequests(0);
      return;
    }
    appState.store
      .listBillingRequests()
      .then((reqs) => setPendingRequests(reqs.filter((r) => r.status === "pending").length))
      .catch(() => setPendingRequests(0));
  }, [appState.isPlatformAdmin, workspace?.id]);

  const handleRecordEngagement = async (itemId: string) => {
    if (!workspace) return;
    const input = engagementInputs[itemId];
    const likes = Number(input?.likes ?? "0");
    const comments = Number(input?.comments ?? "0");
    if (Number.isNaN(likes) || Number.isNaN(comments) || likes < 0 || comments < 0) return;
    const eng = await appState.store.recordEngagement({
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
      const summary = await runSync(appState.store, user);
      appState.setLastSync({ sent: summary.sent, failed: summary.failed, error: summary.error });
    } finally {
      setSyncing(false);
    }
  };

  // Persona label
  const personaKey: PersonaType = (workspace?.persona as PersonaType) || "P2";
  const personaLabel = PERSONA_PRESETS[personaKey]?.label ?? "Líder & Gestor";

  // Publicações reais do store (+ rascunho em memória se houver)
  const displayItems: ContentItem[] = useMemo(() => {
    if (items.length > 0) return items;
    if (draft?.item) return [draft.item];
    return [];
  }, [items, draft?.item]);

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
  const totalInteractions = useMemo(
    () => engagements.reduce((acc, curr) => acc + (curr.likes ?? 0) + (curr.comments ?? 0), 0),
    [engagements],
  );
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
              onClick={() => void handleSync()}
              disabled={syncing}
              title={
                appState.lastSync && appState.lastSync.failed > 0
                  ? `A última sincronização não terminou (${appState.lastSync.failed} por enviar). Clica para tentar de novo.`
                  : "Clica para sincronizar agora"
              }
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs transition-all ${
                appState.lastSync && appState.lastSync.failed > 0
                  ? "border-error/40 bg-error/10 text-error hover:bg-error/20"
                  : "border-secondary/30 bg-secondary/10 text-secondary hover:bg-secondary/20"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${syncing ? "animate-spin" : ""} ${
                appState.lastSync && appState.lastSync.failed > 0 ? "bg-error" : "bg-secondary"
              }`} />
              {syncing
                ? "A sincronizar..."
                : appState.lastSync && appState.lastSync.failed > 0
                  ? `${appState.lastSync.failed} por sincronizar`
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
          {appState.isPlatformAdmin && pendingRequests > 0 && (
            <button
              onClick={() => appState.setPage("admin")}
              title={`${pendingRequests} pedido(s) de subscrição pendente(s) — gerir na Consola de Administração`}
              className="flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 font-mono text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
            >
              <ClipboardList className="h-4 w-4" />
              <span>{pendingRequests} pendente{pendingRequests === 1 ? "" : "s"}</span>
            </button>
          )}

          {/* Workspace Switcher Pill */}
          <div
            onClick={() => appState.setPage("settings")}
            className="flex cursor-pointer items-center gap-2 rounded-xl border border-outline-variant/30 bg-surface-container px-3 py-2 transition-colors hover:border-outline"
            title="Definições do Workspace"
          >
            <FileText className="h-4 w-4 text-outline" />
            <span className="font-sans text-xs font-semibold text-on-surface">
              {workspace?.name ? `${PLANS[activePlan].label} • ${workspace.name}` : `${PLANS[activePlan].label} • Novo Workspace`}
            </span>
            <UnfoldVertical className="h-3.5 w-3.5 text-outline" />
          </div>

          {/* Primary CTA Button */}
          <button
            onClick={() => appState.setPage("architect")}
            className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 font-sans text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-active"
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
                className={`h-1.5 rounded-full ${
                  d.hasPost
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
                onClick={() => appState.setPage("billing")}
                className="mt-2 rounded-lg bg-secondary/10 px-2 py-1 font-mono text-xs text-secondary hover:bg-secondary/20"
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
          <div className="my-4 flex items-baseline justify-between">
            <div>
              <div className="font-serif text-5xl font-normal text-on-surface">
                {avgEngagementRate ? `${avgEngagementRate}%` : "0.0%"}
              </div>
              <p className="mt-1 font-sans text-xs text-on-surface-variant">
                {engagements.length > 0
                  ? `${totalInteractions} interações em ${engagements.length} publicação(ões)`
                  : "Sem métricas registadas ainda"}
              </p>
            </div>
            {/* Sparkline SVG Curve condicional */}
            {engagements.length > 0 ? (
              <div className="h-12 w-24">
                <svg
                  className="h-full w-full fill-none stroke-primary stroke-[2.5]"
                  preserveAspectRatio="none"
                  viewBox="0 0 100 40"
                >
                  <path d="M0 32 Q20 28, 35 18 T70 22 T100 8" />
                </svg>
              </div>
            ) : (
              <div className="flex h-12 w-24 items-center justify-center rounded-lg border border-dashed border-outline-variant/40 font-mono text-xs text-on-surface-variant">
                Sem histórico
              </div>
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
                    onClick={() => appState.setPage("settings")}
                    className="mt-2 rounded-lg bg-secondary/10 px-2 py-1 font-mono text-xs text-secondary hover:bg-secondary/20"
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
              onClick={() => appState.setPage("settings")}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-outline-variant/40 bg-surface-container px-3 py-2 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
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
          {!draft?.item && displayItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 px-4 text-center my-auto">
              <div className="w-12 h-12 rounded-2xl bg-surface-container-high border border-outline-variant/60 flex items-center justify-center text-outline mb-3">
                <FileText className="h-6 w-6 text-primary/70" />
              </div>
              <h3 className="font-serif text-lg font-medium text-on-surface">Nenhum rascunho em validação</h3>
              <p className="font-sans text-xs text-on-surface-variant mt-1 max-w-md">
                Ainda não tens rascunhos criados. Cria uma publicação no Arquiteto ou regista tópicos no Banco de Histórias para começar.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => appState.setPage("architect")}
                  className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Criar com Arquiteto
                </button>
                <button
                  onClick={() => appState.setPage("stories")}
                  className="flex items-center gap-1.5 rounded-lg border border-outline-variant/40 bg-surface-container px-3.5 py-2 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
                >
                  Banco de Histórias
                </button>
              </div>
            </div>
          ) : (
            (() => {
              const activeItem = draft?.item ?? displayItems[0];
              const activeGate = draft?.gate;
              return (
                <>
                  <div>
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h2 className="font-serif text-xl font-medium text-on-surface">Último rascunho aprovado</h2>
                        <span className="flex items-center gap-1 rounded border border-outline-variant/40 bg-surface-container px-2 py-0.5 font-mono text-xs text-on-surface-variant">
                          <Sparkles className="h-3 w-3" /> {activeItem?.source === "ai_generated" ? "Gerado por IA" : "Gerado offline"}
                        </span>
                      </div>
                      {activeGate && (
                        <span className="rounded border border-secondary/30 bg-secondary/10 px-2 py-0.5 font-mono text-xs font-bold text-secondary">
                          Gate editorial: {estadoGate(activeGate.status)}
                        </span>
                      )}
                    </div>

                    {/* Prose Preview or Editor */}
                    {editingDraft && draft ? (
                      <div className="mb-4 rounded-xl border border-outline-variant/30 bg-surface-container p-4">
                        <DraftEditor
                          initialText={draft.item.body}
                          outputType="post"
                          label="Editar Rascunho Executivo"
                          onChange={(t) => {
                            appState.setDraft({
                              ...draft,
                              item: { ...draft.item, body: t },
                            });
                          }}
                        />
                        <div className="mt-3 flex gap-2">
                          <button
                            onClick={() => setEditingDraft(false)}
                            className="rounded-lg bg-surface-container-high px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-bright"
                          >
                            Concluir Edição
                          </button>
                        </div>
                        {/* Bloco 2: galeria/carrossel — várias imagens por post,
                            ordem = seleção (junção post_media). */}
                        <MediaGalleryPicker
                          workspaceId={draft.item.workspaceId}
                          postId={draft.item.id}
                        />
                      </div>
                    ) : (
                      <div className="mb-4 space-y-2 rounded-xl border border-outline-variant/20 bg-surface-container p-4">
                        {activeItem?.topic && (
                          <h4 className="font-serif text-sm font-semibold text-primary mb-1">{activeItem.topic}</h4>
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
                      <span className="h-2 w-2 rounded-full bg-success" />
                      <span className="font-mono text-xs text-on-surface-variant">
                        Pronto para publicação
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {draft && (
                        <button
                          onClick={() => setEditingDraft(!editingDraft)}
                          className="rounded-lg border border-outline-variant/30 px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container"
                        >
                          {editingDraft ? "Fechar Editor" : "Editar"}
                        </button>
                      )}
                      {activeItem && (
                        <button
                          onClick={() => setPublishingItem(activeItem)}
                          className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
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
              className={`rounded-lg px-3 py-1 font-sans text-xs font-semibold transition-colors ${
                activeFilter === "all"
                  ? "border border-outline-variant/40 bg-surface-container text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              Todos ({displayItems.length})
            </button>
            <button
              onClick={() => setActiveFilter("drafts")}
              className={`rounded-lg px-3 py-1 font-sans text-xs font-semibold transition-colors ${
                activeFilter === "drafts"
                  ? "border border-outline-variant/40 bg-surface-container text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              Rascunhos ({displayItems.filter((i) => i.status === "draft").length})
            </button>
            <button
              onClick={() => setActiveFilter("validated")}
              className={`rounded-lg px-3 py-1 font-sans text-xs font-semibold transition-colors ${
                activeFilter === "validated"
                  ? "border border-outline-variant/40 bg-surface-container text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              Em Validação ({displayItems.filter((i) => i.status === "ready").length})
            </button>
            <button
              onClick={() => setActiveFilter("scheduled")}
              className={`rounded-lg px-3 py-1 font-sans text-xs font-semibold transition-colors ${
                activeFilter === "scheduled"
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
              onClick={() => appState.setPage("architect")}
              className="mt-4 flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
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

                  <h3 className="cursor-pointer font-serif text-lg text-on-surface transition-colors hover:text-primary">
                    {item.topic}
                  </h3>
                  <p className="line-clamp-2 font-sans text-xs text-on-surface-variant">{item.body}</p>

                  {/* Se publicado, área de registo de interações */}
                  {item.status === "published" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 pt-2">
                      <input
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
                      <input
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
                        onClick={() => void handleRecordEngagement(item.id)}
                        className="rounded border border-outline-variant bg-surface px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-container"
                      >
                        Registar
                      </button>
                      <EngagementSummary itemId={item.id} engagements={engagements} />
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    onClick={() => appState.setPage("architect")}
                    className="flex items-center gap-1.5 rounded-lg border border-secondary/30 bg-secondary/10 px-3 py-1.5 font-sans text-xs font-semibold text-secondary transition-colors hover:bg-secondary/20"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Revisar com IA</span>
                  </button>
                  <button
                    onClick={() => {
                      // Gate honesto: o rascunho é aberto para edição SEM gate
                      // avaliado — nenhum check ou aprovação é fabricado. O selo
                      // "Gate editorial" e a matriz de checks só aparecem após uma
                      // avaliação real (Architect/Stories/Concierge).
                      appState.setDraft({ item });
                      setEditingDraft(true);
                    }}
                    className="rounded-lg border border-outline-variant/30 px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container"
                  >
                    Editar
                  </button>
                  <button
                    onClick={() => setPublishingItem(item)}
                    className="flex items-center gap-1.5 rounded-lg border border-outline-variant/40 bg-surface-container px-3.5 py-1.5 font-sans text-xs font-semibold text-primary transition-colors hover:bg-surface-container-high"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Publicar</span>
                  </button>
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
            appState.store.updateContentStatus(id, "published").then((updated) => {
              setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
            });
            setPublishingItem(null);
          }}
          // Fase 1: "confirmo que saiu", depois de um estado ambíguo. Mesmo efeito
          // no conteúdo, origem diferente na confirmação: aqui foi o utilizador
          // que foi ver o perfil e viu o post.
          onConfirmedManual={(id) => {
            appState.store.updateContentStatus(id, "published").then((updated) => {
              setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
            });
            setPublishingItem(null);
          }}
        />
      )}

      {/* ─── Mandatory Shared Component: Footer ─────────────────────────── */}
      <footer className="mt-12 border-t border-outline-variant/20 bg-transparent pt-6">
        <div className="mx-auto flex w-full max-w-4xl flex-col items-center justify-between gap-4 text-center md:flex-row">
          <p className="font-mono text-xs uppercase tracking-widest text-on-surface-variant text-left">
            SESSÃO SEGURA E ENCRIPTADA. OS TEUS DADOS SINCRONIZAM ENTRE O DESKTOP E A WEB.
          </p>
          <div className="flex items-center gap-6 font-mono text-xs uppercase tracking-widest text-on-surface-variant">
            <span className="cursor-pointer transition-colors hover:text-primary">Termos de Serviço</span>
            <span className="cursor-pointer transition-colors hover:text-primary">Privacidade</span>
            <span className="flex cursor-pointer items-center gap-1.5 transition-colors hover:text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              Status do Sistema
            </span>
          </div>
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
