import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Eye,
  RefreshCw,
  RotateCcw,
  XCircle,
} from "lucide-react";
import type { ContentItem } from "@ghost/domain";
import ConfirmDialog from "./components/ConfirmDialog";
import Icon from "./components/Icon";
import { useToast } from "./components/ToastProvider";
import { EmptyState } from "./components/ui";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { handleTabListKeyDown } from "./lib/dom";
import { runSync } from "./lib/syncService";
import {
  cancelPublishTarget,
  computeDeliveryInsights,
  confirmAmbiguousTargetPublished,
  listPublishTargets,
  reschedulePublishTarget,
  retryPublishTarget,
  type ChannelPlatform,
  type PublishTargetFilter,
  type PublishTargetRecord,
  type PublishTargetStatus,
} from "./lib/multichannelService";

const PLATFORM_LABELS: Record<ChannelPlatform, string> = {
  linkedin: "LinkedIn",
  x: "X",
  threads: "Threads",
  bluesky: "Bluesky",
  mastodon: "Mastodon",
};

const FILTER_TABS: Array<{ key: PublishTargetFilter; label: string }> = [
  { key: "all", label: "Todos" },
  { key: "scheduled", label: "Agendados" },
  { key: "in_progress", label: "A processar" },
  { key: "published", label: "Publicados" },
  { key: "ambiguous", label: "Ambíguos" },
  { key: "failed", label: "Falhados" },
];

