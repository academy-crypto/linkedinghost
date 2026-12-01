import { useEffect, useMemo, useRef, useState } from "react";
import {
  CreditCard,
  Star,
  Eye,
  UploadCloud,
  Info,
  Zap,
  Shield,
  Download,
  FileText,
  Lock,
  Building,
  User,
  Sparkles,
  Check,
  CheckCircle2,
  X,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { EmptyState } from "./components/ui";
import { refreshWorkspaceQuota } from "./lib/authService";
import { useToast } from "./components/ToastProvider";
import Icon from "./components/Icon";
import ConfirmDialog from "./components/ConfirmDialog";
import { describeBillingPlan } from "./components/admin/adminTypes";
import {
  getPlanPrice,
  generatePaymentRef,
  formatKz,
  PLANS,
  PAYMENT_METHODS,
  PLAN_TIERS,
  type BillingRequest,
  type PaymentMethod,
  type PlanTier,
} from "@ghost/domain";

/**
 * Ecrã "Planos & Subscrição Executiva" (Billing & Upgrade)
 * Design System: Editorial Instrument
 * Suporta planos em Kwanzas (KZ), recargas de tokens, instruções bancárias angolanas e histórico fiscal.
 */

interface TokenBooster {
  id: "mini" | "pro" | "master";
  name: string;
  tokensLabel: string;
  priceKz: number;
  description: string;
  popular?: boolean;
}

const TOKEN_BOOSTERS: TokenBooster[] = [
  {
    id: "mini",
    name: "Pack Mini",
    tokensLabel: "+25.000 tokens",
    priceKz: 4_900,
    description: "Ideal para ~15 posts aprofundados ou 2 artigos de liderança de pensamento.",
  },
  {
    id: "pro",
    name: "Pack Pro",
    tokensLabel: "+75.000 tokens",
    priceKz: 9_900,
    description: "Potência ideal para semanas intensivas de social selling e prospeção C-Level.",
    popular: true,
  },
  {
    id: "master",
    name: "Pack Master",
    tokensLabel: "+200.000 tokens",
    priceKz: 19_900,
    description: "Volume máximo para transcrições em lote e relatórios executivos omni-canal.",
  },
];

const PAYMENT_INSTRUCTIONS: Record<PaymentMethod, { title: string; details: string; badge: string }> = {
  transferencia: {
    title: "Transferência Bancária (IBAN)",
    details: "IBAN: AO06.0000.9926.8878.1416.8 · Banco: BIC · Beneficiário: Ghost Profile — Faturação",
    badge: "BIC Angola",
  },
  multicaixa_express: {
    title: "Multicaixa Express",
    details: "Envia o montante para o terminal associado ao número 951 387 893 no aplicativo Multicaixa Express.",
    badge: "Instantâneo",
  },
  unitel_money: {
    title: "UNITEL Money",
    details: "Transfere o valor para a carteira móvel UNITEL Money: 942 479 552 (Ghost Profile Oficial).",
    badge: "Carteira Móvel",
  },
  referencia: {
    title: "Pagamento por Referência Bancária",
    details: "Entidade: 00142 · A referência única é gerada automaticamente no momento da submissão do pedido.",
    badge: "Rede Multicaixa",
  },
};

export default function BillingPage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const setPage = useAppStore((s) => s.setPage);
  const toast = useToast();

  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [selectedPlan, setSelectedPlan] = useState<PlanTier>("silver");
  const [selectedBoosterId, setSelectedBoosterId] = useState<TokenBooster["id"] | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("transferencia");
  const [receiptUrl, setReceiptUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [requests, setRequests] = useState<BillingRequest[]>([]);
  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [activePlan, setActivePlan] = useState<PlanTier>("free");
  const [loadingBalance, setLoadingBalance] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [confirmSuspendOpen, setConfirmSuspendOpen] = useState(false);

  const checkoutRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      const raw =
        localStorage.getItem("gp:selected-plan") ?? sessionStorage.getItem("gp:selected-plan");
      if (
        raw === "bronze" ||
        raw === "silver" ||
        raw === "gold" ||
        raw === "platinum"
      ) {
        setSelectedPlan(raw);
        localStorage.removeItem("gp:selected-plan");
        sessionStorage.removeItem("gp:selected-plan");
      }
    } catch {
      // ignora ambientes sem storage
    }
  }, []);

  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    setLoadingBalance(true);

    void Promise.all([
      store.listBillingRequests(ws.id),
      store.getCreditBalance(ws.id),
      store.getActivePlan(ws.id),
    ])
      .then(([all, balance, plan]) => {
        if (cancelled) return;
        setRequests(all);
        setCreditBalance(balance);
        setActivePlan(plan);
      })
      .catch(() => {
        if (!cancelled) {
          toast.error("Erro ao carregar histórico de pedidos.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingBalance(false);
        }
      });

    void refreshWorkspaceQuota(ws.id);

    return () => {
      cancelled = true;
    };
  }, [ws?.id, store]);

  const sortedRequests = useMemo(
    () => [...requests].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [requests],
  );
  const latestRequest = sortedRequests[0] ?? null;
  const latestApprovedRequest = useMemo(
    () => sortedRequests.find((r) => r.status === "approved") ?? null,
    [sortedRequests],
  );

  if (!ws) return <EmptyState message="Escolhe uma conta para veres o plano e os créditos." />;

  const selectedBooster = TOKEN_BOOSTERS.find((b) => b.id === selectedBoosterId) ?? null;
  const planPrice =
    selectedPlan === "free"
      ? 0
      : cycle === "annual"
        ? PLANS[selectedPlan].totalAnnualKz
        : getPlanPrice(selectedPlan, "monthly");
  const boosterPrice = selectedBooster?.priceKz ?? 0;
  const totalAmountKz = planPrice + boosterPrice;
  const canCheckout = selectedPlan !== "free" || selectedBooster !== null;
  const isUnlimitedCredits = activePlan === "platinum" || creditBalance >= 999_000;

  const handleSelectBooster = (boosterId: TokenBooster["id"]) => {
    setSelectedBoosterId((prev) => {
      const next = prev === boosterId ? null : boosterId;
      if (next !== null) {
        setTimeout(() => {
          if (checkoutRef.current && typeof checkoutRef.current.scrollIntoView === "function") {
            checkoutRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        }, 0);
      }
      return next;
    });
  };

  const handleExportJson = () => {
    if (requests.length === 0) return;
    const payload = {
      workspaceId: ws.id,
      workspaceName: ws.name,
      exportedAt: new Date().toISOString(),
      totalRequests: requests.length,
      requests: sortedRequests,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ghost-profile-faturacao-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(`${requests.length} registo(s) de faturação exportado(s) em JSON.`);
  };

  const handleSubmit = async () => {
    if (!ws) return;
    if (!canCheckout) return;

    setLoading(true);
    try {
      const paymentRef = generatePaymentRef();
      const boosterNote = selectedBooster
        ? `Booster: ${selectedBooster.name} (${selectedBooster.tokensLabel}, ${formatKz(selectedBooster.priceKz)})`
        : "";
      const combinedNotes = [boosterNote, notes.trim()].filter(Boolean).join(" · ") || undefined;

      const req = await store.createBillingRequest({
        workspaceId: ws.id,
        plan: selectedPlan,
        billingCycle: cycle,
        paymentMethod,
        paymentRef,
        amountKz: totalAmountKz,
        receiptUrl: receiptUrl.trim() || undefined,
        notes: combinedNotes,
      });

      setRequests((prev) => [...prev, req]);
      setSelectedBoosterId(null);
      setReceiptUrl("");
      setNotes("");
      toast.success(`Pedido submetido com sucesso! Ref: ${req.paymentRef}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao criar pedido.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-10 pb-12">
      {/* TOP SYSTEM BAR */}
      <section className="border-b border-outline-variant pb-6 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <h1 className="text-3xl font-serif font-medium text-on-surface tracking-tight">
            Planos &amp; Subscrição Executiva
          </h1>
          <p className="mt-2 text-sm text-on-surface-variant max-w-2xl leading-relaxed font-sans">
            Capacidade editorial, assistência de escrita e social CRM para líderes, fundadores e equipas executivas.
          </p>
        </div>

        {/* Telemetria de Segurança & Gateways */}
        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-md bg-surface-container border border-outline-variant">
            <span className="w-2 h-2 rounded-full bg-success" />
            <span className="font-mono text-xs text-on-surface">Pagamento seguro</span>
            <span className="text-on-surface-variant font-mono">·</span>
            <span className="font-mono text-xs text-on-surface-variant flex items-center gap-1">
              <Icon icon={Lock} size={12} className="text-success" />
              Pagamentos Locais &amp; IBAN Seguro
            </span>
          </div>
        </div>
      </section>

      {/* HEADER CONTROLS & BILLING SWITCHER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-lg bg-surface-container border border-outline-variant">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-md bg-surface-container-low border border-outline-variant flex items-center justify-center text-primary">
            <Icon icon={Zap} size={15} />
          </div>
          <span className="font-mono text-xs uppercase tracking-wider text-on-surface font-semibold">
            Ciclo de Faturação da Organização
          </span>
        </div>

        {/* Segmented Control */}
        <div className="flex items-center gap-1 p-1 rounded-md bg-surface-container-low border border-outline-variant self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setCycle("monthly")}
            aria-pressed={cycle === "monthly"}
            className={`px-4 py-2 rounded-sm text-xs font-medium transition-colors ${
              cycle === "monthly"
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            Faturação Mensal
          </button>
          <button
            type="button"
            onClick={() => setCycle("annual")}
            aria-pressed={cycle === "annual"}
            className={`px-4 py-2 rounded-sm text-xs font-medium transition-colors flex items-center gap-2 ${
              cycle === "annual"
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span>Faturação Anual</span>
            <span
              className={`text-xs font-mono uppercase px-1.5 py-0.5 rounded border ${
                cycle === "annual"
                  ? "bg-primary-foreground/15 text-primary-foreground border-primary-foreground/25"
                  : "bg-surface-container text-on-surface-variant border-outline-variant"
              }`}
            >
              -20% OFF
            </span>
          </button>
        </div>
      </div>

      {/* PRICING GRID (EXECUTIVE PLANS) */}
      <section aria-labelledby="billing-plans-heading">
        <h2 id="billing-plans-heading" className="sr-only">
          Planos disponíveis
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-5 items-stretch">
        {PLAN_TIERS.map((tier) => {
          const plan = PLANS[tier];
          const isSelected = tier === selectedPlan;
          const isHero = plan.popular;
          const price = getPlanPrice(tier, cycle);

          return (
            <div
              key={tier}
              className={`rounded-lg p-5 flex flex-col justify-between transition-colors relative bg-surface-container ${
                isSelected
                  ? "border-2 border-primary"
                  : isHero
                    ? "border-2 border-secondary"
                    : "border border-outline-variant hover:border-outline"
              }`}
            >
              {/* Badge Popular / Hero */}
              {isHero && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-secondary text-secondary-foreground px-3 py-0.5 rounded-full font-mono text-xs font-semibold uppercase tracking-wider flex items-center gap-1 whitespace-nowrap">
                  <Icon icon={Star} size={11} className="fill-current" />
                  <span>Escolha dos Fundadores</span>
                </div>
              )}

              <div className="space-y-4">
                <div className="flex items-center justify-between pt-1 gap-2">
                  <div>
                    <h3 className="font-serif text-lg font-semibold text-on-surface">{plan.label}</h3>
                    <p className="text-xs text-on-surface-variant mt-0.5 leading-snug">{plan.description}</p>
                  </div>
                  <div
                    className={`w-8 h-8 rounded-md flex items-center justify-center text-xs shrink-0 border ${
                      isHero
                        ? "bg-secondary/10 text-secondary border-secondary/25"
                        : "bg-surface-container-low text-on-surface-variant border-outline-variant"
                    }`}
                  >
                    <Icon icon={tier === "free" ? User : tier === "platinum" ? Building : Sparkles} size={16} />
                  </div>
                </div>

                {/* Preço em Kwanzas */}
                <div className="py-2.5 border-y border-outline-variant -mx-5 px-5 bg-surface-container-low">
                  <div className="flex items-baseline gap-1">
                    <span className="font-mono text-2xl font-semibold tracking-tight text-on-surface tabular-nums">
                      {formatKz(price)}
                    </span>
                  </div>
                  <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant block mt-0.5">
                    {cycle === "annual" ? "por mês (anual faturado hoje)" : "por mês"}
                  </span>
                </div>

                {/* Lista de Features */}
                <div className="space-y-2 pt-1">
                  <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant block font-semibold">
                    Incluído no plano:
                  </span>
                  <ul className="space-y-2 text-xs text-on-surface">
                    {plan.features.map((f, i) => (
                      <li key={i} className="flex items-start gap-2 leading-relaxed">
                        <Icon
                          icon={Check}
                          size={13}
                          className={`shrink-0 mt-0.5 stroke-[2.5] ${isHero ? "text-primary" : "text-success"}`}
                        />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Ação de Seleção */}
              <div className="mt-6 pt-3 border-t border-outline-variant">
                <button
                  type="button"
                  onClick={() => setSelectedPlan(tier)}
                  aria-pressed={isSelected}
                  className={`w-full py-2.5 px-3 rounded-md font-mono text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                    isSelected
                      ? "bg-primary text-primary-foreground"
                      : isHero
                        ? "bg-secondary hover:bg-secondary/90 text-secondary-foreground"
                        : "bg-surface-container-low hover:bg-surface-container-high text-on-surface border border-outline-variant"
                  }`}
                >
                  {isSelected ? (
                    <>
                      <Icon icon={Check} size={14} className="stroke-[2.5]" />
                      <span>Plano Selecionado</span>
                    </>
                  ) : (
                    <span>{plan.cta}</span>
                  )}
                </button>
              </div>
            </div>
          );
        })}
        </div>
      </section>

      {/* RECARGA IMEDIATA DE TOKENS & QUOTA (ADD-ONS) */}
      <section className="p-6 rounded-lg bg-surface-container border border-outline-variant space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Icon icon={Sparkles} size={18} className="text-primary" />
              <h2 className="font-serif text-xl font-medium text-on-surface">
                Recarga Imediata de Tokens &amp; Quota
              </h2>
            </div>
            <p className="text-xs text-on-surface-variant mt-1">
              Expande a tua capacidade computacional instantaneamente sem alterar a estrutura do teu plano base.
            </p>
          </div>
          <span className="font-mono text-xs text-on-surface-variant bg-surface-container-low px-3 py-1.5 rounded-md border border-outline-variant shrink-0">
            Validade: Acumulável · Não expira no fim do ciclo
          </span>
        </div>

        {/* Quota Progress Bar */}
        <div className="p-4 rounded-md bg-surface-container-low space-y-2">
          <div className="flex flex-wrap items-center justify-between font-mono text-xs gap-2">
            <span className="text-on-surface flex items-center gap-2 tabular-nums">
              <span className="w-2 h-2 rounded-full bg-primary" />
              Quota Mensal Vigente: <strong className="text-primary">{(ws?.aiQuotaUsedTokens ?? 0).toLocaleString()}</strong> / {(ws?.aiQuotaMonthlyTokens ?? 100000).toLocaleString()} tokens
            </span>
            <span className="text-on-surface-variant font-medium flex items-center gap-2 tabular-nums">
              <span>
                Saldo IA:{" "}
                <strong className="text-on-surface">
                  {loadingBalance ? (
                    <span className="inline-block text-on-surface-variant">A carregar...</span>
                  ) : isUnlimitedCredits ? (
                    "Ilimitado"
                  ) : (
                    `${creditBalance} créditos`
                  )}
                </strong>
              </span>
              <span className="text-outline">·</span>
              <span className="text-success font-semibold">
                {Math.min(100, Math.round(((ws?.aiQuotaUsedTokens ?? 0) / (ws?.aiQuotaMonthlyTokens ?? 100000)) * 100))}% consumido
              </span>
            </span>
          </div>
          <div className="w-full h-2 bg-surface-container-high rounded-full overflow-hidden flex">
            <div
              className="h-full bg-primary rounded-full transition-all duration-300"
              style={{
                width: `${Math.min(100, Math.round(((ws?.aiQuotaUsedTokens ?? 0) / (ws?.aiQuotaMonthlyTokens ?? 100000)) * 100))}%`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-xs font-mono text-on-surface-variant pt-1 tabular-nums">
            <span>Renovação automática no início do próximo ciclo</span>
            <span>Resta: {Math.max(0, (ws?.aiQuotaMonthlyTokens ?? 100000) - (ws?.aiQuotaUsedTokens ?? 0)).toLocaleString()} tokens</span>
          </div>
        </div>

        {/* Booster Options Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
          {TOKEN_BOOSTERS.map((booster) => {
            const isBoosterSelected = selectedBoosterId === booster.id;
            return (
              <div
                key={booster.id}
                data-testid={`booster-card-${booster.id}`}
                className={`p-4 rounded-md bg-surface-container-low relative flex flex-col justify-between transition-colors ${
                  isBoosterSelected
                    ? "ring-2 ring-primary"
                    : booster.popular
                      ? "ring-1 ring-primary/40"
                      : ""
                }`}
              >
                {booster.popular && (
                  <span className="absolute -top-2.5 right-3 bg-primary text-primary-foreground text-xs font-mono uppercase px-2 py-0.5 rounded font-semibold">
                    Mais Popular
                  </span>
                )}
                <div>
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-mono text-xs uppercase font-semibold ${
                        booster.popular || isBoosterSelected ? "text-primary" : "text-on-surface-variant"
                      }`}
                    >
                      {booster.name}
                    </span>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums ${
                        booster.popular || isBoosterSelected ? "text-primary" : "text-on-surface"
                      }`}
                    >
                      {formatKz(booster.priceKz)}
                    </span>
                  </div>
                  <h3 className="font-serif text-base text-on-surface font-semibold mt-2 tabular-nums">
                    {booster.tokensLabel}
                  </h3>
                  <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                    {booster.description}
                  </p>
                </div>
                <button
                  type="button"
                  aria-pressed={isBoosterSelected}
                  onClick={() => handleSelectBooster(booster.id)}
                  className={`mt-4 w-full py-2 px-3 rounded-md font-mono text-xs transition-colors flex items-center justify-center gap-1.5 ${
                    isBoosterSelected
                      ? "bg-primary text-primary-foreground font-semibold"
                      : booster.popular
                        ? "bg-primary hover:bg-primary-active text-primary-foreground font-semibold"
                        : "bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant"
                  }`}
                >
                  {isBoosterSelected ? (
                    <>
                      <Icon icon={Check} size={14} className="stroke-[2.5]" />
                      <span>Booster Selecionado</span>
                    </>
                  ) : (
                    <>
                      {booster.popular && <Icon icon={Zap} size={14} />}
                      <span>Selecionar Booster</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* CHECKOUT & CONFIRMAÇÃO DE PEDIDO */}
      {canCheckout && (
        <section
          ref={checkoutRef}
          data-testid="billing-checkout-section"
          className="bg-surface-container border border-outline-variant rounded-lg p-6 lg:p-7 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-outline-variant pb-4">
            <div>
              <h2 className="font-serif text-xl font-medium text-on-surface">
                {selectedPlan !== "free" && selectedBooster
                  ? `Confirmar Pedido — Plano ${PLANS[selectedPlan].label} + ${selectedBooster.name}`
                  : selectedBooster
                    ? `Confirmar Pedido — Recarga ${selectedBooster.name} (${selectedBooster.tokensLabel})`
                    : `Confirmar Pedido — Plano ${PLANS[selectedPlan].label}`}
              </h2>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Total a liquidar:{" "}
                <strong className="text-on-surface font-mono tabular-nums">{formatKz(totalAmountKz)}</strong>
                {selectedPlan !== "free" && (
                  <span> ({cycle === "annual" ? "Compromisso Anual" : "Mensal"})</span>
                )}
                {selectedPlan !== "free" && selectedBooster && (
                  <span className="font-mono">
                    {" "}
                    · Plano {formatKz(planPrice)} + {selectedBooster.name} {formatKz(boosterPrice)}
                  </span>
                )}
              </p>
            </div>
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant bg-surface-container-low px-3 py-1 rounded-md border border-outline-variant shrink-0">
              Pagamento Angolano em Kwanzas
            </span>
          </div>

          {selectedBooster && (
            <div className="flex items-center justify-between gap-3 rounded-md bg-primary/10 border border-primary/25 px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-on-surface">
                <Icon icon={Zap} size={14} className="text-primary shrink-0" />
                <span>
                  Recarga incluída:{" "}
                  <strong className="font-semibold">
                    {selectedBooster.name} ({selectedBooster.tokensLabel})
                  </strong>{" "}
                  — <span className="font-mono tabular-nums">{formatKz(selectedBooster.priceKz)}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBoosterId(null)}
                aria-label="Remover booster selecionado"
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-mono text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
              >
                <Icon icon={X} size={12} />
                <span>Remover</span>
              </button>
            </div>
          )}

          <div className="space-y-5">
            {/* Método de Pagamento */}
            <div>
              <label
                htmlFor="billing-method-select"
                className="mb-1.5 block text-xs font-mono uppercase tracking-wider text-on-surface-variant"
              >
                Método de Pagamento
              </label>
              <select
                id="billing-method-select"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                aria-label="Método de pagamento"
                data-testid="billing-method"
                className="w-full bg-surface border border-outline-variant rounded-md px-3.5 py-2 text-sm font-mono text-on-surface focus:border-primary transition-colors"
              >
                {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHODS[m]}
                  </option>
                ))}
              </select>
            </div>

            {/* Caixa de Instruções Bancárias */}
            <div className="flex items-start gap-3.5 rounded-md bg-surface-container-low p-4">
              <div className="w-8 h-8 rounded-md bg-surface-container border border-outline-variant flex items-center justify-center text-primary shrink-0 mt-0.5">
                <Icon icon={Info} size={16} />
              </div>
              <div className="text-xs space-y-1">
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-on-surface">{PAYMENT_INSTRUCTIONS[paymentMethod].title}</p>
                  <span className="font-mono text-xs uppercase px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant border border-outline-variant">
                    {PAYMENT_INSTRUCTIONS[paymentMethod].badge}
                  </span>
                </div>
                <p className="text-on-surface-variant font-mono leading-relaxed">
                  {PAYMENT_INSTRUCTIONS[paymentMethod].details}
                </p>
              </div>
            </div>

            {/* Comprovativo e Notas */}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="receipt-url-input"
                  className="mb-1.5 block text-xs font-mono uppercase tracking-wider text-on-surface-variant"
                >
                  Comprovativo de Pagamento (URL ou Identificador)
                </label>
                <div className="relative">
                  <input
                    id="receipt-url-input"
                    value={receiptUrl}
                    onChange={(e) => setReceiptUrl(e.target.value)}
                    placeholder="https://... ou caminho do comprovativo"
                    aria-label="Comprovativo de pagamento"
                    className="w-full bg-surface border border-outline-variant rounded-md px-3.5 py-2 text-sm font-mono text-on-surface placeholder:text-outline focus:border-primary transition-colors pr-10"
                  />
                  <span className="absolute right-3.5 top-2.5 text-on-surface-variant pointer-events-none">
                    <Icon icon={UploadCloud} size={16} />
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="billing-notes-input"
                  className="mb-1.5 block text-xs font-mono uppercase tracking-wider text-on-surface-variant"
                >
                  Observações do Pedido (Opcional)
                </label>
                <input
                  id="billing-notes-input"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex: Titular da conta de envio ou código da operação"
                  aria-label="Notas do pedido"
                  data-testid="billing-notes"
                  className="w-full bg-surface border border-outline-variant rounded-md px-3.5 py-2 text-sm font-mono text-on-surface placeholder:text-outline focus:border-primary transition-colors"
                />
              </div>
            </div>

            {/* Botão de Envio & Confirmação */}
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={loading}
              data-testid="billing-submit"
              className="w-full py-3 px-4 bg-primary hover:bg-primary-active disabled:opacity-50 text-primary-foreground font-semibold rounded-md text-xs font-mono transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Icon icon={CheckCircle2} size={16} className={loading ? "animate-spin" : ""} />
              <span>
                {loading
                  ? "A processar submissão..."
                  : `Enviar Comprovativo & Ativar Pedido (${formatKz(totalAmountKz)})`}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* ESTADO DA SUBSCRIÇÃO & HISTÓRICO DE PEDIDOS */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Estado Real do Plano & Último Pedido (4 cols) */}
        <div className="lg:col-span-4 p-6 rounded-lg bg-surface-container border border-outline-variant flex flex-col justify-between space-y-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-lg font-medium text-on-surface">Estado da Subscrição</h2>
              <span
                className={`px-2 py-0.5 rounded font-mono text-xs font-semibold border ${
                  latestApprovedRequest
                    ? "bg-success/10 text-success border-success/25"
                    : latestRequest?.status === "pending"
                      ? "bg-warning/10 text-warning border-warning/25"
                      : "bg-surface-container-low text-on-surface-variant border-outline-variant"
                }`}
              >
                {latestApprovedRequest
                  ? `PLANO ${PLANS[latestApprovedRequest.plan].label.toUpperCase()}`
                  : latestRequest?.status === "pending"
                    ? "PENDENTE"
                    : "GRATUITO"}
              </span>
            </div>
            <p className="text-xs text-on-surface-variant mt-1">
              Situação atual do workspace e último pedido de faturação
            </p>

            {/* Real Subscription / Latest Request Summary */}
            <div className="mt-5 p-4 rounded-md bg-surface-container-low space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-on-surface">
                  <Icon icon={CreditCard} size={16} className="text-primary shrink-0" />
                  <span className="font-mono text-xs font-semibold">
                    {latestRequest
                      ? PAYMENT_METHODS[latestRequest.paymentMethod]
                      : "Sem método registado"}
                  </span>
                </div>
                {latestRequest && (
                  <span
                    className={`font-mono text-xs font-medium ${
                      latestRequest.status === "approved"
                        ? "text-success"
                        : latestRequest.status === "rejected"
                          ? "text-error"
                          : "text-warning"
                    }`}
                  >
                    {latestRequest.status === "approved"
                      ? "Aprovado"
                      : latestRequest.status === "rejected"
                        ? "Rejeitado"
                        : "Pendente"}
                  </span>
                )}
              </div>

              {latestRequest ? (
                <>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs font-mono border-t border-outline-variant pt-3">
                    <div>
                      <dt className="text-on-surface-variant uppercase">Último pedido</dt>
                      <dd className="text-on-surface font-medium truncate">
                        {describeBillingPlan(latestRequest).title}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-on-surface-variant uppercase">Valor</dt>
                      <dd className="text-on-surface font-medium tabular-nums">
                        {formatKz(latestRequest.amountKz)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-on-surface-variant uppercase">Referência</dt>
                      <dd className="text-on-surface truncate tabular-nums">{latestRequest.paymentRef}</dd>
                    </div>
                    <div>
                      <dt className="text-on-surface-variant uppercase">Data</dt>
                      <dd className="text-on-surface tabular-nums">
                        {new Date(latestRequest.createdAt).toLocaleDateString("pt-PT")}
                      </dd>
                    </div>
                  </dl>
                  {latestRequest.status === "rejected" && (
                    <div
                      role="alert"
                      className="rounded-sm border border-error/30 bg-error/10 px-3 py-2 text-xs text-error space-y-0.5"
                    >
                      <p className="font-semibold">Motivo da rejeição ({latestRequest.paymentRef})</p>
                      <p className="text-on-surface">
                        {latestRequest.rejectionReason?.trim() || "Não especificado pela equipa de faturação."}
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-on-surface-variant leading-relaxed border-t border-outline-variant pt-3">
                  Ainda não submeteste nenhum pedido de subscrição ou recarga. Seleciona um plano ou booster acima para gerar uma referência de pagamento.
                </p>
              )}
            </div>

            {/* Dados Fiscais */}
            <div className="mt-4 p-3.5 rounded-md bg-surface-container-low space-y-1 text-xs">
              <div className="flex items-center gap-1.5 text-on-surface font-medium">
                <Icon icon={FileText} size={14} className="text-primary" />
                <span>Dados de Faturação Corporativa</span>
              </div>
              <p className="font-mono text-xs text-on-surface-variant leading-relaxed pt-1">
                Organização: {ws.name}<br />
                Persona: {ws.persona} · Mercado: Angola (KZ)
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <button
              type="button"
              onClick={() => {
                if (!canCheckout) {
                  setSelectedPlan("silver");
                }
                setTimeout(() => {
                  if (checkoutRef.current && typeof checkoutRef.current.scrollIntoView === "function") {
                    checkoutRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
                  }
                }, 0);
              }}
              className="w-full py-2.5 px-3 rounded-md bg-surface-container-low hover:bg-surface-container-high text-on-surface font-mono text-xs border border-outline-variant transition-colors flex items-center justify-center gap-2"
            >
              <Icon icon={CreditCard} size={14} />
              <span>Ir para Formulário de Pagamento</span>
            </button>
          </div>
        </div>

        {/* Right: Histórico de Subscrições (8 cols) */}
        <div className="lg:col-span-8 p-6 rounded-lg bg-surface-container border border-outline-variant flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-outline-variant gap-4">
              <div>
                <h2 className="font-serif text-lg font-medium text-on-surface">
                  Histórico de Faturação &amp; Pedidos ({requests.length})
                </h2>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  Subscrições e comprovativos submetidos à validação
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportJson}
                disabled={requests.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-on-surface disabled:opacity-40 font-mono text-xs transition-colors shrink-0"
              >
                <Icon icon={Download} size={14} />
                <span>Exportar JSON</span>
              </button>
            </div>

            {/* Invoices Table */}
            <div className="overflow-x-auto mt-2">
              {requests.length === 0 ? (
                <div className="py-12 text-center text-xs text-on-surface-variant font-mono">
                  Nenhum pedido de subscrição efetuado ainda.
                </div>
              ) : (
                <table className="w-full min-w-[600px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-outline-variant font-mono text-xs text-on-surface-variant uppercase tracking-wider">
                      <th className="py-3 px-2 font-normal">Data / Ref</th>
                      <th className="py-3 px-3 font-normal">Plano &amp; Método</th>
                      <th className="py-3 px-2 font-normal">Valor</th>
                      <th className="py-3 px-2 font-normal">Estado</th>
                      <th className="py-3 px-2 font-normal text-right">Comprovativo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant text-xs">
                    {requests.map((r) => {
                      const planDesc = describeBillingPlan(r);
                      return (
                      <tr key={r.id} className="hover:bg-surface-container-low/60 transition-colors group">
                        <td className="py-3 px-2 font-mono whitespace-nowrap tabular-nums">
                          <span className="text-on-surface block">
                            {new Date(r.createdAt).toLocaleDateString("pt-PT")}
                          </span>
                          <span className="text-xs text-on-surface-variant">{r.paymentRef}</span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-medium text-on-surface block">
                            {planDesc.title}
                            {planDesc.cycleLabel === "Anual" && (
                              <span className="ml-1.5 rounded bg-success/10 px-1.5 py-0.5 text-xs font-mono text-success">
                                Anual
                              </span>
                            )}
                          </span>
                          <span className="text-xs text-on-surface-variant">
                            {PAYMENT_METHODS[r.paymentMethod]}
                            {r.notes && ` · "${r.notes}"`}
                          </span>
                        </td>
                        <td className="py-3 px-2 font-mono font-semibold text-on-surface whitespace-nowrap tabular-nums">
                          {formatKz(r.amountKz)}
                        </td>
                        <td className="py-3 px-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-medium border ${
                              r.status === "approved"
                                ? "bg-success/10 text-success border-success/25"
                                : r.status === "rejected"
                                  ? "bg-error/10 text-error border-error/25"
                                  : "bg-warning/10 text-warning border-warning/25"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                r.status === "approved"
                                  ? "bg-success"
                                  : r.status === "rejected"
                                    ? "bg-error"
                                    : "bg-warning"
                              }`}
                            />
                            {r.status === "approved"
                              ? "Aprovado"
                              : r.status === "rejected"
                                ? "Rejeitado"
                                : "Pendente"}
                          </span>
                          {r.status === "rejected" && r.rejectionReason && (
                            <p className="mt-1 text-xs text-error max-w-[240px]">
                              Motivo: {r.rejectionReason}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-2 text-right">
                          {r.receiptUrl ? (
                            <a
                              href={r.receiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
                            >
                              <Icon icon={Eye} size={13} /> Ver
                            </a>
                          ) : (
                            <span className="text-on-surface-variant font-mono text-xs">—</span>
                          )}
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-outline-variant flex items-center justify-between text-xs font-mono text-on-surface-variant tabular-nums">
            <span>{requests.length} transações registradas</span>
            <span className="flex items-center gap-1 text-on-surface-variant">
              <Icon icon={Shield} size={13} className="text-success" />
              Validação bancária auditável
            </span>
          </div>
        </div>
      </section>

      {/* SAFEGUARD DE GOVERNANÇA NO RODAPÉ */}
      <section className="p-5 rounded-lg bg-surface-container border border-outline-variant flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-9 h-9 rounded-md bg-surface-container-low border border-outline-variant flex items-center justify-center text-primary shrink-0">
            <Icon icon={Shield} size={18} />
          </div>
          <div>
            <p className="text-xs font-semibold text-on-surface">Controlo Total de Governança Editorial</p>
            <p className="text-xs text-on-surface-variant mt-0.5">
              Os teus dados editoriais, rascunhos de liderança e audiências são propriedade estrita da tua organização.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setConfirmSuspendOpen(true)}
          className="font-mono text-xs text-on-surface-variant hover:text-on-surface transition-colors underline underline-offset-4 shrink-0"
        >
          Suspender plano temporariamente ou suporte fiscal
        </button>
      </section>
      <ConfirmDialog
        open={confirmSuspendOpen}
        title="Suspender plano ou contactar suporte fiscal?"
        description="A suspensão de planos e os pedidos fiscais são tratados pela equipa de suporte. Queres abrir a página de Suporte Ghost Profile?"
        variant="warning"
        confirmLabel="Abrir página de Suporte"
        cancelLabel="Cancelar"
        onConfirm={() => {
          setConfirmSuspendOpen(false);
          setPage("suporte");
          toast.info("Encaminhado para o Suporte Ghost Profile.");
        }}
        onCancel={() => setConfirmSuspendOpen(false)}
      />
    </div>
  );
}
