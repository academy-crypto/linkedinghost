import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { handleTabListKeyDown, safeScrollIntoView } from "./lib/dom";
import {
  Building,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Lock,
  Printer,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  UploadCloud,
  X,
  Zap,
} from "lucide-react";
import {
  BOOSTER_LIST,
  CAREER_LEVEL_LABELS,
  PAYMENT_METHODS,
  PLANS,
  computeExpectedBillingAmountKz,
  computePlanTotalKz,
  formatKz,
  generatePaymentRef,
  getBoosterConfig,
  getPlanPrice,
  type BillingRequest,
  type BillingRequestType,
  type BoosterId,
  type PaymentMethod,
  type PlanTier,
} from "@ghost/domain";
import { useAppStore } from "./lib/appState";
import { refreshWorkspaceQuota } from "./lib/authService";
import { mensagemDeErro } from "./lib/copy";
import { sanitizeHttpUrl } from "./lib/urlSafety";
import type { PublicBillingConfig, WorkspaceBillingSummary } from "./lib/store";
import {
  BILLING_STATUS_META,
  describeBillingPlan,
  formatDateTimePt,
} from "./components/admin/adminTypes";
import { useToast } from "./components/ToastProvider";
import ConfirmDialog from "./components/ConfirmDialog";
import EditorialEquityCard from "./components/EditorialEquityCard";
import Icon from "./components/Icon";
import { EmptyState } from "./components/ui";

type BillingTabId = "plans" | "boosters" | "history";

interface PaymentChannelSpec {
  title: string;
  badge: string;
  summary: string;
  copyLabel: string;
  copyValue: string | null;
}

const CORE_PAID_TIERS: PlanTier[] = ["bronze", "silver", "gold"];

const PAYMENT_CHANNELS: Record<PaymentMethod, PaymentChannelSpec> = {
  transferencia: {
    title: "Transferência Bancária (IBAN)",
    badge: "BIC Angola",
    summary: "Banco: BIC · Beneficiário: Ghost Profile — Faturação",
    copyLabel: "Copiar IBAN",
    copyValue: "AO06.0000.9926.8878.1416.8",
  },
  multicaixa_express: {
    title: "Multicaixa Express",
    badge: "Instantâneo",
    summary: "Envia o montante para o terminal associado na aplicação Multicaixa Express.",
    copyLabel: "Copiar número MCX",
    copyValue: "951 387 893",
  },
  unitel_money: {
    title: "UNITEL Money",
    badge: "Carteira Móvel",
    summary: "Transfere o valor para a carteira móvel oficial Ghost Profile.",
    copyLabel: "Copiar número UNITEL",
    copyValue: "942 479 552",
  },
  referencia: {
    title: "Pagamento por Referência",
    badge: "Rede Multicaixa",
    summary: "Entidade: 00142 · Usa a referência GP gerada abaixo no teu pagamento.",
    copyLabel: "Copiar Entidade",
    copyValue: "00142",
  },
};

function validateHttpsReceiptUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const sanitized = sanitizeHttpUrl(trimmed);
  if (!sanitized || !/^https:\/\//i.test(sanitized)) return null;
  return sanitized;
}

function csvCell(value: string | number | null | undefined): string {
  const raw = String(value ?? "").replace(/"/g, '""');
  return `"${raw}"`;
}

interface BillingDraft {
  activeTab?: BillingTabId;
  cycle?: "monthly" | "annual";
  selectedPlan?: PlanTier | null;
  selectedBoosterId?: BoosterId | null;
  paymentMethod?: PaymentMethod;
  draftRequestId?: string;
  paymentRef?: string;
  receiptUrl?: string;
  notes?: string;
}

function getBillingDraftKey(userId?: string | null, workspaceId?: string | null): string | null {
  if (!workspaceId) return null;
  return `ghost.billingDraft.${userId ?? "anon"}:${workspaceId}`;
}

function readBillingDraft(key: string | null): BillingDraft | null {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BillingDraft;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeBillingDraft(key: string | null, draft: BillingDraft): void {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // ignora erro de armazenamento
  }
}

function clearBillingDraft(key: string | null): void {
  if (!key) return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignora erro de armazenamento
  }
}

