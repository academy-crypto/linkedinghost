import { useState } from "react";
import { Archive, CheckCircle2, Clock, Mail, RotateCcw } from "lucide-react";
import type { AppStore, SupportRequestItem } from "../../lib/store";
import { mensagemDeErro } from "../../lib/copy";
import { useToast } from "../ToastProvider";
import Icon from "../Icon";
import { SUPPORT_STATUS_META, formatDateTimePt } from "./adminTypes";

interface AdminSupportTabProps {
  requests: SupportRequestItem[];
  store: AppStore;
  onRequestsChange: (next: SupportRequestItem[]) => void;
}

/**
 * Calcula horas úteis decorridas (segunda a sexta) entre duas datas.
 */
function calculateBusinessHoursElapsed(startIso: string, endIso: string): number {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return 0;
  }

  let hours = 0;
  const cursor = new Date(start.getTime());
  // Avança em passos de 1 hora (suficiente e preciso para SLA de 24h úteis)
  const stepMs = 60 * 60 * 1000;
  while (cursor.getTime() < end.getTime()) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      const remaining = Math.min(stepMs, end.getTime() - cursor.getTime());
      hours += remaining / stepMs;
    }
    cursor.setTime(cursor.getTime() + stepMs);
  }
  return hours;
}

export default function AdminSupportTab({
  requests,
  store,
  onRequestsChange,
}: AdminSupportTabProps) {
  const toast = useToast();
  const [typeFilter, setTypeFilter] = useState<"all" | SupportRequestItem["type"]>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | SupportRequestItem["status"]>("all");
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const visibleRequests = requests.filter((r) => {
    if (typeFilter !== "all" && r.type !== typeFilter) return false;
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    return true;
  });

  const handleUpdateStatus = async (
    req: SupportRequestItem,
    nextStatus: SupportRequestItem["status"],
  ) => {
    setUpdatingId(req.id);
    try {
      const notes = notesDraft[req.id] ?? req.adminNotes ?? undefined;
      const updated = await store.updateSupportRequestStatus(req.id, nextStatus, notes);
      if (updated) {
        onRequestsChange(requests.map((item) => (item.id === req.id ? updated : item)));
      } else {
        onRequestsChange(
          requests.map((item) =>
            item.id === req.id
              ? { ...item, status: nextStatus, adminNotes: notes ?? item.adminNotes }
              : item,
          ),
        );
      }
      toast.success("Pedido de suporte atualizado.");
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível atualizar o pedido de suporte."));
    } finally {
      setUpdatingId(null);
    }
  };

  const nowIso = new Date().toISOString();

  return (
    <div className="space-y-5">
      <h2 className="sr-only">Suporte e Pedidos de Demonstração</h2>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-surface-container-low rounded-md border border-outline-variant text-[13px]">
            {(["all", "demo", "suporte"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                aria-pressed={typeFilter === t}
                className={`px-3 py-1.5 rounded-xs font-medium transition-colors ${
                  typeFilter === t
                    ? "bg-primary text-primary-foreground"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                {t === "all" ? "Todos os tipos" : t === "demo" ? "Demos" : "Suporte"}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-surface-container-low rounded-md border border-outline-variant text-[13px]">
            {(["all", "pending", "sent", "archived"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                aria-pressed={statusFilter === s}
                className={`px-3 py-1.5 rounded-xs font-medium transition-colors ${
                  statusFilter === s
                    ? "bg-primary text-primary-foreground"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                {s === "all"
                  ? "Todos os estados"
                  : s === "pending"
                    ? "Pendentes"
                    : s === "sent"
                      ? "Respondidos"
                      : "Arquivados"}
              </button>
            ))}
          </div>
        </div>

        <span
          aria-live="polite"
          className="font-mono text-[13px] text-on-surface-variant tabular-nums"
        >
          A apresentar {visibleRequests.length} de {requests.length} pedidos
        </span>
      </div>

      {visibleRequests.length === 0 ? (
        <div className="bg-surface-container border border-outline-variant rounded-md py-14 px-6 text-center space-y-3">
          <p className="text-sm text-on-surface-variant">
            Nenhum pedido de suporte ou demonstração encontrado para os filtros atuais.
          </p>
          {(typeFilter !== "all" || statusFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter("all");
                setStatusFilter("all");
              }}
              className="px-4 h-9 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {visibleRequests.map((req) => {
            const statusMeta = SUPPORT_STATUS_META[req.status];
            const endTimestamp =
              req.status === "pending" ? nowIso : req.resolvedAt ?? nowIso;
            const businessHours = calculateBusinessHoursElapsed(req.createdAt, endTimestamp);
            const slaBreached = businessHours > 24;
            const noteVal = notesDraft[req.id] ?? req.adminNotes ?? "";
            const isBusy = updatingId === req.id;

            const mailtoSubject = encodeURIComponent(
              req.type === "demo"
                ? "Ghost Profile — Agendamento de Demonstração"
                : "Ghost Profile — Resposta ao pedido de suporte",
            );

            return (
              <article
                key={req.id}
                className="bg-surface-container border border-outline-variant rounded-md p-5 space-y-4 text-[13px]"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-sans text-base font-semibold text-on-surface">
                        {req.name || req.email}
                      </h3>
                      <span className="px-2 py-0.5 rounded-xs text-xs font-medium bg-surface-container-low border border-outline-variant text-on-surface-variant uppercase">
                        {req.type === "demo" ? "Demo" : "Suporte"}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-xs text-xs font-medium border ${statusMeta.className}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-on-surface-variant">
                      {req.email} · {formatDateTimePt(req.createdAt)}
                    </p>
                  </div>

                  {/* 24h Business-day SLA indicator */}
                  <div
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs border text-xs font-medium shrink-0 ${
                      slaBreached && req.status === "pending"
                        ? "bg-error/10 border-error/30 text-error"
                        : req.status === "pending"
                          ? "bg-success/10 border-success/30 text-success"
                          : "bg-surface-container-low border-outline-variant text-on-surface-variant"
                    }`}
                  >
                    <Icon icon={Clock} size={13} />
                    <span>
                      {req.status === "pending"
                        ? slaBreached
                          ? `SLA excedido (${Math.floor(businessHours)}h úteis / 24h)`
                          : `Dentro do SLA (${Math.floor(businessHours)}h / 24h úteis)`
                        : slaBreached
                          ? `Resolvido após ${Math.floor(businessHours)}h úteis`
                          : "Resolvido dentro do SLA (24h úteis)"}
                    </span>
                  </div>
                </div>

                <p className="rounded-sm bg-surface-container-low p-3.5 text-on-surface leading-relaxed whitespace-pre-wrap">
                  {req.message}
                </p>

                <div className="space-y-2">
                  <label
                    htmlFor={`support-notes-${req.id}`}
                    className="block text-xs font-medium text-on-surface-variant"
                  >
                    Notas internas de triagem
                  </label>
                  <textarea
                    id={`support-notes-${req.id}`}
                    rows={2}
                    value={noteVal}
                    onChange={(e) =>
                      setNotesDraft((prev) => ({ ...prev, [req.id]: e.target.value }))
                    }
                    placeholder="Regista contexto da resposta ou próximos passos..."
                    className="w-full px-3 py-2 rounded-sm bg-surface-container border border-outline-variant text-[13px] text-on-surface focus:border-primary transition-colors"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-outline-variant">
                  <a
                    href={`mailto:${encodeURIComponent(req.email)}?subject=${mailtoSubject}`}
                    className="inline-flex items-center gap-1.5 px-3 h-8 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-primary hover:underline"
                  >
                    <Icon icon={Mail} size={14} />
                    <span>Responder por e-mail</span>
                  </a>

                  <div className="flex flex-wrap items-center gap-2">
                    {req.status !== "sent" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUpdateStatus(req, "sent")}
                        className="inline-flex items-center gap-1.5 px-3 h-8 rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-[13px] font-medium transition-colors disabled:opacity-50"
                      >
                        <Icon icon={CheckCircle2} size={14} />
                        <span>Marcar respondido</span>
                      </button>
                    )}

                    {req.status !== "archived" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUpdateStatus(req, "archived")}
                        className="inline-flex items-center gap-1.5 px-3 h-8 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-50"
                      >
                        <Icon icon={Archive} size={14} />
                        <span>Arquivar</span>
                      </button>
                    )}

                    {req.status !== "pending" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUpdateStatus(req, "pending")}
                        className="inline-flex items-center gap-1.5 px-3 h-8 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface-variant hover:text-on-surface transition-colors disabled:opacity-50"
                      >
                        <Icon icon={RotateCcw} size={14} />
                        <span>Reabrir</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
