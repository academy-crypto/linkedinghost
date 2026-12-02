import { useState } from "react";
import { Building, Check, Copy, Eye, Search, ShieldAlert } from "lucide-react";
import {
  formatKz,
  PAYMENT_METHODS,
  type BillingRequest,
  type PaymentStatus,
} from "@ghost/domain";
import type { AppStore } from "../../lib/store";
import Icon from "../Icon";
import PaymentReviewDrawer from "./PaymentReviewDrawer";
import {
  BILLING_STATUS_META,
  describeBillingPlan,
  formatDateTimePt,
  isSafeHttpUrl,
  type BillingActionState,
} from "./adminTypes";

interface AdminBillingTabProps {
  requests: BillingRequest[];
  workspaceNames: Record<string, string>;
  statusFilter: "all" | PaymentStatus;
  onStatusFilterChange: (next: "all" | PaymentStatus) => void;
  workspaceFilter: string;
  onWorkspaceFilterChange: (workspaceId: string) => void;
  onSelectWorkspaceDrillDown: (workspaceId: string) => void;
  store: AppStore;
  activeAction: BillingActionState;
  onApprove: (request: BillingRequest) => Promise<void>;
  onReject: (request: BillingRequest, reason: string) => Promise<void>;
}

export default function AdminBillingTab({
  requests,
  workspaceNames,
  statusFilter,
  onStatusFilterChange,
  workspaceFilter,
  onWorkspaceFilterChange,
  onSelectWorkspaceDrillDown,
  store,
  activeAction,
  onApprove,
  onReject,
}: AdminBillingTabProps) {
  const [search, setSearch] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [drawerState, setDrawerState] = useState<{
    requestId: string;
    intent: "review" | "approve" | "reject";
  } | null>(null);

  const uniqueWorkspaceIds = Array.from(new Set(requests.map((r) => r.workspaceId)));

  const normalizedQuery = search.trim().toLowerCase();
  const visibleRequests = requests.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (workspaceFilter && r.workspaceId !== workspaceFilter) return false;
    if (!normalizedQuery) return true;
    const wsName = (workspaceNames[r.workspaceId] ?? "").toLowerCase();
    return (
      r.paymentRef.toLowerCase().includes(normalizedQuery) ||
      wsName.includes(normalizedQuery) ||
      r.workspaceId.toLowerCase().includes(normalizedQuery) ||
      (r.notes ?? "").toLowerCase().includes(normalizedQuery)
    );
  });

  const activeDrawerRequest = drawerState
    ? requests.find((r) => r.id === drawerState.requestId) ?? null
    : null;

  const pendingQueue = visibleRequests.filter((r) => r.status === "pending");
  const drawerQueueIndex =
    activeDrawerRequest && activeDrawerRequest.status === "pending"
      ? pendingQueue.findIndex((r) => r.id === activeDrawerRequest.id)
      : -1;

  const handleNavigateQueue = (direction: "prev" | "next") => {
    if (pendingQueue.length <= 1 || drawerQueueIndex < 0) return;
    const targetIdx =
      direction === "prev"
        ? (drawerQueueIndex - 1 + pendingQueue.length) % pendingQueue.length
        : (drawerQueueIndex + 1) % pendingQueue.length;
    const nextReq = pendingQueue[targetIdx];
    if (nextReq) {
      setDrawerState({ requestId: nextReq.id, intent: "review" });
    }
  };

  const handleCopyRef = async (req: BillingRequest) => {
    try {
      await navigator.clipboard?.writeText(req.paymentRef);
      setCopiedId(req.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === req.id ? null : prev));
      }, 1800);
    } catch {
      // Clipboard indisponível
    }
  };

  const clearFilters = () => {
    setSearch("");
    onStatusFilterChange("all");
    onWorkspaceFilterChange("");
  };

  return (
    <div className="space-y-5">
      <h2 className="sr-only">Subscrições e Pagamentos</h2>

      {/* Filter & search controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative w-full sm:w-64">
            <label htmlFor="admin-billing-search" className="sr-only">
              Pesquisar por referência, workspace ou notas
            </label>
            <Icon
              icon={Search}
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none"
            />
            <input
              id="admin-billing-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ref., workspace ou notas..."
              className="w-full pl-9 pr-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary transition-colors"
            />
          </div>

          <div
            role="group"
            aria-label="Filtrar pedidos por estado"
            className="flex items-center gap-1 p-1 bg-surface-container-low rounded-md border border-outline-variant text-[13px]"
          >
            {(["all", "pending", "approved", "rejected", "canceled"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onStatusFilterChange(s)}
                aria-pressed={statusFilter === s}
                className={`px-3 py-1.5 rounded-xs font-medium transition-colors ${
                  statusFilter === s
                    ? "bg-primary text-primary-foreground"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                {s === "all"
                  ? "Todos"
                  : s === "pending"
                    ? "Pendentes"
                    : s === "approved"
                      ? "Aprovados"
                      : s === "rejected"
                        ? "Rejeitados"
                        : "Cancelados"}
              </button>
            ))}
          </div>

          <div className="w-full sm:w-52">
            <label htmlFor="admin-billing-workspace-filter" className="sr-only">
              Filtrar por workspace
            </label>
            <select
              id="admin-billing-workspace-filter"
              value={workspaceFilter}
              onChange={(e) => onWorkspaceFilterChange(e.target.value)}
              className="w-full px-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary transition-colors"
            >
              <option value="">Todos os workspaces</option>
              {uniqueWorkspaceIds.map((wsId) => (
                <option key={wsId} value={wsId}>
                  {workspaceNames[wsId] ?? `Workspace ${wsId.slice(0, 8)}`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <span
          aria-live="polite"
          className="font-mono text-[13px] text-on-surface-variant tabular-nums shrink-0"
        >
          A apresentar {visibleRequests.length} de {requests.length} pedidos
        </span>
      </div>

      {/* Results container */}
      {visibleRequests.length === 0 ? (
        <div className="bg-surface-container border border-outline-variant rounded-md py-14 px-6 text-center space-y-3">
          <p className="text-sm text-on-surface-variant">
            Nenhum pedido de subscrição encontrado para os filtros aplicados.
          </p>
          {(search || statusFilter !== "all" || workspaceFilter) && (
            <button
              type="button"
              onClick={clearFilters}
              className="px-4 h-9 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container-low transition-colors"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-surface-container border border-outline-variant rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <caption className="sr-only">
                  Pedidos de faturação e recargas submetidos pelos workspaces
                </caption>
                <thead>
                  <tr className="bg-surface-container-low border-b border-outline-variant text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                    <th scope="col" className="py-3.5 px-4">
                      Data &amp; Ref
                    </th>
                    <th scope="col" className="py-3.5 px-4">
                      Workspace
                    </th>
                    <th scope="col" className="py-3.5 px-4">
                      Plano &amp; Método
                    </th>
                    <th scope="col" className="py-3.5 px-4">
                      Valor
                    </th>
                    <th scope="col" className="py-3.5 px-4">
                      Estado
                    </th>
                    <th scope="col" className="py-3.5 px-4 text-right">
                      Ações &amp; Comprovativo
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {visibleRequests.map((r) => {
                    const planInfo = describeBillingPlan(r);
                    const statusMeta = BILLING_STATUS_META[r.status];
                    const wsName = workspaceNames[r.workspaceId] ?? "Workspace cliente";
                    const safeReceiptUrl = isSafeHttpUrl(r.receiptUrl) ? r.receiptUrl : null;
                    const hasReceipt = Boolean(safeReceiptUrl || r.receiptStoragePath);
                    const isRowBusy = activeAction?.id === r.id;

                    return (
                      <tr key={r.id} className="hover:bg-surface-container-low/50 transition-colors">
                        <td className="py-3.5 px-4 font-mono tabular-nums align-top">
                          <span className="text-on-surface block text-[13px]">
                            {formatDateTimePt(r.createdAt)}
                          </span>
                          <div className="mt-1 flex items-center gap-1.5">
                            <span className="text-xs text-on-surface-variant">{r.paymentRef}</span>
                            <button
                              type="button"
                              onClick={() => void handleCopyRef(r)}
                              aria-label={`Copiar referência ${r.paymentRef}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border border-outline-variant bg-surface text-xs text-on-surface-variant hover:text-on-surface transition-colors"
                            >
                              <Icon
                                icon={copiedId === r.id ? Check : Copy}
                                size={11}
                                className={copiedId === r.id ? "text-success" : undefined}
                              />
                              <span className="font-sans">
                                {copiedId === r.id ? "Copiado" : "Copiar"}
                              </span>
                            </button>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <button
                            type="button"
                            onClick={() => onSelectWorkspaceDrillDown(r.workspaceId)}
                            className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline text-left"
                          >
                            <Icon icon={Building} size={14} className="shrink-0" />
                            <span className="truncate max-w-[170px]">{wsName}</span>
                          </button>
                          <span
                            className="block text-xs text-on-surface-variant font-mono mt-0.5"
                            title={r.workspaceId}
                          >
                            id {r.workspaceId.slice(0, 8)}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-on-surface font-medium">{planInfo.title}</span>
                            {planInfo.cycleLabel === "Anual" && (
                              <span className="rounded-xs bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success">
                                Anual
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-on-surface-variant block mt-0.5">
                            {PAYMENT_METHODS[r.paymentMethod]}
                          </span>
                          {r.notes && (
                            <p className="text-xs text-on-surface-variant mt-1 max-w-xs line-clamp-2">
                              {r.notes}
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-4 font-mono font-semibold text-on-surface whitespace-nowrap tabular-nums align-top">
                          {formatKz(r.amountKz)}
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-xs text-xs font-medium border ${statusMeta.className}`}
                          >
                            {statusMeta.label}
                          </span>
                          {r.decidedAt && (
                            <span className="block font-mono text-xs text-on-surface-variant mt-1 tabular-nums">
                              {formatDateTimePt(r.decidedAt)}
                            </span>
                          )}
                          {r.status === "rejected" && r.rejectionReason && (
                            <p
                              className="mt-1 text-xs text-error max-w-[220px] line-clamp-2"
                              title={r.rejectionReason}
                            >
                              Motivo: {r.rejectionReason}
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right align-top">
                          <div className="flex items-center justify-end gap-2 flex-wrap">
                            {safeReceiptUrl ? (
                              <a
                                href={safeReceiptUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-primary hover:underline"
                                aria-label={`Ver comprovativo ${r.paymentRef}`}
                              >
                                <Icon icon={Eye} size={13} />
                                <span>Ver</span>
                              </a>
                            ) : r.receiptStoragePath ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setDrawerState({ requestId: r.id, intent: "review" })
                                }
                                aria-label={`Ver anexo ${r.paymentRef}`}
                                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-primary hover:underline"
                              >
                                <Icon icon={Eye} size={13} />
                                <span>Ver anexo</span>
                              </button>
                            ) : !hasReceipt ? (
                              <span
                                className="inline-flex items-center gap-1 text-xs text-error"
                                title="Sem comprovativo anexado"
                              >
                                <Icon icon={ShieldAlert} size={13} />
                                <span>Sem anexo</span>
                              </span>
                            ) : null}

                            <button
                              type="button"
                              onClick={() =>
                                setDrawerState({ requestId: r.id, intent: "review" })
                              }
                              aria-label={`Rever pedido ${r.paymentRef}`}
                              className="px-2.5 h-8 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container-low transition-colors"
                            >
                              Rever
                            </button>

                            {r.status === "pending" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDrawerState({ requestId: r.id, intent: "approve" })
                                  }
                                  disabled={isRowBusy}
                                  aria-label={`Aprovar pedido ${r.paymentRef}`}
                                  className="px-3 h-8 rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-[13px] font-medium transition-colors disabled:opacity-50"
                                >
                                  {isRowBusy && activeAction?.action === "approve"
                                    ? "A aprovar..."
                                    : "Aprovar"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDrawerState({ requestId: r.id, intent: "reject" })
                                  }
                                  disabled={isRowBusy}
                                  aria-label={`Rejeitar pedido ${r.paymentRef}`}
                                  className="px-3 h-8 rounded-sm bg-surface hover:bg-error/10 text-error border border-error/30 text-[13px] font-medium transition-colors disabled:opacity-50"
                                >
                                  {isRowBusy && activeAction?.action === "reject"
                                    ? "A rejeitar..."
                                    : "Rejeitar"}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Stacked Cards (< md, 0px horizontal clipping at 390px) */}
          <div className="md:hidden space-y-3">
            {visibleRequests.map((r) => {
              const planInfo = describeBillingPlan(r);
              const statusMeta = BILLING_STATUS_META[r.status];
              const wsName = workspaceNames[r.workspaceId] ?? "Workspace cliente";
              const safeReceiptUrl = isSafeHttpUrl(r.receiptUrl) ? r.receiptUrl : null;
              const hasReceipt = Boolean(safeReceiptUrl || r.receiptStoragePath);
              const isRowBusy = activeAction?.id === r.id;

              return (
                <article
                  key={r.id}
                  className="bg-surface-container border border-outline-variant rounded-md p-4 space-y-3 text-[13px]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectWorkspaceDrillDown(r.workspaceId)}
                        className="font-semibold text-primary hover:underline text-left truncate block max-w-full"
                      >
                        {wsName}
                      </button>
                      <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs text-on-surface-variant">
                          {r.paymentRef}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyRef(r)}
                          aria-label={`Copiar referência ${r.paymentRef}`}
                          className="inline-flex items-center gap-1 px-2.5 min-h-[44px] rounded-xs border border-outline-variant bg-surface text-xs text-on-surface-variant"
                        >
                          <Icon icon={copiedId === r.id ? Check : Copy} size={11} />
                          <span>{copiedId === r.id ? "Copiado" : "Copiar"}</span>
                        </button>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-xs text-xs font-medium border ${statusMeta.className}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 border-t border-outline-variant pt-2.5">
                    <div>
                      <p className="font-medium text-on-surface">{planInfo.title}</p>
                      <p className="text-xs text-on-surface-variant">
                        {PAYMENT_METHODS[r.paymentMethod]} ·{" "}
                        <span className="font-mono tabular-nums">{formatDateTimePt(r.createdAt)}</span>
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-on-surface tabular-nums shrink-0">
                      {formatKz(r.amountKz)}
                    </span>
                  </div>

                  {r.notes && (
                    <p className="text-xs text-on-surface-variant bg-surface-container-low rounded-sm px-2.5 py-1.5">
                      {r.notes}
                    </p>
                  )}

                  {r.status === "rejected" && r.rejectionReason && (
                    <p className="text-xs text-error bg-error/10 border border-error/25 rounded-sm px-2.5 py-1.5">
                      Motivo da rejeição: {r.rejectionReason}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-outline-variant">
                    {safeReceiptUrl ? (
                      <a
                        href={safeReceiptUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Ver comprovativo ${r.paymentRef}`}
                        className="inline-flex items-center gap-1 px-3 min-h-[44px] rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-primary"
                      >
                        <Icon icon={Eye} size={14} />
                        <span>Ver</span>
                      </a>
                    ) : r.receiptStoragePath ? (
                      <button
                        type="button"
                        onClick={() =>
                          setDrawerState({ requestId: r.id, intent: "review" })
                        }
                        aria-label={`Ver anexo ${r.paymentRef}`}
                        className="inline-flex items-center gap-1 px-3 min-h-[44px] rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-primary"
                      >
                        <Icon icon={Eye} size={14} />
                        <span>Ver anexo</span>
                      </button>
                    ) : !hasReceipt ? (
                      <span className="inline-flex items-center gap-1 text-xs text-error mr-auto">
                        <Icon icon={ShieldAlert} size={13} />
                        <span>Sem anexo</span>
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        setDrawerState({ requestId: r.id, intent: "review" })
                      }
                      aria-label={`Rever pedido ${r.paymentRef}`}
                      className="px-3 min-h-[44px] rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface"
                    >
                      Rever
                    </button>
                    {r.status === "pending" && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setDrawerState({ requestId: r.id, intent: "approve" })
                          }
                          disabled={isRowBusy}
                          aria-label={`Aprovar pedido ${r.paymentRef}`}
                          className="px-3 min-h-[44px] rounded-sm bg-primary text-primary-foreground text-[13px] font-medium disabled:opacity-50"
                        >
                          {isRowBusy && activeAction?.action === "approve"
                            ? "A aprovar..."
                            : "Aprovar"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDrawerState({ requestId: r.id, intent: "reject" })
                          }
                          disabled={isRowBusy}
                          aria-label={`Rejeitar pedido ${r.paymentRef}`}
                          className="px-3 min-h-[44px] rounded-sm bg-surface text-error border border-error/30 text-[13px] font-medium disabled:opacity-50"
                        >
                          {isRowBusy && activeAction?.action === "reject"
                            ? "A rejeitar..."
                            : "Rejeitar"}
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* Slide-over Review Drawer */}
      <PaymentReviewDrawer
        request={activeDrawerRequest}
        workspaceName={
          activeDrawerRequest
            ? workspaceNames[activeDrawerRequest.workspaceId] ?? "Workspace cliente"
            : ""
        }
        initialIntent={drawerState?.intent}
        store={store}
        activeAction={activeAction}
        queueIndex={drawerQueueIndex >= 0 ? drawerQueueIndex : undefined}
        queueTotal={pendingQueue.length}
        onNavigateRequest={pendingQueue.length > 1 ? handleNavigateQueue : undefined}
        onClose={() => setDrawerState(null)}
        onApprove={async (req) => {
          await onApprove(req);
          setDrawerState(null);
        }}
        onReject={async (req, reason) => {
          await onReject(req, reason);
          setDrawerState(null);
        }}
      />
    </div>
  );
}