export default function BillingPage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const setPage = useAppStore((s) => s.setPage);
  const setSupportTargetContext = useAppStore((s) => s.setSupportTargetContext);
  const toast = useToast();

  const canManageBilling =
    currentUserRole === "owner" || (Boolean(user?.demo) && currentUserRole === null);

  const [activeTab, setActiveTab] = useState<BillingTabId>("plans");
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [selectedPlan, setSelectedPlan] = useState<PlanTier | null>(null);
  const [selectedBoosterId, setSelectedBoosterId] = useState<BoosterId | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("transferencia");
  const [draftRequestId, setDraftRequestId] = useState<string>(() => crypto.randomUUID());
  const [paymentRef, setPaymentRef] = useState<string>(() => generatePaymentRef());
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptUrl, setReceiptUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedConfirmation, setSubmittedConfirmation] = useState<{
    paymentRef: string;
    title: string;
    amountKz: number;
  } | null>(null);

  const [billingConfig, setBillingConfig] = useState<PublicBillingConfig>({
    annualDiscountPct: 20,
    enabledPaymentMethods: ["transferencia", "multicaixa_express", "unitel_money", "referencia"],
    defaultMonthlyTokens: 100_000,
  });
  const [requests, setRequests] = useState<BillingRequest[]>([]);
  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [activePlan, setActivePlan] = useState<PlanTier>("free");
  const [teamSummary, setTeamSummary] = useState<WorkspaceBillingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancelingRequest, setCancelingRequest] = useState<BillingRequest | null>(null);
  const [openingReceiptId, setOpeningReceiptId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [corporateNif, setCorporateNif] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const checkoutSectionRef = useRef<HTMLDivElement | null>(null);
  const loadEpochRef = useRef(0);
  const draftKey = getBillingDraftKey(user?.id, ws?.id);
  const hydratedDraftKeyRef = useRef<string | null>(null);

  // Isolamento e hidratação de rascunho por utilizador/workspace
  useEffect(() => {
    const saved = readBillingDraft(draftKey);
    hydratedDraftKeyRef.current = draftKey;
    setReceiptFile(null);
    setFormError(null);
    setSubmittedConfirmation(null);
    setCancelingRequest(null);

    if (saved) {
      setActiveTab(saved.activeTab ?? "plans");
      setCycle(saved.cycle ?? "monthly");
      setSelectedPlan(saved.selectedPlan ?? null);
      setSelectedBoosterId(saved.selectedBoosterId ?? null);
      setPaymentMethod(saved.paymentMethod ?? "transferencia");
      setDraftRequestId(saved.draftRequestId ?? crypto.randomUUID());
      setPaymentRef(saved.paymentRef ?? generatePaymentRef());
      setReceiptUrl(saved.receiptUrl ?? "");
      setNotes(saved.notes ?? "");
    } else {
      setActiveTab("plans");
      setCycle("monthly");
      setSelectedPlan(null);
      setSelectedBoosterId(null);
      setPaymentMethod("transferencia");
      setDraftRequestId(crypto.randomUUID());
      setPaymentRef(generatePaymentRef());
      setReceiptUrl("");
      setNotes("");
    }

    if (ws?.id) {
      try {
        setCorporateNif(localStorage.getItem(`ghost.billingNif.${ws.id}`) ?? "");
      } catch {
        setCorporateNif("");
      }
    } else {
      setCorporateNif("");
    }
  }, [draftKey, ws?.id]);

  useEffect(() => {
    if (!draftKey || hydratedDraftKeyRef.current !== draftKey) return;
    const hasDraft =
      selectedPlan !== null ||
      selectedBoosterId !== null ||
      Boolean(receiptUrl.trim()) ||
      Boolean(notes.trim());
    if (hasDraft) {
      writeBillingDraft(draftKey, {
        activeTab,
        cycle,
        selectedPlan,
        selectedBoosterId,
        paymentMethod,
        draftRequestId,
        paymentRef,
        receiptUrl,
        notes,
      });
    } else {
      clearBillingDraft(draftKey);
    }
  }, [
    draftKey,
    activeTab,
    cycle,
    selectedPlan,
    selectedBoosterId,
    paymentMethod,
    draftRequestId,
    paymentRef,
    receiptUrl,
    notes,
  ]);

  const loadBillingData = useCallback(
    async (isManualRefresh = false) => {
      if (!ws) {
        setRequests([]);
        setCreditBalance(0);
        setActivePlan("free");
        setTeamSummary(null);
        setLoading(false);
        return;
      }

      const epoch = ++loadEpochRef.current;
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);

      try {
        if (canManageBilling) {
          const [cfg, reqs] = await Promise.all([
            store.getPublicBillingConfig(),
            store.listBillingRequests(ws.id),
          ]);
          await store.listCreditTransactions(ws.id, { forceRefresh: true });
          const [planTier, bal] = await Promise.all([
            store.getActivePlan(ws.id),
            store.getCreditBalance(ws.id),
          ]);
          if (user && !user.demo) {
            void refreshWorkspaceQuota(ws.id);
          }
          if (loadEpochRef.current !== epoch) return;

          setBillingConfig(cfg);
          setPaymentMethod((prev) =>
            cfg.enabledPaymentMethods.length > 0 && !cfg.enabledPaymentMethods.includes(prev)
              ? cfg.enabledPaymentMethods[0]!
              : prev,
          );
          setRequests(reqs);
          setActivePlan(planTier);
          setCreditBalance(bal);
        } else {
          const summary = await store.getWorkspaceBillingSummary(ws.id);
          if (loadEpochRef.current !== epoch) return;
          setTeamSummary(summary);
          setActivePlan(summary.activePlan);
          setCreditBalance(summary.creditBalance);
          setRequests([]);
        }
      } catch (e) {
        if (loadEpochRef.current !== epoch) return;
        const msg = mensagemDeErro(e, "Não foi possível carregar os dados de faturação.");
        setLoadError(msg);
      } finally {
        if (loadEpochRef.current === epoch) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [ws?.id, canManageBilling, store, user?.demo],
  );

  useEffect(() => {
    void loadBillingData(false);
  }, [loadBillingData]);

  const sortedRequests = useMemo(() => {
    return [...requests].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [requests]);

  const newestRequest = sortedRequests[0] ?? null;

  const checkoutRequestType: BillingRequestType | null = useMemo(() => {
    if (selectedPlan && selectedBoosterId) return "plan_and_booster";
    if (selectedPlan) return "plan";
    if (selectedBoosterId) return "booster";
    return null;
  }, [selectedPlan, selectedBoosterId]);

  const totalAmountKz = useMemo(() => {
    if (!checkoutRequestType) return 0;
    return computeExpectedBillingAmountKz({
      requestType: checkoutRequestType,
      plan: selectedPlan ?? activePlan,
      billingCycle: cycle,
      boosterId: selectedBoosterId,
      annualDiscountPct: billingConfig.annualDiscountPct,
    });
  }, [
    checkoutRequestType,
    selectedPlan,
    activePlan,
    cycle,
    selectedBoosterId,
    billingConfig.annualDiscountPct,
  ]);

  const currentPlanCfg = PLANS[activePlan] ?? PLANS.free;
  const planCreditsDisplay =
    currentPlanCfg.limits.aiCredits < 0 ? "Ilimitado" : String(currentPlanCfg.limits.aiCredits);
  const monthlyTokens = canManageBilling
    ? ws?.aiQuotaMonthlyTokens ?? billingConfig.defaultMonthlyTokens
    : teamSummary?.monthlyTokens ?? ws?.aiQuotaMonthlyTokens ?? billingConfig.defaultMonthlyTokens;
  const usedTokens = canManageBilling
    ? ws?.aiQuotaUsedTokens ?? 0
    : teamSummary?.usedTokens ?? ws?.aiQuotaUsedTokens ?? 0;
  const usagePct =
    activePlan === "platinum"
      ? 0
      : monthlyTokens > 0
        ? Math.min(100, Math.round((usedTokens / monthlyTokens) * 100))
        : usedTokens > 0
          ? 100
          : 0;
  const quotaTextTone =
    activePlan === "platinum"
      ? "text-primary"
      : usagePct >= 90
        ? "text-error"
        : usagePct >= 75
          ? "text-warning"
          : "text-primary";
  const quotaBarTone =
    activePlan === "platinum"
      ? "bg-primary"
      : usagePct >= 90
        ? "bg-error"
        : usagePct >= 75
          ? "bg-warning"
          : "bg-primary";

  const copyToClipboard = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(`${label} copiado.`);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      toast.error("Não foi possível copiar para a área de transferência.");
    }
  };

  const resetCheckoutDraft = () => {
    setDraftRequestId(crypto.randomUUID());
    setPaymentRef(generatePaymentRef());
    setReceiptFile(null);
    setReceiptUrl("");
    setFormError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSelectCorePlan = (tier: PlanTier) => {
    setSelectedPlan(tier);
    setSelectedBoosterId(null);
    setSubmittedConfirmation(null);
    setFormError(null);
    if (!paymentRef) {
      setPaymentRef(generatePaymentRef());
      setDraftRequestId(crypto.randomUUID());
    }
    window.setTimeout(() => {
      safeScrollIntoView(checkoutSectionRef.current, { block: "nearest" });
    }, 30);
  };

  const handleSelectBooster = (boosterId: BoosterId) => {
    // Regra crítica: Recarga avulsa NUNCA seleciona nem rebaixa plano.
    setSelectedPlan(null);
    setSelectedBoosterId(boosterId);
    setSubmittedConfirmation(null);
    setFormError(null);
    if (!paymentRef) {
      setPaymentRef(generatePaymentRef());
      setDraftRequestId(crypto.randomUUID());
    }
    window.setTimeout(() => {
      safeScrollIntoView(checkoutSectionRef.current, { block: "nearest" });
    }, 30);
  };

  const handleResubmitRejected = (req: BillingRequest) => {
    const reqInfo = describeBillingPlan(req);
    const inferredBoosterId: BoosterId | null =
      req.boosterId ??
      (reqInfo.booster?.name === "Pack Master"
        ? "master"
        : reqInfo.booster?.name === "Pack Pro"
          ? "pro"
          : reqInfo.booster?.name === "Pack Mini"
            ? "mini"
            : null);
    const isBoosterOnly =
      req.requestType === "booster" || (req.plan === "free" && inferredBoosterId !== null);

    setCycle(req.billingCycle);
    setPaymentMethod(req.paymentMethod);
    setNotes(req.notes ?? "");
    setSubmittedConfirmation(null);
    resetCheckoutDraft();

    if (isBoosterOnly && inferredBoosterId) {
      setSelectedPlan(null);
      setSelectedBoosterId(inferredBoosterId);
      setActiveTab("boosters");
    } else {
      setSelectedPlan(req.plan === "free" ? "silver" : req.plan);
      setSelectedBoosterId(inferredBoosterId);
      setActiveTab("plans");
    }
    toast.info("Dados do pedido rejeitado preenchidos. Anexa o novo comprovativo.");
  };

  const handleNifChange = (value: string) => {
    setCorporateNif(value);
    if (!ws) return;
    try {
      localStorage.setItem(`ghost.billingNif.${ws.id}`, value);
    } catch {
      // ignora armazenamento indisponível
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ws || !checkoutRequestType) return;

    setFormError(null);
    const rawUrl = receiptUrl.trim();
    const safeUrl = validateHttpsReceiptUrl(rawUrl);
    if (rawUrl && !safeUrl) {
      setFormError(
        "O link externo do comprovativo é inválido. Usa um endereço https:// completo ou carrega o ficheiro PDF/imagem.",
      );
      return;
    }

    if (!receiptFile && !safeUrl) {
      setFormError(
        "Anexa o comprovativo da transferência (PDF ou imagem) ou indica um link https:// válido antes de submeter.",
      );
      return;
    }

    const boosterCfg = getBoosterConfig(selectedBoosterId);
    const targetPlan: PlanTier = selectedPlan ?? activePlan;
    const effectiveTitle =
      checkoutRequestType === "booster" && boosterCfg
        ? `Recarga ${boosterCfg.name}`
        : checkoutRequestType === "plan_and_booster" && boosterCfg
          ? `Plano ${PLANS[targetPlan].label} + ${boosterCfg.name}`
          : `Plano ${PLANS[targetPlan].label}`;

    setSubmitting(true);
    try {
      let receiptStoragePath: string | undefined;
      if (receiptFile) {
        receiptStoragePath = await store.uploadBillingReceipt(ws.id, draftRequestId, receiptFile);
      }

      const created = await store.createBillingRequest({
        workspaceId: ws.id,
        requestType: checkoutRequestType,
        plan: targetPlan,
        billingCycle: cycle,
        boosterId: selectedBoosterId,
        paymentMethod,
        paymentRef,
        amountKz: totalAmountKz,
        receiptUrl: safeUrl ?? undefined,
        receiptStoragePath,
        notes: notes.trim() || undefined,
      });

      setRequests((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      setSubmittedConfirmation({
        paymentRef: created.paymentRef,
        title: effectiveTitle,
        amountKz: created.amountKz,
      });
      setSelectedPlan(null);
      setSelectedBoosterId(null);
      setNotes("");
      clearBillingDraft(draftKey);
      resetCheckoutDraft();
      toast.success(
        `Comprovativo submetido para validação (${created.paymentRef}). A análise ocorre em até 24h úteis.`,
      );
    } catch (err) {
      const msg = mensagemDeErro(err, "Erro ao submeter pedido de pagamento.");
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCancelRequest = async () => {
    if (!cancelingRequest) return;
    try {
      const updated = await store.cancelBillingRequest(cancelingRequest.id);
      setRequests((prev) =>
        prev.map((r) =>
          r.id === cancelingRequest.id
            ? updated ?? { ...r, status: "canceled", updatedAt: new Date().toISOString() }
            : r,
        ),
      );
      toast.success(`Pedido ${cancelingRequest.paymentRef} cancelado.`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível cancelar o pedido."));
    } finally {
      setCancelingRequest(null);
    }
  };

  const handleOpenStorageReceipt = async (req: BillingRequest) => {
    if (!ws || !req.receiptStoragePath) return;
    setOpeningReceiptId(req.id);
    try {
      const signed = await store.getReceiptSignedUrl(req.receiptStoragePath, ws.id);
      const safeSigned = validateHttpsReceiptUrl(signed ?? "") ?? sanitizeHttpUrl(signed ?? "");
      if (!safeSigned) {
        toast.error("Não foi possível gerar o link seguro para este comprovativo.");
        return;
      }
      window.open(safeSigned, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Falha ao abrir comprovativo."));
    } finally {
      setOpeningReceiptId(null);
    }
  };

  const handleExportCsv = () => {
    if (!ws) return;
    const header = [
      "Referência",
      "Operação",
      "Ciclo",
      "Método",
      "Valor (Kz)",
      "Estado",
      "Data Submissão",
      "Data Decisão",
      "NIF Corporativo",
      "Motivo Rejeição",
    ]
      .map(csvCell)
      .join(",");

    const lines = sortedRequests.map((r) => {
      const desc = describeBillingPlan(r);
      const statusLabel = BILLING_STATUS_META[r.status]?.label ?? r.status;
      return [
        r.paymentRef,
        desc.title,
        desc.cycleLabel ?? "",
        PAYMENT_METHODS[r.paymentMethod] ?? r.paymentMethod,
        r.amountKz,
        statusLabel,
        r.createdAt,
        r.decidedAt ?? "",
        corporateNif.trim(),
        r.rejectionReason ?? "",
      ]
        .map(csvCell)
        .join(",");
    });

    const csvContent = "\uFEFF" + [header, ...lines].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ghost-faturacao-${ws.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Extrato CSV de faturação exportado.");
  };

  if (!ws) {
    return (
      <div className="max-w-3xl mx-auto mt-12">
        <EmptyState
          icon={<Icon icon={CreditCard} size={18} />}
          message="Nenhum workspace ativo. Seleciona um workspace na barra lateral para consultar os planos e a capacidade de IA."
        />
      </div>
    );
  }

  // Vista read-only segura para membros e administradores da equipa (não-owners)
  if (!canManageBilling) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-outline-variant pb-4">
          <div>
            <h1 className="font-serif text-2xl font-bold text-on-surface tracking-tight">
              Planos &amp; Subscrição
            </h1>
            <p className="text-sm text-on-surface-variant mt-1">
              Resumo da subscrição ativa e dos créditos de IA do workspace {ws.name}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadBillingData(true)}
            disabled={refreshing}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-3.5 py-2 text-xs font-medium text-on-surface hover:border-primary/40 transition-colors disabled:opacity-60"
          >
            <Icon icon={RefreshCw} size={14} className={refreshing ? "animate-spin" : ""} />
            <span>Atualizar estado</span>
          </button>
        </div>

        {loadError && (
          <div
            role="alert"
            className="rounded-md border border-error/40 bg-error/10 p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-error"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadBillingData(true)}
              className="px-3 py-1.5 rounded-sm border border-error/40 bg-surface text-xs font-medium text-error hover:bg-error/5"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {loading ? (
          <div
            role="status"
            aria-busy="true"
            className="rounded-lg border border-outline-variant bg-surface-container p-6 text-sm text-on-surface-variant"
          >
            A carregar resumo do plano...
          </div>
        ) : (
          <section className="rounded-lg border border-outline-variant bg-surface-container p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-on-surface-variant">Plano ativo da equipa</p>
                <p className="font-serif text-xl font-bold text-on-surface mt-0.5">
                  Plano {currentPlanCfg.label}
                </p>
                {teamSummary?.currentPeriodEnd && (
                  <p className="text-xs text-on-surface-variant mt-1">
                    Período válido até {formatDateTimePt(teamSummary.currentPeriodEnd)}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="text-xs font-medium text-on-surface-variant">Créditos de IA disponíveis</p>
                <p className="font-mono text-2xl font-bold text-primary tabular-nums mt-0.5">
                  {activePlan === "platinum" ? "Ilimitado" : creditBalance.toLocaleString("pt-PT")}
                </p>
              </div>
            </div>

            {activePlan !== "platinum" && (
              <div className="space-y-1.5 pt-3 border-t border-outline-variant/60">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-on-surface-variant">Capacidade técnica mensal utilizada</span>
                  <span className={`font-mono font-semibold tabular-nums ${quotaTextTone}`}>
                    {usedTokens.toLocaleString("pt-PT")} / {monthlyTokens.toLocaleString("pt-PT")} tokens ({usagePct}%)
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Capacidade mensal de IA utilizada"
                  aria-valuenow={usagePct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full rounded-full bg-surface-container-low overflow-hidden border border-outline-variant/50"
                >
                  <div
                    className={`h-full transition-all duration-300 ${quotaBarTone}`}
                    style={{ width: `${usagePct}%` }}
                  />
                </div>
              </div>
            )}

            <div
              role="status"
              className="rounded-md bg-surface-container-low p-4 flex items-start gap-3 text-xs text-on-surface-variant"
            >
              <Icon icon={Lock} size={16} className="text-primary shrink-0 mt-0.5" />
              <p>
                Apenas o proprietário (Owner) deste workspace pode contratar upgrades, comprar recargas de créditos, consultar referências bancárias ou aceder a comprovativos fiscais.
              </p>
            </div>
          </section>
        )}
      </div>
    );
  }

  const enabledMethods = billingConfig.enabledPaymentMethods;
  const activeChannel = PAYMENT_CHANNELS[paymentMethod] ?? PAYMENT_CHANNELS.transferencia;
  const txCount = sortedRequests.length;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-20">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-outline-variant pb-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            Planos &amp; Subscrição Executiva
          </h1>
          <p className="text-sm text-on-surface-variant mt-1">
            Gere o plano do teu workspace, adquire recargas de Créditos de IA e envia comprovativos de pagamento em Kwanzas (AOA).
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadBillingData(true)}
            disabled={refreshing}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-3.5 py-2 text-xs font-medium text-on-surface hover:border-primary/40 transition-colors disabled:opacity-60"
          >
            <Icon icon={RefreshCw} size={14} className={refreshing ? "animate-spin" : ""} />
            <span>Atualizar estado</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSupportTargetContext({
                type: "faturacao",
                prefillMessage: ws
                  ? `Apoio comercial/faturação — Workspace: ${ws.name}`
                  : "Apoio comercial/faturação",
              });
              setPage("suporte");
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3.5 py-2 text-xs font-medium text-on-surface-variant hover:text-on-surface hover:border-primary/40 transition-colors"
          >
            <Icon icon={Building} size={14} />
            <span>Apoio Comercial</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-md border border-error/40 bg-error/10 p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-error"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadBillingData(true)}
            className="px-3 py-1.5 rounded-sm border border-error/40 bg-surface text-xs font-medium text-error hover:bg-error/5"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {submittedConfirmation && (
        <div
          role="status"
          className="rounded-lg border border-success/40 bg-success/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <Icon icon={CheckCircle2} size={18} className="text-success shrink-0 mt-0.5" />
            <div className="text-xs space-y-1 text-on-surface">
              <p className="font-semibold text-sm">
                Comprovativo submetido para validação ({submittedConfirmation.paymentRef})
              </p>
              <p className="text-on-surface-variant">
                {submittedConfirmation.title} · {formatKz(submittedConfirmation.amountKz)}. A validação manual demora em média até 24h úteis e atualiza os teus Créditos de IA automaticamente após aprovação.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className="self-start sm:self-center shrink-0 px-3 py-2 rounded-sm bg-surface border border-outline-variant text-xs font-medium text-primary hover:bg-surface-container-low"
          >
            Ver no Histórico
          </button>
        </div>
      )}

      {/* Barra unificada de estado do plano & Créditos de IA */}
      <section
        aria-label="Resumo do plano atual e saldo de Créditos de IA"
        className="rounded-lg border border-outline-variant bg-surface-container p-5 space-y-4"
      >
        {loading ? (
          <div role="status" aria-busy="true" className="text-xs text-on-surface-variant py-2">
            A carregar plano ativo e saldo de Créditos de IA...
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
              <div className="space-y-1">
                <span className="text-xs text-on-surface-variant">Subscrição atual</span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-serif text-lg font-bold text-on-surface">
                    Plano {currentPlanCfg.label}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border bg-success/10 text-success border-success/30">
                    Ativo
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant">
                  {activePlan === "free"
                    ? "Renovação base mensal de 10 créditos de IA."
                    : `Inclui ${planCreditsDisplay} créditos de IA base por ciclo.`}
                </p>
              </div>

              <div className="space-y-1.5 md:border-x md:border-outline-variant/60 md:px-5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-on-surface-variant">Saldo de Créditos de IA</span>
                  <span
                    data-testid="billing-credit-balance"
                    className="font-mono text-lg font-bold text-on-surface tabular-nums"
                  >
                    {activePlan === "platinum"
                      ? "Ilimitado"
                      : `${creditBalance.toLocaleString("pt-PT")} ${creditBalance === 1 ? "crédito" : "créditos"}`}
                  </span>
                </div>
                {activePlan !== "platinum" && (
                  <>
                    <div
                      role="progressbar"
                      aria-label="Percentagem mensal de capacidade técnica de IA utilizada"
                      aria-valuenow={usagePct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-2 w-full rounded-full bg-surface-container-low overflow-hidden border border-outline-variant/50"
                    >
                      <div
                        className={`h-full transition-all duration-300 ${quotaBarTone}`}
                        style={{ width: `${usagePct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-on-surface-variant">Teto técnico de geração</span>
                      <span className={`font-mono font-medium tabular-nums ${quotaTextTone}`}>
                        {usedTokens.toLocaleString("pt-PT")} / {monthlyTokens.toLocaleString("pt-PT")} tokens ({usagePct}%)
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-1">
                <span className="text-xs text-on-surface-variant">Último movimento</span>
                {newestRequest ? (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-on-surface">
                        {newestRequest.paymentRef}
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                          BILLING_STATUS_META[newestRequest.status]?.className ?? ""
                        }`}
                      >
                        {BILLING_STATUS_META[newestRequest.status]?.label ?? newestRequest.status}
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant">
                      {describeBillingPlan(newestRequest).title} · {formatKz(newestRequest.amountKz)}
                    </p>
                    {newestRequest.status === "rejected" && (
                      <button
                        type="button"
                        onClick={() => handleResubmitRejected(newestRequest)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                      >
                        <Icon icon={RotateCcw} size={12} />
                        <span>Corrigir e reenviar</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-on-surface-variant">
                    Ainda não submeteste pedidos de upgrade ou recarga.
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* Navegação em 3 abas para reduzir carga cognitiva */}
      <div
        role="tablist"
        aria-label="Secções de Planos e Faturação"
        className="flex flex-wrap items-center gap-2 border-b border-outline-variant pb-2"
      >
        {[
          { id: "plans" as const, label: "Planos de Subscrição" },
          { id: "boosters" as const, label: "Recarga Avulsa (Boosters)" },
          { id: "history" as const, label: `Histórico & Faturação (${txCount})` },
        ].map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) =>
                handleTabListKeyDown(e, ["plans", "boosters", "history"] as const, tab.id, setActiveTab)
              }
              className={`min-h-[38px] rounded-md px-4 py-1.5 text-xs transition-colors ${
                isSelected
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface font-medium"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ABA 1 — PLANOS DE SUBSCRIÇÃO */}
      {activeTab === "plans" && (
        <div role="tabpanel" aria-label="Planos de Subscrição" className="space-y-6">
          <EditorialEquityCard compact onNavigate={setPage} />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-serif text-xl font-bold text-on-surface">
                Escolhe o ritmo do teu posicionamento
              </h2>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Cada plano renova os Créditos de IA mensalmente e alarga o teto técnico de gerações.
              </p>
            </div>

            <div
              role="group"
              aria-label="Ciclo de faturação"
              className="inline-flex items-center rounded-md border border-outline-variant bg-surface-container p-1 self-start"
            >
              <button
                type="button"
                aria-pressed={cycle === "monthly"}
                onClick={() => setCycle("monthly")}
                className={`min-h-[36px] px-3.5 py-1.5 rounded text-xs transition-colors ${
                  cycle === "monthly"
                    ? "bg-surface-container-high text-primary font-semibold"
                    : "text-on-surface-variant hover:text-on-surface font-medium"
                }`}
              >
                Mensal
              </button>
              <button
                type="button"
                aria-pressed={cycle === "annual"}
                onClick={() => setCycle("annual")}
                className={`min-h-[36px] px-3.5 py-1.5 rounded text-xs transition-colors flex items-center gap-1.5 ${
                  cycle === "annual"
                    ? "bg-surface-container-high text-primary font-semibold"
                    : "text-on-surface-variant hover:text-on-surface font-medium"
                }`}
              >
                <span>Anual</span>
                <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary font-mono text-xs font-semibold">
                  -{billingConfig.annualDiscountPct}%
                </span>
              </button>
            </div>
          </div>

          {/* Faixa compacta do plano ativo (ou base Gratuito quando no plano livre) */}
          <div className="rounded-lg border border-outline-variant bg-surface-container-low px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            {activePlan === "free" ? (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-serif text-base font-bold text-on-surface">
                    Plano {PLANS.free.label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-success/10 text-success border border-success/30">
                    Plano Atual
                  </span>
                  <span className="text-xs text-on-surface-variant">
                    10 créditos de IA/mês · Voice DNA, regras NDA e Content Gate completos.
                  </span>
                </div>
                <span className="font-mono text-sm font-semibold text-on-surface">Grátis</span>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-serif text-base font-bold text-on-surface">
                    Subscrição em vigor: {currentPlanCfg.label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-success/10 text-success border border-success/30">
                    Plano Atual Ativo
                  </span>
                  <span className="text-xs text-on-surface-variant">
                    {activePlan === "platinum"
                      ? "Créditos de IA ilimitados"
                      : `${currentPlanCfg.limits.aiCredits} créditos de IA/mês`}{" "}
                    · Voice DNA, regras NDA e Content Gate completos incluídos.
                  </span>
                </div>
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-success">
                  Ativo
                </span>
              </>
            )}
          </div>

          {/* Grelha principal em 3 colunas (Bronze, Silver, Gold) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {CORE_PAID_TIERS.map((tier) => {
              const cfg = PLANS[tier];
              const monthlyEq = getPlanPrice(tier, cycle, billingConfig.annualDiscountPct);
              const annualTotal = computePlanTotalKz(tier, "annual", billingConfig.annualDiscountPct);
              const isCurrent = activePlan === tier;
              const isSelected = selectedPlan === tier;

              return (
                <article
                  key={tier}
                  className={`rounded-lg border p-5 flex flex-col justify-between transition-colors ${
                    isSelected
                      ? "border-primary bg-surface-container"
                      : cfg.popular
                        ? "border-primary/40 bg-surface-container"
                        : "border-outline-variant bg-surface-container"
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-serif text-xl font-bold text-on-surface">{cfg.label}</h3>
                        <p className="text-xs text-on-surface-variant mt-0.5">{cfg.description}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-success/10 text-success border border-success/30">
                            Plano Atual
                          </span>
                        )}
                        {!isCurrent && cfg.popular && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-primary border border-primary/25">
                            <Icon icon={Star} size={12} />
                            <span>Recomendado</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-outline-variant/60 space-y-1">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono text-2xl font-bold text-on-surface tabular-nums">
                          {formatKz(monthlyEq)}
                        </span>
                        <span className="text-xs text-on-surface-variant">/mês</span>
                      </div>
                      {cycle === "annual" ? (
                        <p className="font-mono text-xs text-primary font-medium tabular-nums">
                          Total anual a transferir: {formatKz(annualTotal)}
                        </p>
                      ) : (
                        <p className="text-xs text-on-surface-variant">
                          Faturação mensal sem fidelização
                        </p>
                      )}
                    </div>

                    <ul className="space-y-2 text-xs text-on-surface">
                      {cfg.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Icon icon={Check} size={14} className="text-primary shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={isCurrent}
                    onClick={() => handleSelectCorePlan(tier)}
                    className={`mt-5 w-full min-h-[40px] rounded-md px-4 py-2 text-xs font-semibold transition-colors ${
                      isCurrent
                        ? "bg-surface-container-low text-on-surface-variant border border-outline-variant cursor-not-allowed"
                        : isSelected
                          ? "bg-primary-active text-primary-foreground"
                          : "bg-primary text-primary-foreground hover:bg-primary-active"
                    }`}
                  >
                    {isCurrent
                      ? "Plano atual ativo"
                      : isSelected
                        ? `Selecionado · ${cfg.label}`
                        : `Selecionar ${cfg.label}`}
                  </button>
                </article>
              );
            })}
          </div>

          {/* Faixa corporativa Platinum — atendimento comercial dedicado */}
          <div className="rounded-lg border border-outline-variant bg-surface-container p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <h3 className="font-serif text-lg font-bold text-on-surface">
                  Platinum Corporativo
                </h3>
                {activePlan === "platinum" && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-success/10 text-success border border-success/30">
                    Plano Atual
                  </span>
                )}
              </div>
              <p className="text-xs text-on-surface-variant max-w-2xl">
                {PLANS.platinum.description}. Créditos de IA ilimitados, múltiplos workspaces isolados para executivos e onboarding assistido ({formatKz(PLANS.platinum.priceKz.monthly)}/mês ou {formatKz(computePlanTotalKz("platinum", "annual", billingConfig.annualDiscountPct))}/ano).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSupportTargetContext({
                  type: "demo",
                  prefillMessage: ws
                    ? `Interesse no Plano Platinum Corporativo — Workspace: ${ws.name}`
                    : "Interesse no Plano Platinum Corporativo",
                });
                setPage("suporte");
              }}
              className="shrink-0 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-md border border-primary/40 bg-surface px-4 py-2 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors"
            >
              <Icon icon={Building} size={14} />
              <span>{PLANS.platinum.cta}</span>
            </button>
          </div>
        </div>
      )}

      {/* ABA 2 — RECARGA AVULSA (BOOSTERS) */}
      {activeTab === "boosters" && (
        <div role="tabpanel" aria-label="Recarga Avulsa de Créditos de IA" className="space-y-5">
          <div className="space-y-1">
            <h2 className="font-serif text-xl font-bold text-on-surface">
              Recargas avulsas de Créditos de IA
            </h2>
            <p className="text-xs text-on-surface-variant">
              Adiciona créditos extra imediatamente sem alterar nem rebaixar o teu plano atual (Plano {currentPlanCfg.label}).
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {BOOSTER_LIST.map((booster) => {
              const isSelected = selectedBoosterId === booster.id && selectedPlan === null;
              return (
                <article
                  key={booster.id}
                  className={`rounded-lg border p-5 flex flex-col justify-between transition-colors ${
                    isSelected
                      ? "border-primary bg-surface-container"
                      : "border-outline-variant bg-surface-container"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-serif text-lg font-bold text-on-surface">
                          {booster.name}
                        </h3>
                        <p className="font-mono text-xs font-semibold text-primary mt-0.5 tabular-nums">
                          +{booster.credits} créditos IA (+{booster.tokens.toLocaleString("pt-PT")} tokens)
                        </p>
                      </div>
                      {booster.popular && (
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-primary border border-primary/25">
                          Mais escolhido
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-on-surface-variant">{booster.description}</p>

                    <div className="pt-2 border-t border-outline-variant/60">
                      <span className="font-mono text-xl font-bold text-on-surface tabular-nums">
                        {formatKz(booster.priceKz)}
                      </span>
                      <span className="text-xs text-on-surface-variant ml-1.5">pagamento único</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectBooster(booster.id)}
                    className={`mt-5 w-full min-h-[40px] rounded-md px-4 py-2 text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
                      isSelected
                        ? "bg-primary-active text-primary-foreground"
                        : "bg-primary text-primary-foreground hover:bg-primary-active"
                    }`}
                  >
                    <Icon icon={Zap} size={14} />
                    <span>{isSelected ? `Selecionado · ${booster.name}` : `Comprar ${booster.name}`}</span>
                  </button>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* CHECKOUT EM 2 PASSOS (REVELAÇÃO PROGRESSIVA APÓS ESCOLHA EXPLÍCITA) */}
      {checkoutRequestType && activeTab !== "history" && (
        <section
          ref={checkoutSectionRef}
          aria-label="Talão de Pagamento e Submissão de Comprovativo"
          className="rounded-lg border border-primary/40 bg-surface-container p-6 space-y-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant pb-4">
            <div className="space-y-1">
              <h2 className="font-serif text-xl font-bold text-on-surface">
                {checkoutRequestType === "booster"
                  ? `Finalizar ${getBoosterConfig(selectedBoosterId)?.name ?? "Recarga Avulsa"}`
                  : `Finalizar Plano ${PLANS[selectedPlan!].label} (${cycle === "annual" ? "Anual" : "Mensal"})`}
              </h2>
              <p className="text-xs text-on-surface-variant">
                Passo 1: Copia a referência e os dados bancários para efetuar a transferência. Passo 2: Anexa o comprovativo para validação.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <span className="block text-xs text-on-surface-variant">Total a transferir</span>
                <span className="font-mono text-xl font-bold text-primary tabular-nums">
                  {formatKz(totalAmountKz)}
                </span>
              </div>
              <button
                type="button"
                aria-label="Fechar resumo de pagamento"
                onClick={() => {
                  setSelectedPlan(null);
                  setSelectedBoosterId(null);
                  setFormError(null);
                }}
                className="min-h-[36px] min-w-[36px] rounded-md border border-outline-variant bg-surface flex items-center justify-center text-on-surface-variant hover:text-on-surface"
              >
                <Icon icon={X} size={16} />
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Passo 1: Referência pré-gerada & dados copiáveis */}
            <div className="space-y-4">
              <div className="rounded-md bg-surface-container-low p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-on-surface-variant">
                    1. Referência do teu pedido (inclui no descritivo)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftRequestId(crypto.randomUUID());
                      setPaymentRef(generatePaymentRef());
                    }}
                    className="text-xs text-primary hover:underline"
                  >
                    Gerar nova ref.
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    data-testid="billing-payment-ref"
                    className="font-mono text-base font-bold text-on-surface tracking-wide"
                  >
                    {paymentRef}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyToClipboard("ref", paymentRef, "Referência")}
                    className="inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-sm bg-surface border border-outline-variant text-xs font-medium text-on-surface hover:border-primary/40"
                  >
                    <Icon icon={copiedKey === "ref" ? Check : Copy} size={13} />
                    <span>{copiedKey === "ref" ? "Copiado" : "Copiar referência"}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="billing-payment-method"
                  className="block text-xs font-medium text-on-surface"
                >
                  Meio de pagamento em Angola
                </label>
                <select
                  id="billing-payment-method"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full min-h-[40px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary"
                >
                  {enabledMethods.map((m) => (
                    <option key={m} value={m}>
                      {PAYMENT_METHODS[m] ?? m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-md bg-surface-container-low p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-on-surface">
                    {activeChannel.title}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-xs bg-primary/10 text-primary font-medium">
                    {activeChannel.badge}
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant">{activeChannel.summary}</p>
                {activeChannel.copyValue && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="font-mono text-xs font-semibold text-on-surface">
                      {activeChannel.copyValue}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyToClipboard(
                          paymentMethod,
                          activeChannel.copyValue!,
                          activeChannel.copyLabel,
                        )
                      }
                      className="inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-sm bg-surface border border-outline-variant text-xs font-medium text-on-surface hover:border-primary/40"
                    >
                      <Icon icon={copiedKey === paymentMethod ? Check : Copy} size={13} />
                      <span>
                        {copiedKey === paymentMethod ? "Copiado" : activeChannel.copyLabel}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Passo 2: Upload real de comprovativo + URL opcional + notas */}
            <div className="space-y-4">
              <div className="space-y-2">
                <label
                  htmlFor="billing-receipt-file"
                  className="block text-xs font-medium text-on-surface"
                >
                  2. Carregar comprovativo (PDF, PNG, JPG ou WebP até 10 MB)
                </label>
                <div className="rounded-md bg-surface-container-low p-4 space-y-2.5 border border-dashed border-outline-variant">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-on-surface-variant">
                      <Icon icon={UploadCloud} size={16} className="text-primary shrink-0" />
                      <span>
                        {receiptFile
                          ? `${receiptFile.name} (${Math.max(1, Math.round(receiptFile.size / 1024))} KB)`
                          : "Seleciona o recibo emitido pelo banco ou carteira móvel."}
                      </span>
                    </div>
                    {receiptFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setReceiptFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                        className="text-xs text-error hover:underline"
                      >
                        Remover ficheiro
                      </button>
                    )}
                  </div>
                  <input
                    ref={fileInputRef}
                    id="billing-receipt-file"
                    type="file"
                    accept=".pdf,image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      setReceiptFile(file);
                      setFormError(null);
                    }}
                    className="block w-full text-xs text-on-surface file:mr-3 file:rounded-sm file:border file:border-outline-variant file:bg-surface file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-on-surface hover:file:border-primary/40"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="billing-receipt-url"
                  className="block text-xs font-medium text-on-surface"
                >
                  Ou link externo seguro (opcional, https://)
                </label>
                <input
                  id="billing-receipt-url"
                  type="url"
                  value={receiptUrl}
                  onChange={(e) => {
                    setReceiptUrl(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="https://exemplo.com/comprovativo.pdf"
                  className="w-full min-h-[38px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="billing-order-notes"
                  className="block text-xs font-medium text-on-surface"
                >
                  Observações do pedido (opcional)
                </label>
                <textarea
                  id="billing-order-notes"
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: Titular da conta emissora ou pedido de emissão de fatura com NIF."
                  className="w-full rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                />
              </div>

              {formError && (
                <p role="alert" className="text-xs font-medium text-error">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[42px] rounded-md bg-primary hover:bg-primary-active text-primary-foreground px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <Icon icon={Sparkles} size={15} />
                <span>
                  {submitting
                    ? "A enviar comprovativo..."
                    : "Submeter Comprovativo para Validação"}
                </span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ABA 3 — HISTÓRICO & FATURAÇÃO CORPORATIVA */}
      {activeTab === "history" && (
        <div role="tabpanel" aria-label="Histórico e Dados Fiscais" className="space-y-6">
          {/* Dados corporativos + Exportação CSV / Impressão */}
          <section className="rounded-lg border border-outline-variant bg-surface-container p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-serif text-lg font-bold text-on-surface">
                  Dados Fiscais do Workspace
                </h2>
                <p className="text-xs text-on-surface-variant">
                  Conta: <strong className="text-on-surface">{ws.name}</strong> · Perfil:{" "}
                  <strong className="text-on-surface">
                    {CAREER_LEVEL_LABELS[ws.persona] ?? "Perfil Executivo"}
                  </strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3.5 py-2 text-xs font-medium text-on-surface hover:border-primary/40"
                >
                  <Icon icon={Download} size={14} />
                  <span>Exportar CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3.5 py-2 text-xs font-medium text-on-surface hover:border-primary/40"
                >
                  <Icon icon={Printer} size={14} />
                  <span>Imprimir resumo</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-outline-variant/60">
              <div className="space-y-1.5">
                <label
                  htmlFor="billing-corporate-nif"
                  className="block text-xs font-medium text-on-surface"
                >
                  NIF / Identificação fiscal para recibos (opcional)
                </label>
                <input
                  id="billing-corporate-nif"
                  type="text"
                  maxLength={32}
                  value={corporateNif}
                  onChange={(e) => handleNifChange(e.target.value)}
                  placeholder="Ex.: 5417201938"
                  className="w-full min-h-[38px] rounded-md border border-outline-variant bg-surface px-3 py-2 font-mono text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                />
              </div>
              <div className="flex items-end">
                <p className="text-xs text-on-surface-variant flex items-center gap-2">
                  <Icon icon={Shield} size={14} className="text-primary shrink-0" />
                  <span>
                    {txCount} {txCount === 1 ? "transação registada" : "transações registadas"} neste workspace.
                  </span>
                </p>
              </div>
            </div>
          </section>

          {/* Tabela Desktop + Cartões Mobile */}
          {sortedRequests.length === 0 ? (
            <EmptyState
              icon={<Icon icon={FileText} size={18} />}
              message="Sem pedidos de pagamento. Quando selecionares um plano ou recarga de Créditos de IA, os teus comprovativos ficam registados aqui."
            />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block rounded-lg border border-outline-variant bg-surface-container overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <caption className="sr-only">
                    Histórico de pedidos de subscrição e recargas de Créditos de IA
                  </caption>
                  <thead>
                    <tr className="border-b border-outline-variant bg-surface-container-low text-xs text-on-surface-variant">
                      <th scope="col" className="py-3 px-4 font-semibold">
                        Referência / Data
                      </th>
                      <th scope="col" className="py-3 px-4 font-semibold">
                        Operação
                      </th>
                      <th scope="col" className="py-3 px-4 font-semibold">
                        Valor
                      </th>
                      <th scope="col" className="py-3 px-4 font-semibold">
                        Estado
                      </th>
                      <th scope="col" className="py-3 px-4 font-semibold text-right">
                        Ações
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/60 text-xs">
                    {sortedRequests.map((r) => {
                      const desc = describeBillingPlan(r);
                      const statusMeta = BILLING_STATUS_META[r.status] ?? BILLING_STATUS_META.pending;
                      const safeUrl = validateHttpsReceiptUrl(r.receiptUrl ?? "");
                      return (
                        <tr key={r.id} className="hover:bg-surface-container-low/60">
                          <td className="py-3.5 px-4 align-top">
                            <p className="font-mono font-semibold text-on-surface">
                              {r.paymentRef}
                            </p>
                            <p className="font-mono text-xs text-on-surface-variant tabular-nums mt-0.5">
                              {formatDateTimePt(r.createdAt)}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            <p className="font-semibold text-on-surface">{desc.title}</p>
                            <p className="text-on-surface-variant mt-0.5">
                              {desc.cycleLabel ? `${desc.cycleLabel} · ` : ""}
                              {PAYMENT_METHODS[r.paymentMethod] ?? r.paymentMethod}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 align-top font-mono font-semibold text-on-surface tabular-nums">
                            {formatKz(r.amountKz)}
                          </td>
                          <td className="py-3.5 px-4 align-top space-y-1">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${statusMeta.className}`}
                            >
                              {statusMeta.label}
                            </span>
                            {r.status === "rejected" && r.rejectionReason && (
                              <p className="text-xs text-error max-w-[260px]">
                                Motivo: {r.rejectionReason}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 align-top text-right">
                            <div className="inline-flex items-center justify-end gap-2 flex-wrap">
                              {r.receiptStoragePath ? (
                                <button
                                  type="button"
                                  disabled={openingReceiptId === r.id}
                                  onClick={() => void handleOpenStorageReceipt(r)}
                                  aria-label={`Ver comprovativo ${r.paymentRef}`}
                                  className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-sm border border-outline-variant bg-surface text-xs font-medium text-primary hover:underline disabled:opacity-50"
                                >
                                  <Icon icon={Eye} size={13} />
                                  <span>{openingReceiptId === r.id ? "A abrir..." : "Ver anexo"}</span>
                                </button>
                              ) : safeUrl ? (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Ver comprovativo ${r.paymentRef}`}
                                  className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-sm border border-outline-variant bg-surface text-xs font-medium text-primary hover:underline"
                                >
                                  <Icon icon={ExternalLink} size={13} />
                                  <span>Ver</span>
                                </a>
                              ) : null}

                              {r.status === "pending" && (
                                <button
                                  type="button"
                                  onClick={() => setCancelingRequest(r)}
                                  aria-label={`Cancelar pedido ${r.paymentRef}`}
                                  className="px-2.5 min-h-[34px] rounded-sm border border-error/30 bg-surface text-xs font-medium text-error hover:bg-error/5"
                                >
                                  Cancelar pedido
                                </button>
                              )}

                              {r.status === "rejected" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleResubmitRejected(r)}
                                    aria-label={`Corrigir e reenviar pedido ${r.paymentRef}`}
                                    className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-sm bg-primary text-primary-foreground text-xs font-medium hover:bg-primary-active"
                                  >
                                    <Icon icon={RotateCcw} size={12} />
                                    <span>Corrigir e reenviar</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSupportTargetContext({
                                        type: "faturacao",
                                        paymentRef: r.paymentRef,
                                        prefillMessage: `Dúvida sobre pagamento rejeitado (Ref.: ${r.paymentRef}). Motivo indicado: ${r.rejectionReason ?? "—"}`,
                                      });
                                      setPage("suporte");
                                    }}
                                    aria-label={`Contactar suporte sobre ${r.paymentRef}`}
                                    className="px-2.5 min-h-[34px] rounded-sm border border-outline-variant bg-surface text-xs font-medium text-on-surface hover:bg-surface-container-low"
                                  >
                                    Contactar suporte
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

              {/* Mobile cards */}
              <div className="md:hidden space-y-3">
                {sortedRequests.map((r) => {
                  const desc = describeBillingPlan(r);
                  const statusMeta = BILLING_STATUS_META[r.status] ?? BILLING_STATUS_META.pending;
                  const safeUrl = validateHttpsReceiptUrl(r.receiptUrl ?? "");
                  return (
                    <article
                      key={r.id}
                      className="rounded-lg border border-outline-variant bg-surface-container p-4 space-y-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-mono font-semibold text-on-surface">{r.paymentRef}</p>
                          <p className="font-semibold text-on-surface mt-0.5">{desc.title}</p>
                          <p className="text-on-surface-variant">
                            {formatDateTimePt(r.createdAt)} · {formatKz(r.amountKz)}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border shrink-0 ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>

                      {r.status === "rejected" && r.rejectionReason && (
                        <p className="text-error bg-error/10 rounded-sm px-2.5 py-2">
                          Motivo: {r.rejectionReason}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-outline-variant/60">
                        {r.receiptStoragePath ? (
                          <button
                            type="button"
                            onClick={() => void handleOpenStorageReceipt(r)}
                            className="inline-flex items-center gap-1 px-3 min-h-[44px] rounded-sm border border-outline-variant bg-surface font-medium text-primary"
                          >
                            <Icon icon={Eye} size={14} />
                            <span>Ver anexo</span>
                          </button>
                        ) : safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 min-h-[44px] rounded-sm border border-outline-variant bg-surface font-medium text-primary"
                          >
                            <Icon icon={ExternalLink} size={14} />
                            <span>Ver</span>
                          </a>
                        ) : null}

                        {r.status === "pending" && (
                          <button
                            type="button"
                            onClick={() => setCancelingRequest(r)}
                            className="px-3 min-h-[44px] rounded-sm border border-error/30 bg-surface font-medium text-error"
                          >
                            Cancelar pedido
                          </button>
                        )}

                        {r.status === "rejected" && (
                          <button
                            type="button"
                            onClick={() => handleResubmitRejected(r)}
                            className="inline-flex items-center gap-1 px-3 min-h-[44px] rounded-sm bg-primary text-primary-foreground font-medium"
                          >
                            <Icon icon={RotateCcw} size={13} />
                            <span>Corrigir e reenviar</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Diálogo acessível de cancelamento de pedido pendente */}
      <ConfirmDialog
        open={Boolean(cancelingRequest)}
        title="Cancelar pedido pendente"
        description={
          cancelingRequest
            ? `Tens a certeza que queres cancelar o pedido ${cancelingRequest.paymentRef} (${formatKz(cancelingRequest.amountKz)})?`
            : ""
        }
        confirmLabel="Sim, cancelar pedido"
        cancelLabel="Manter pedido"
        variant="danger"
        onConfirm={() => void handleConfirmCancelRequest()}
        onCancel={() => setCancelingRequest(null)}
      />
    </div>
  );
}