function statusBadge(status: PublishTargetStatus): { label: string; classes: string } {
  switch (status) {
    case "published":
      return {
        label: "Publicado",
        classes: "border-success/30 bg-success/10 text-success",
      };
    case "scheduled":
      return {
        label: "Agendado",
        classes: "border-outline-variant bg-surface-container-low text-on-surface",
      };
    case "pending":
      return {
        label: "Pendente",
        classes: "border-outline-variant bg-surface-container-low text-on-surface-variant",
      };
    case "publishing":
      return {
        label: "A publicar",
        classes: "border-primary/30 bg-primary/10 text-primary",
      };
    case "processing_media":
      return {
        label: "A processar media",
        classes: "border-primary/30 bg-primary/10 text-primary",
      };
    case "ambiguous":
      return {
        label: "Ambíguo",
        classes: "border-warning/30 bg-warning/10 text-warning",
      };
    case "failed":
      return {
        label: "Falhado",
        classes: "border-error/30 bg-error/10 text-error",
      };
    case "canceled":
      return {
        label: "Cancelado",
        classes: "border-outline-variant bg-surface-container-low text-outline",
      };
  }
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Imediato";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-PT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toDatetimeLocalValue(iso: string | null): string {
  const base = iso ? new Date(iso) : new Date(Date.now() + 60 * 60 * 1000);
  if (Number.isNaN(base.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(
    base.getHours(),
  )}:${pad(base.getMinutes())}`;
}

function matchesFilter(status: PublishTargetStatus, filter: PublishTargetFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "scheduled":
      return status === "pending" || status === "scheduled";
    case "in_progress":
      return status === "publishing" || status === "processing_media";
    case "published":
      return status === "published";
    case "ambiguous":
      return status === "ambiguous";
    case "failed":
      return status === "failed";
  }
}

export default function QueuePage() {
  const workspace = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const lastSync = useAppStore((s) => s.lastSync);
  const store = useAppStore((s) => s.store);
  const setDraft = useAppStore((s) => s.setDraft);
  const setPage = useAppStore((s) => s.setPage);
  const toast = useToast();
  const [syncingNow, setSyncingNow] = useState(false);

  const [targets, setTargets] = useState<PublishTargetRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<PublishTargetFilter>("all");

  const [rescheduleTargetId, setRescheduleTargetId] = useState<string | null>(null);
  const [rescheduleValue, setRescheduleValue] = useState("");
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [busyTargetId, setBusyTargetId] = useState<string | null>(null);
  const [pendingCancel, setPendingCancel] = useState<PublishTargetRecord | null>(null);

  const loadTargets = useCallback(async () => {
    if (!workspace) return;
    setLoading(true);
    setError(null);
    try {
      const list = await listPublishTargets(workspace.id, "all");
      setTargets(list);
    } catch (err) {
      const msg = mensagemDeErro(err, "Não foi possível carregar a fila de entregas.");
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [workspace?.id]);

  useEffect(() => {
    void loadTargets();
  }, [loadTargets]);

  const insights = useMemo(() => computeDeliveryInsights(targets), [targets]);

  const filterCounts = useMemo<Record<PublishTargetFilter, number>>(
    () => ({
      all: insights.total,
      scheduled: insights.scheduled,
      in_progress: insights.inProgress,
      published: insights.published,
      ambiguous: insights.ambiguous,
      failed: insights.failed,
    }),
    [insights],
  );

  const visibleTargets = useMemo(
    () => targets.filter((t) => matchesFilter(t.status, activeFilter)),
    [targets, activeFilter],
  );

  if (!workspace) {
    return (
      <div className="rounded-md border border-outline-variant bg-surface-container p-8 text-center">
        <p className="text-sm text-on-surface-variant">
          Seleciona ou cria um workspace para acompanhar a fila de entregas.
        </p>
      </div>
    );
  }

  const handleRetrySyncNow = async () => {
    if (syncingNow) return;
    setSyncingNow(true);
    try {
      const summary = await runSync(store, user);
      if (summary.failed > 0) {
        toast.warning(
          summary.error
            ? mensagemDeErro(summary.error, `${summary.failed} alteração(ões) ainda por sincronizar.`)
            : `${summary.failed} alteração(ões) ainda por sincronizar.`,
        );
      } else {
        toast.success("Sincronização concluída.");
      }
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível sincronizar agora."));
    } finally {
      setSyncingNow(false);
    }
  };

  const updateTargetInList = (updated: PublishTargetRecord) => {
    setTargets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
  };

  const handleOpenReschedule = (target: PublishTargetRecord) => {
    setRescheduleTargetId(target.id);
    setRescheduleValue(toDatetimeLocalValue(target.scheduledFor));
  };

  const handleConfirmReschedule = async (target: PublishTargetRecord) => {
    if (!rescheduleValue) return;
    const parsed = new Date(rescheduleValue);
    if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      const msg = "Escolhe uma data e hora válidas no futuro para reagendar.";
      setError(msg);
      toast.error(msg);
      return;
    }
    setBusyTargetId(target.id);
    setError(null);
    try {
      const updated = await reschedulePublishTarget(workspace.id, target.id, parsed.toISOString());
      updateTargetInList(updated);
      setRescheduleTargetId(null);
      toast.success("Entrega reagendada.");
    } catch (err) {
      const msg = mensagemDeErro(err, "Não foi possível reagendar a entrega.");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyTargetId(null);
    }
  };

  const handleRetry = async (target: PublishTargetRecord) => {
    setBusyTargetId(target.id);
    setError(null);
    try {
      const updated = await retryPublishTarget(workspace.id, target.id);
      updateTargetInList(updated);
      toast.success("Entrega recolocada na fila para nova tentativa.");
    } catch (err) {
      const msg = mensagemDeErro(err, "Não foi possível reenviar a entrega.");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyTargetId(null);
    }
  };

  const handleConfirmAmbiguousPublished = async (target: PublishTargetRecord) => {
    setBusyTargetId(target.id);
    setError(null);
    try {
      const updated = await confirmAmbiguousTargetPublished(workspace.id, target.id);
      updateTargetInList(updated);
      toast.success("Publicação confirmada manualmente como concluída.");
    } catch (err) {
      const msg = mensagemDeErro(err, "Não foi possível confirmar a publicação.");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyTargetId(null);
    }
  };

  const handleOpenInComposer = async (target: PublishTargetRecord) => {
    if (busyTargetId === target.id) return;
    setBusyTargetId(target.id);
    try {
      const items = await store.listContent(workspace.id);
      const existing = items.find((item) => item.id === target.contentItemId);
      const item: ContentItem = existing ?? {
        id: target.contentItemId,
        workspaceId: target.workspaceId,
        type: "post",
        status:
          target.status === "published"
            ? "published"
            : target.status === "scheduled" || target.status === "pending"
              ? "scheduled"
              : "draft",
        topic: target.contentTopic || "Publicação",
        body: target.contentBody || "",
        hashtags: [],
        keywordsUsed: [],
        storyBankItemId: null,
        source: "user_written",
        aiRunId: null,
        lastGateResultId: null,
        scheduledFor: target.scheduledFor,
        publishedAt: target.status === "published" ? target.updatedAt : null,
        createdAt: target.createdAt,
        updatedAt: target.updatedAt,
      };
      setDraft({ item });
    } catch {
      setDraft({
        item: {
          id: target.contentItemId,
          workspaceId: target.workspaceId,
          type: "post",
          status: "draft",
          topic: target.contentTopic || "Publicação",
          body: target.contentBody || "",
          hashtags: [],
          keywordsUsed: [],
          storyBankItemId: null,
          source: "user_written",
          aiRunId: null,
          lastGateResultId: null,
          scheduledFor: target.scheduledFor,
          publishedAt: null,
          createdAt: target.createdAt,
          updatedAt: target.updatedAt,
        },
      });
    } finally {
      setBusyTargetId(null);
    }
    setPage("composer");
  };

  const handleConfirmCancel = async () => {
    if (!pendingCancel) return;
    const target = pendingCancel;
    setPendingCancel(null);
    setBusyTargetId(target.id);
    setError(null);
    try {
      const updated = await cancelPublishTarget(workspace.id, target.id);
      updateTargetInList(updated);
      toast.success("Entrega cancelada.");
    } catch (err) {
      const msg = mensagemDeErro(err, "Não foi possível cancelar a entrega.");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyTargetId(null);
    }
  };

  return (
    <div className="mx-auto max-w-page space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant pb-4">
        <div className="space-y-1">
          <h1 className="font-serif text-2xl font-medium tracking-tight text-on-surface">
            Fila &amp; Entregas
          </h1>
          <p className="text-sm text-on-surface-variant">
            Estado operacional das entregas por canal, retentativas automáticas e verificação de
            publicações ambíguas.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPage("composer")}
            className="rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
          >
            Novo post
          </button>
          <button
            type="button"
            onClick={() => void loadTargets()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-active transition-colors disabled:opacity-50"
          >
            <Icon icon={RefreshCw} size={14} className={loading ? "animate-spin" : ""} />
            <span>Atualizar</span>
          </button>
        </div>
      </header>

      {/* Tira horizontal compacta de Delivery Insights */}
      <section
        aria-label="Delivery Insights"
        data-testid="delivery-insights-strip"
        className="overflow-hidden rounded-md border border-outline-variant bg-surface-container"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-outline-variant">
          <div className="bg-surface-container px-4 py-3 flex items-baseline justify-between gap-2">
            <span className="text-xs text-on-surface-variant">Total</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-on-surface">
              {insights.total}
            </span>
          </div>
          <div className="bg-surface-container px-4 py-3 flex items-baseline justify-between gap-2">
            <span className="text-xs text-on-surface-variant">Publicados</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-success">
              {insights.published}
            </span>
          </div>
          <div className="bg-surface-container px-4 py-3 flex items-baseline justify-between gap-2">
            <span className="text-xs text-on-surface-variant">Agendados</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-on-surface">
              {insights.scheduled}
            </span>
          </div>
          <div className="bg-surface-container px-4 py-3 flex items-baseline justify-between gap-2">
            <span className="text-xs text-on-surface-variant">Falhados</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-error">
              {insights.failed}
            </span>
          </div>
          <div className="bg-surface-container px-4 py-3 flex items-baseline justify-between gap-2">
            <span className="text-xs text-on-surface-variant">Ambíguos</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-warning">
              {insights.ambiguous}
            </span>
          </div>
          <div className="bg-surface-container px-4 py-3 flex items-baseline justify-between gap-2">
            <span className="text-xs text-on-surface-variant">Taxa de sucesso</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-primary">
              {insights.successRatePercent}%
            </span>
          </div>
        </div>

        {insights.topFailureCauses.length > 0 && (
          <div className="border-t border-outline-variant bg-surface-container-low px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="font-medium text-on-surface-variant">Principais causas de falha:</span>
            {insights.topFailureCauses.map((item) => (
              <span
                key={item.cause}
                className="font-mono tabular-nums text-on-surface"
              >
                {item.cause} ({item.count})
              </span>
            ))}
          </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-sm border border-error/40 bg-error/10 px-4 py-3 text-xs text-error"
        >
          {error}
        </div>
      )}

      {lastSync && lastSync.failed > 0 && (
        <div
          role="alert"
          data-testid="queue-sync-error-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-on-surface"
        >
          <div className="flex items-start gap-2 min-w-0">
            <Icon icon={AlertTriangle} size={15} className="mt-0.5 shrink-0 text-warning" />
            <div className="space-y-0.5 min-w-0">
              <p className="font-semibold text-on-surface">
                Sincronização cloud pendente ({lastSync.failed}{" "}
                {lastSync.failed === 1 ? "alteração" : "alterações"})
              </p>
              {lastSync.error && (
                <p className="text-on-surface-variant">
                  {mensagemDeErro(lastSync.error, "Verifica a tua ligação e tenta novamente.")}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={syncingNow}
            onClick={() => void handleRetrySyncNow()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-outline-variant bg-surface px-3 py-1.5 font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50"
          >
            <Icon icon={RefreshCw} size={13} className={syncingNow ? "animate-spin" : ""} />
            <span>{syncingNow ? "A sincronizar..." : "Tentar sincronizar agora"}</span>
          </button>
        </div>
      )}

      {/* Filtros + Lista de publish_targets */}
      <section className="rounded-md border border-outline-variant bg-surface-container">
        <div
          role="tablist"
          aria-label="Filtrar entregas por estado"
          className="flex flex-wrap items-center gap-1 border-b border-outline-variant px-4 py-2.5"
        >
          {FILTER_TABS.map((tab) => {
            const selected = activeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveFilter(tab.key)}
                onKeyDown={(e) =>
                  handleTabListKeyDown(
                    e,
                    FILTER_TABS.map((t) => t.key),
                    tab.key,
                    setActiveFilter,
                  )
                }
                className={`inline-flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs font-medium transition-colors ${
                  selected
                    ? "border-primary bg-surface-container-low text-primary"
                    : "border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-xs tabular-nums text-outline">
                  {filterCounts[tab.key]}
                </span>
              </button>
            );
          })}
        </div>

        {loading && targets.length === 0 ? (
          <div className="p-6 text-xs text-on-surface-variant">A carregar fila de entregas...</div>
        ) : visibleTargets.length === 0 ? (
          <div className="p-6">
            <EmptyState
              message="Nenhuma entrega encontrada para este filtro."
              icon={<Icon icon={CalendarClock} size={16} className="text-outline" />}
            />
          </div>
        ) : (
          <div className="divide-y divide-outline-variant">
            {visibleTargets.map((target) => {
              const badge = statusBadge(target.status);
              const isBusy = busyTargetId === target.id;
              const isRescheduling = rescheduleTargetId === target.id;
              const isExpanded = expandedPostId === target.id;
              const canRetry = target.status === "failed" || target.status === "canceled";
              const canReschedule =
                target.status === "pending" ||
                target.status === "scheduled" ||
                target.status === "failed" ||
                target.status === "canceled";
              const canCancel =
                target.status === "pending" ||
                target.status === "scheduled" ||
                target.status === "failed" ||
                target.status === "ambiguous";

              return (
                <article
                  key={target.id}
                  data-testid={`queue-target-${target.id}`}
                  className="p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-sans text-sm font-semibold text-on-surface">
                          {PLATFORM_LABELS[target.platform]}
                        </span>
                        {target.handle && (
                          <span className="font-mono text-xs text-on-surface-variant">
                            {target.handle}
                          </span>
                        )}
                        <span
                          className={`rounded-xs border px-2 py-0.5 font-mono text-xs ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                        <span className="rounded-xs border border-outline-variant bg-surface-container-low px-2 py-0.5 font-mono text-xs text-outline">
                          {target.transport === "direct" ? "API Direta" : "Zernio"}
                        </span>
                      </div>

                      <p className="text-sm font-medium text-on-surface truncate">
                        {target.contentTopic || "Publicação sem título"}
                      </p>

                      {target.contentBody && (
                        <p className="text-xs text-on-surface-variant line-clamp-2 max-w-3xl">
                          {target.contentBody}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-outline">
                        <span>Agenda: {formatDateTime(target.scheduledFor)}</span>
                        <span>Tentativas: {target.attemptCount}</span>
                        {target.nextRetryAt && (
                          <span>Próxima tentativa: {formatDateTime(target.nextRetryAt)}</span>
                        )}
                      </div>

                      {target.status === "failed" && (target.errorMessage || target.errorCode) && (
                        <p className="text-xs text-error">
                          Erro:{" "}
                          {mensagemDeErro(
                            target.errorMessage ?? target.errorCode,
                            "Falha no envio para o canal.",
                          )}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canReschedule && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            isRescheduling
                              ? setRescheduleTargetId(null)
                              : handleOpenReschedule(target)
                          }
                          className="inline-flex items-center gap-1.5 rounded-sm border border-outline-variant bg-surface px-2.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50"
                        >
                          <Icon icon={CalendarClock} size={13} />
                          <span>Reagendar</span>
                        </button>
                      )}

                      {canRetry && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRetry(target)}
                          className="inline-flex items-center gap-1.5 rounded-sm border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/15 disabled:opacity-50"
                        >
                          <Icon icon={RotateCcw} size={13} />
                          <span>Tentar novamente</span>
                        </button>
                      )}

                      {canCancel && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setPendingCancel(target)}
                          className="inline-flex items-center gap-1.5 rounded-sm border border-error/30 bg-surface px-2.5 py-1.5 text-xs font-medium text-error hover:bg-error/10 disabled:opacity-50"
                        >
                          <Icon icon={XCircle} size={13} />
                          <span>Cancelar</span>
                        </button>
                      )}

                      {target.remoteUrl ? (
                        <a
                          href={target.remoteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-sm border border-outline-variant bg-surface px-2.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low"
                        >
                          <Icon icon={ExternalLink} size={13} />
                          <span>Ver post</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setExpandedPostId(isExpanded ? null : target.id)}
                          className="inline-flex items-center gap-1.5 rounded-sm border border-outline-variant bg-surface px-2.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low"
                        >
                          <Icon icon={Eye} size={13} />
                          <span>{isExpanded ? "Ocultar post" : "Ver post"}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {target.status === "ambiguous" && (
                    <div
                      role="alert"
                      data-testid={`ambiguous-alert-${target.id}`}
                      className="rounded-sm border border-warning/40 bg-warning/10 p-3 space-y-2.5"
                    >
                      <div className="flex items-start gap-2.5">
                        <Icon
                          icon={AlertTriangle}
                          size={15}
                          className="mt-0.5 shrink-0 text-warning"
                        />
                        <div className="space-y-1 text-xs">
                          <p className="font-semibold text-on-surface">
                            Verificação manual necessária antes de repetir
                          </p>
                          <p className="text-on-surface-variant leading-relaxed">
                            O pedido expirou após o envio (
                            {target.errorMessage
                              ? mensagemDeErro(target.errorMessage, "sem confirmação")
                              : "sem confirmação"}
                            ). Verifica diretamente no teu perfil {PLATFORM_LABELS[target.platform]} se
                            o post foi publicado antes de tentar novamente, para evitar publicações
                            duplicadas.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleConfirmAmbiguousPublished(target)}
                          className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-50"
                        >
                          <Icon icon={CheckCircle2} size={13} />
                          <span>Confirmo que saiu</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRetry(target)}
                          className="inline-flex items-center gap-1.5 rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50"
                        >
                          <Icon icon={RotateCcw} size={13} />
                          <span>Não saiu, tentar novamente</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {isRescheduling && (
                    <div className="rounded-sm bg-surface-container-low p-3 flex flex-wrap items-end gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor={`reschedule-input-${target.id}`}
                          className="block text-xs font-medium text-on-surface"
                        >
                          Nova data e hora
                        </label>
                        <input
                          id={`reschedule-input-${target.id}`}
                          type="datetime-local"
                          value={rescheduleValue}
                          onChange={(e) => setRescheduleValue(e.target.value)}
                          className="h-9 rounded-sm border border-outline-variant bg-surface px-3 font-mono text-xs text-on-surface focus:border-primary"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={isBusy || !rescheduleValue}
                        onClick={() => void handleConfirmReschedule(target)}
                        className="h-9 rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-50"
                      >
                        Guardar agendamento
                      </button>
                      <button
                        type="button"
                        onClick={() => setRescheduleTargetId(null)}
                        className="h-9 rounded-sm border border-outline-variant bg-surface px-3 text-xs font-medium text-on-surface-variant hover:text-on-surface"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}

                  {isExpanded && (
                    <div
                      data-testid={`post-detail-${target.id}`}
                      className="rounded-sm bg-surface-container-low p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-on-surface">
                          Conteúdo enviado para {PLATFORM_LABELS[target.platform]}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleOpenInComposer(target)}
                          className="inline-flex min-h-[32px] items-center rounded px-1.5 font-medium text-primary hover:underline disabled:opacity-50"
                        >
                          Abrir no Compositor Multi-Canal
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed text-on-surface-variant">
                        {target.contentBody || "Sem texto registado para esta variante."}
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={pendingCancel !== null}
        title="Cancelar entrega agendada?"
        description={
          pendingCancel
            ? `A entrega para ${PLATFORM_LABELS[pendingCancel.platform]} será cancelada e não será publicada automaticamente.`
            : undefined
        }
        confirmLabel="Sim, cancelar entrega"
        cancelLabel="Voltar"
        variant="danger"
        onConfirm={() => void handleConfirmCancel()}
        onCancel={() => setPendingCancel(null)}
      />
    </div>
  );
}
