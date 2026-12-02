import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileWarning,
  X,
  XCircle,
} from "lucide-react";
import { formatKz, PAYMENT_METHODS, type BillingRequest } from "@ghost/domain";
import type { AppStore } from "../../lib/store";
import Icon from "../Icon";
import {
  BILLING_STATUS_META,
  describeBillingPlan,
  formatDateTimePt,
  getFocusableElements,
  isSafeHttpUrl,
  type BillingActionState,
} from "./adminTypes";

interface PaymentReviewDrawerProps {
  request: BillingRequest | null;
  workspaceName: string;
  initialIntent?: "review" | "approve" | "reject";
  store: AppStore;
  activeAction: BillingActionState;
  queueIndex?: number;
  queueTotal?: number;
  onNavigateRequest?: (direction: "prev" | "next") => void;
  onClose: () => void;
  onApprove: (request: BillingRequest) => Promise<void>;
  onReject: (request: BillingRequest, reason: string) => Promise<void>;
}

export default function PaymentReviewDrawer({
  request,
  workspaceName,
  initialIntent = "review",
  store,
  activeAction,
  queueIndex,
  queueTotal = 0,
  onNavigateRequest,
  onClose,
  onApprove,
  onReject,
}: PaymentReviewDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const rejectTextareaRef = useRef<HTMLTextAreaElement>(null);
  const approveBtnRef = useRef<HTMLButtonElement>(null);
  const riskCheckboxRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [rejectionReason, setRejectionReason] = useState("");
  const [rejectionError, setRejectionError] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [signedReceiptUrl, setSignedReceiptUrl] = useState<string | null>(null);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [imgPreviewFailed, setImgPreviewFailed] = useState(false);
  const [riskAcknowledged, setRiskAcknowledged] = useState(false);

  const open = request !== null;

  // Reset form state whenever a different request opens
  useEffect(() => {
    if (!request) return;
    setRejectionReason(request.rejectionReason ?? "");
    setRejectionError(null);
    setCopiedRef(false);
    setImgPreviewFailed(false);
    setSignedReceiptUrl(null);
    setRiskAcknowledged(false);
  }, [request?.id, initialIntent]);

  // Resolve signed URL if receiptStoragePath is provided (scoped to request.workspaceId)
  useEffect(() => {
    if (!request || !request.receiptStoragePath) return;

    let cancelled = false;
    setLoadingReceipt(true);
    void store
      .getReceiptSignedUrl(request.receiptStoragePath, request.workspaceId)
      .then((url) => {
        if (!cancelled) {
          setSignedReceiptUrl(isSafeHttpUrl(url) ? url : null);
        }
      })
      .catch(() => {
        if (!cancelled) setSignedReceiptUrl(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingReceipt(false);
      });

    return () => {
      cancelled = true;
    };
  }, [request?.id, request?.workspaceId, request?.receiptStoragePath, store]);

  // Focus capture, initial focus, and restoration on close
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      if (initialIntent === "reject" && rejectTextareaRef.current) {
        rejectTextareaRef.current.focus();
      } else if (initialIntent === "approve") {
        if (riskCheckboxRef.current) {
          riskCheckboxRef.current.focus();
        } else if (approveBtnRef.current) {
          approveBtnRef.current.focus();
        } else {
          closeBtnRef.current?.focus();
        }
      } else {
        closeBtnRef.current?.focus();
      }
    }, 0);

    return () => {
      window.clearTimeout(timer);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open, initialIntent]);

  // Escape + Tab/Shift+Tab focus trap
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;

      const focusables = getFocusableElements(panelRef.current);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !panelRef.current.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !panelRef.current.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open]);

  if (!request) return null;

  const planSummary = describeBillingPlan(request);
  const hasAmountMismatch =
    planSummary.expectedKz !== null && request.amountKz !== planSummary.expectedKz;
  const directSafeUrl = isSafeHttpUrl(request.receiptUrl) ? request.receiptUrl.trim() : null;
  const resolvedSafeUrl = signedReceiptUrl ?? directSafeUrl;
  const statusMeta = BILLING_STATUS_META[request.status];
  const isThisRowBusy = activeAction?.id === request.id;
  const requiresRiskAck = hasAmountMismatch || !resolvedSafeUrl;
  const approveDisabled = isThisRowBusy || (requiresRiskAck && !riskAcknowledged);

  const rejectionSuggestions: Array<{ label: string; text: string }> = [
    ...(hasAmountMismatch
      ? [
          {
            label: "Valor divergente",
            text: `O valor transferido (${formatKz(request.amountKz)}) não corresponde ao total previsto para ${planSummary.title} (${formatKz(planSummary.expectedKz!)}).`,
          },
        ]
      : []),
    ...(!resolvedSafeUrl
      ? [
          {
            label: "Sem comprovativo",
            text: `Comprovativo de pagamento em falta ou ilegível para a referência ${request.paymentRef}.`,
          },
        ]
      : []),
    {
      label: "Referência não localizada",
      text: `Não foi possível localizar o pagamento com a referência ${request.paymentRef} (${PAYMENT_METHODS[request.paymentMethod]}) no extrato bancário.`,
    },
    {
      label: "Comprovativo inválido",
      text: `O comprovativo anexado ao pedido ${planSummary.title} (${request.paymentRef}) está cortado ou sem dados legíveis do titular.`,
    },
  ];

  const handleCopyRef = async () => {
    try {
      await navigator.clipboard?.writeText(request.paymentRef);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // Clipboard indisponível
    }
  };

  const handleRejectClick = async () => {
    const trimmed = rejectionReason.trim();
    if (!trimmed) {
      setRejectionError("Indica o motivo da rejeição antes de confirmar.");
      rejectTextareaRef.current?.focus();
      return;
    }
    setRejectionError(null);
    await onReject(request, trimmed);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-review-drawer-title"
      className="fixed inset-0 z-[90] flex justify-end"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer panel */}
      <div
        ref={panelRef}
        className="relative w-full max-w-lg h-full bg-surface-container border-l border-outline-variant shadow-lg flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-outline-variant bg-surface-container-low flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                id="payment-review-drawer-title"
                className="font-sans text-lg font-semibold text-on-surface"
              >
                Revisão de Pagamento
              </h2>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-xs text-xs font-medium border ${statusMeta.className}`}
              >
                {statusMeta.label}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                {request.paymentRef}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyRef()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border border-outline-variant bg-surface text-xs text-on-surface-variant hover:text-on-surface transition-colors"
                aria-label={`Copiar referência ${request.paymentRef}`}
              >
                <Icon icon={copiedRef ? Check : Copy} size={12} className={copiedRef ? "text-success" : undefined} />
                <span>{copiedRef ? "Copiado" : "Copiar"}</span>
              </button>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar painel de revisão"
            className="shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
          >
            <Icon icon={X} size={18} />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Summary */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-md bg-surface-container-low p-4 text-[13px]">
            <div>
              <dt className="text-xs text-on-surface-variant">Workspace</dt>
              <dd className="mt-0.5 font-semibold text-on-surface">{workspaceName}</dd>
              <dd className="font-mono text-xs text-on-surface-variant break-all">
                {request.workspaceId}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-on-surface-variant">Plano / Ciclo</dt>
              <dd className="mt-0.5 font-semibold text-on-surface">{planSummary.title}</dd>
              {planSummary.cycleLabel && (
                <dd className="text-xs text-on-surface-variant">{planSummary.cycleLabel}</dd>
              )}
            </div>
            <div>
              <dt className="text-xs text-on-surface-variant">Valor submetido</dt>
              <dd className="mt-0.5 font-mono font-semibold text-on-surface tabular-nums">
                {formatKz(request.amountKz)}
              </dd>
              {planSummary.expectedKz !== null && (
                <dd className="font-mono text-xs text-on-surface-variant tabular-nums">
                  Referência tabela: {formatKz(planSummary.expectedKz)}
                </dd>
              )}
            </div>
            <div>
              <dt className="text-xs text-on-surface-variant">Método e Data</dt>
              <dd className="mt-0.5 text-on-surface font-medium">
                {PAYMENT_METHODS[request.paymentMethod]}
              </dd>
              <dd className="font-mono text-xs text-on-surface-variant tabular-nums">
                {formatDateTimePt(request.createdAt)}
              </dd>
            </div>
          </dl>

          {/* Amount mismatch warning */}
          {hasAmountMismatch && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-warning/40 bg-warning/10 p-3.5 text-[13px] text-warning"
            >
              <Icon icon={AlertTriangle} size={18} className="shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">Divergência no valor declarado</p>
                <p className="text-xs text-on-surface">
                  O valor submetido (<span className="font-mono">{formatKz(request.amountKz)}</span>) difere do valor esperado na tabela para {planSummary.title} ({planSummary.cycleLabel}):{" "}
                  <span className="font-mono font-semibold">{formatKz(planSummary.expectedKz!)}</span>. Confirma o comprovativo antes de decidir.
                </p>
              </div>
            </div>
          )}

          {/* Notes */}
          {request.notes && (
            <div className="space-y-1">
              <h3 className="text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                Notas do cliente
              </h3>
              <p className="rounded-md bg-surface-container-low px-3.5 py-2.5 text-[13px] text-on-surface leading-relaxed">
                {request.notes}
              </p>
            </div>
          )}

          {/* Receipt preview */}
          <div className="space-y-2">
            <h3 className="text-xs font-medium text-on-surface-variant uppercase tracking-wider">
              Comprovativo de pagamento
            </h3>
            {loadingReceipt ? (
              <div className="rounded-md bg-surface-container-low p-4 text-[13px] text-on-surface-variant">
                A carregar link seguro do comprovativo...
              </div>
            ) : resolvedSafeUrl ? (
              <div className="rounded-md border border-outline-variant bg-surface-container-low p-3.5 space-y-3">
                {signedReceiptUrl && !imgPreviewFailed && (
                  <div className="overflow-hidden rounded-sm border border-outline-variant bg-surface max-h-64 flex items-center justify-center">
                    <img
                      src={signedReceiptUrl}
                      alt={`Comprovativo do pedido ${request.paymentRef}`}
                      onError={() => setImgPreviewFailed(true)}
                      className="max-h-64 w-auto object-contain"
                    />
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="text-xs text-on-surface-variant truncate">
                    {signedReceiptUrl && !imgPreviewFailed
                      ? "Anexo disponível — confirma os dados no extrato bancário antes de aprovar."
                      : signedReceiptUrl && imgPreviewFailed
                        ? "Pré-visualização direta indisponível (abre o ficheiro)."
                        : "Link externo — abre manualmente após confirmar a origem do comprovativo."}
                  </span>
                  <a
                    href={resolvedSafeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-surface border border-outline-variant text-xs font-medium text-primary hover:underline shrink-0"
                  >
                    <Icon icon={ExternalLink} size={13} />
                    <span>Abrir comprovativo</span>
                  </a>
                </div>
              </div>
            ) : (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-md border border-error/40 bg-error/10 p-3.5 text-[13px] text-error"
              >
                <Icon icon={FileWarning} size={18} className="shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Sem comprovativo anexado</p>
                  <p className="text-xs mt-0.5">
                    Este pedido não contém um URL de comprovativo válido. Valida o extrato bancário antes de aprovar.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Existing decision */}
          {request.status !== "pending" && (
            <div className="rounded-md border border-outline-variant bg-surface-container-low p-4 space-y-1.5 text-[13px]">
              <p className="font-semibold text-on-surface">
                Decisão registada: {statusMeta.label}
              </p>
              {request.decidedAt && (
                <p className="font-mono text-xs text-on-surface-variant tabular-nums">
                  Em {formatDateTimePt(request.decidedAt)}
                  {request.decidedBy ? ` · por ${request.decidedBy.slice(0, 8)}` : ""}
                </p>
              )}
              {request.rejectionReason && (
                <p className="text-error text-xs mt-1">
                  Motivo: {request.rejectionReason}
                </p>
              )}
            </div>
          )}

          {/* Decision controls (pending only) */}
          {request.status === "pending" && (
            <div className="border-t border-outline-variant pt-4 space-y-4">
              {requiresRiskAck && (
                <label className="flex items-start gap-2.5 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-on-surface cursor-pointer">
                  <input
                    ref={riskCheckboxRef}
                    type="checkbox"
                    checked={riskAcknowledged}
                    onChange={(e) => setRiskAcknowledged(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
                  />
                  <span>
                    Confirmo que validei este movimento no extrato bancário oficial, apesar de{" "}
                    {hasAmountMismatch && !resolvedSafeUrl
                      ? "faltar comprovativo anexado e existir divergência de valor."
                      : hasAmountMismatch
                        ? "existir divergência face ao preço esperado."
                        : "não existir comprovativo anexado no pedido."}
                  </span>
                </label>
              )}

              <div className="space-y-2">
                <label
                  htmlFor="billing-rejection-reason"
                  className="block text-[13px] font-medium text-on-surface"
                >
                  Motivo da rejeição (obrigatório para rejeitar)
                </label>
                <div className="flex flex-wrap gap-1.5" aria-label="Sugestões contextuais de motivo">
                  {rejectionSuggestions.map((sug) => (
                    <button
                      key={sug.label}
                      type="button"
                      onClick={() => {
                        setRejectionReason(sug.text);
                        setRejectionError(null);
                        rejectTextareaRef.current?.focus();
                      }}
                      className="px-2.5 py-1 rounded-xs border border-outline-variant bg-surface-container-low hover:bg-surface-container-high text-xs text-on-surface-variant hover:text-on-surface transition-colors"
                    >
                      {sug.label}
                    </button>
                  ))}
                </div>
                <textarea
                  ref={rejectTextareaRef}
                  id="billing-rejection-reason"
                  rows={3}
                  value={rejectionReason}
                  onChange={(e) => {
                    setRejectionReason(e.target.value);
                    if (rejectionError && e.target.value.trim()) {
                      setRejectionError(null);
                    }
                  }}
                  placeholder="Ex.: Comprovativo ilegível, montante incompleto ou referência não localizada no extrato."
                  aria-invalid={Boolean(rejectionError)}
                  className="w-full px-3 py-2 rounded-sm bg-surface-container border border-outline-variant text-sm text-on-surface focus:border-primary transition-colors"
                />
                {rejectionError && (
                  <p role="alert" className="text-xs text-error font-medium">
                    {rejectionError}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 min-h-[38px] rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container transition-colors"
            >
              Fechar
            </button>

            {onNavigateRequest && queueTotal > 1 && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onNavigateRequest("prev")}
                  aria-label="Pedido pendente anterior"
                  className="inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-sm bg-surface border border-outline-variant text-xs font-medium text-on-surface hover:bg-surface-container"
                >
                  <Icon icon={ChevronLeft} size={14} />
                  <span>Anterior</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateRequest("next")}
                  aria-label="Pedido pendente seguinte"
                  className="inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-sm bg-surface border border-outline-variant text-xs font-medium text-on-surface hover:bg-surface-container"
                >
                  <span>Seguinte</span>
                  <Icon icon={ChevronRight} size={14} />
                </button>
                {queueIndex !== undefined && (
                  <span className="font-mono text-xs text-on-surface-variant px-1 tabular-nums">
                    {queueIndex + 1}/{queueTotal}
                  </span>
                )}
              </div>
            )}
          </div>

          {request.status === "pending" && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isThisRowBusy}
                onClick={() => void handleRejectClick()}
                className="inline-flex items-center gap-1.5 px-4 min-h-[38px] rounded-sm bg-error text-on-error hover:bg-error/90 text-[13px] font-semibold transition-colors disabled:opacity-50"
              >
                <Icon icon={XCircle} size={15} />
                <span>
                  {isThisRowBusy && activeAction?.action === "reject"
                    ? "A rejeitar..."
                    : "Confirmar rejeição"}
                </span>
              </button>

              <button
                ref={approveBtnRef}
                type="button"
                disabled={approveDisabled}
                onClick={() => void onApprove(request)}
                className="inline-flex items-center gap-1.5 px-4 min-h-[38px] rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-[13px] font-semibold transition-colors disabled:opacity-50"
              >
                <Icon icon={CheckCircle2} size={15} />
                <span>
                  {isThisRowBusy && activeAction?.action === "approve"
                    ? "A aprovar..."
                    : "Confirmar aprovação"}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
