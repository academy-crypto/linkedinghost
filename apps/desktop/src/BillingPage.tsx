import { useEffect, useState } from "react";
import {
  CreditCard,
  Star,
  CheckCircle,
  XCircle,
  Eye,
  UploadCloud,
  Info,
  Zap,
  Shield,
  Clock,
  ArrowRight,
  Download,
  FileText,
  Lock,
  Building,
  User,
  Sparkles,
  Layers,
  Check,
  Ban,
  CheckCircle2,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { EmptyState, LoadingState } from "./components/ui";
import { refreshWorkspaceQuota } from "./lib/authService";
import Icon from "./components/Icon";
import ConfirmDialog from "./components/ConfirmDialog";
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
 * Design System: Warm Obsidian Editorial (Anthropic Claude style)
 * Suporta planos em Kwanzas (KZ), instruções bancárias angolanas e histórico fiscal.
 */

const PAYMENT_INSTRUCTIONS: Record<PaymentMethod, { title: string; details: string; badge: string }> = {
  transferencia: {
    title: "Transferência Bancária (IBAN)",
    details: "IBAN: AO06.0000.9926.8878.1416.8 · Banco: BIC · Beneficiário: LUCIANO CALUFELE AMÓS",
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
  const appState = useAppStore();
  const ws = appState.workspace;
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [selectedPlan, setSelectedPlan] = useState<PlanTier>("silver");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("transferencia");
  const [receiptUrl, setReceiptUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [requests, setRequests] = useState<BillingRequest[]>([]);
  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [loadingBalance, setLoadingBalance] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ message: string; ok: boolean } | null>(null);
  const [confirmSuspendOpen, setConfirmSuspendOpen] = useState(false);

  const showToast = (message: string, ok: boolean) => {
    setToast({ message, ok });
    setTimeout(() => setToast(null), 4000);
  };

  const loadRequests = async () => {
    if (!ws) return;
    setLoadingBalance(true);
    try {
      const [all, balance] = await Promise.all([
        appState.store.listBillingRequests(ws.id),
        appState.store.getCreditBalance(ws.id),
      ]);
      setRequests(all);
      setCreditBalance(balance);
    } catch {
      showToast("Erro ao carregar histórico de pedidos.", false);
    } finally {
      setLoadingBalance(false);
    }
  };

  useEffect(() => {
    void loadRequests();
    if (ws?.id) void refreshWorkspaceQuota(ws.id);
  }, [ws?.id]);

  if (!ws) return <EmptyState message="Escolhe uma conta para veres o plano e os créditos." />;

  const handleSubmit = async () => {
    if (!ws) return;
    if (selectedPlan === "free") return;

    setLoading(true);
    try {
      const price = getPlanPrice(selectedPlan, cycle);
      const paymentRef = generatePaymentRef();

      const req = await appState.store.createBillingRequest({
        workspaceId: ws.id,
        plan: selectedPlan,
        billingCycle: cycle,
        paymentMethod,
        paymentRef,
        amountKz: price,
        receiptUrl: receiptUrl.trim() || undefined,
        notes: notes.trim() || undefined,
      });

      setRequests((prev) => [...prev, req]);
      setReceiptUrl("");
      setNotes("");
      showToast(`Pedido submetido com sucesso! Ref: ${req.paymentRef}`, true);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Falha ao criar pedido", false);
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

      {/* TOAST NOTIFICATION */}
      {toast && (
        <div
          role="alert"
          aria-live="polite"
          className={`flex items-center gap-3 border p-4 rounded-lg text-sm ${
            toast.ok
              ? "border-success/25 bg-success/10 text-success"
              : "border-error/25 bg-error/10 text-error"
          }`}
        >
          <Icon icon={toast.ok ? CheckCircle : XCircle} size={18} />
          <span className="font-medium">{toast.message}</span>
        </div>
      )}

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
      <section className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-5 items-stretch">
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
          {/* Booster 1 */}
          <div className="p-4 rounded-md bg-surface-container-low border border-outline-variant flex flex-col justify-between group">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-on-surface-variant uppercase font-semibold">Pack Mini</span>
                <span className="font-mono text-xs text-on-surface font-semibold tabular-nums">{formatKz(4_900)}</span>
              </div>
              <h4 className="font-serif text-base text-on-surface font-semibold mt-2 tabular-nums">
                +25.000 tokens
              </h4>
              <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                Ideal para ~15 posts aprofundados ou 2 artigos de liderança de pensamento.
              </p>
            </div>
            <button
              onClick={() => showToast("Adiciona este pacote no formulário abaixo ao submeteres o teu comprovativo.", true)}
              className="mt-4 w-full py-2 px-3 rounded-md bg-surface-container hover:bg-surface-container-high text-on-surface font-mono text-xs border border-outline-variant transition-colors flex items-center justify-center gap-1.5"
            >
              <span>Selecionar Booster</span>
            </button>
          </div>

          {/* Booster 2 (Popular) */}
          <div className="p-4 rounded-md bg-surface-container-low border border-primary/40 relative flex flex-col justify-between group">
            <span className="absolute -top-2.5 right-3 bg-primary text-primary-foreground text-xs font-mono uppercase px-2 py-0.5 rounded font-semibold">
              Mais Popular
            </span>
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-primary uppercase font-semibold">Pack Pro</span>
                <span className="font-mono text-xs text-primary font-semibold tabular-nums">{formatKz(9_900)}</span>
              </div>
              <h4 className="font-serif text-base text-on-surface font-semibold mt-2 tabular-nums">
                +75.000 tokens
              </h4>
              <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                Potência ideal para semanas intensivas de social selling e prospeção C-Level.
              </p>
            </div>
            <button
              onClick={() => showToast("Adiciona este pacote no formulário abaixo ao submeteres o teu comprovativo.", true)}
              className="mt-4 w-full py-2 px-3 rounded-md bg-primary hover:bg-primary-active text-primary-foreground font-mono text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
            >
              <Icon icon={Zap} size={14} />
              <span>Selecionar Booster</span>
            </button>
          </div>

          {/* Booster 3 */}
          <div className="p-4 rounded-md bg-surface-container-low border border-outline-variant flex flex-col justify-between group">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-on-surface-variant uppercase font-semibold">Pack Master</span>
                <span className="font-mono text-xs text-on-surface font-semibold tabular-nums">{formatKz(19_900)}</span>
              </div>
              <h4 className="font-serif text-base text-on-surface font-semibold mt-2 tabular-nums">
                +200.000 tokens
              </h4>
              <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                Volume máximo para transcrições em lote e relatórios executivos omni-canal.
              </p>
            </div>
            <button
              onClick={() => showToast("Adiciona este pacote no formulário abaixo ao submeteres o teu comprovativo.", true)}
              className="mt-4 w-full py-2 px-3 rounded-md bg-surface-container hover:bg-surface-container-high text-on-surface font-mono text-xs border border-outline-variant transition-colors flex items-center justify-center gap-1.5"
            >
              <span>Selecionar Booster</span>
            </button>
          </div>
        </div>
      </section>

      {/* CHECKOUT & CONFIRMAÇÃO DE PEDIDO */}
      {selectedPlan !== "free" && (
        <section className="bg-surface-container border border-outline-variant rounded-lg p-6 lg:p-7 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-outline-variant pb-4">
            <div>
              <h3 className="font-serif text-xl font-medium text-on-surface">
                Confirmar Pedido — Plano {PLANS[selectedPlan].label}
              </h3>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Total a liquidar: <strong className="text-on-surface font-mono tabular-nums">{formatKz(getPlanPrice(selectedPlan, cycle))}</strong> ({cycle === "annual" ? "Compromisso Anual" : "Mensal"})
              </p>
            </div>
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant bg-surface-container-low px-3 py-1 rounded-md border border-outline-variant">
              Pagamento Angolano em Kwanzas
            </span>
          </div>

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
              onClick={() => void handleSubmit()}
              disabled={loading}
              data-testid="billing-submit"
              className="w-full py-3 px-4 bg-primary hover:bg-primary-active disabled:opacity-50 text-primary-foreground font-semibold rounded-md text-xs font-mono transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Icon icon={CheckCircle2} size={16} className={loading ? "animate-spin" : ""} />
              <span>
                {loading
                  ? "A processar submissão..."
                  : `Enviar Comprovativo & Ativar Pedido (${formatKz(getPlanPrice(selectedPlan, cycle))})`}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* MÉTODO ATIVO & HISTÓRICO DE PEDIDOS */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Cartão Virtual & Dados de Faturação (4 cols) */}
        <div className="lg:col-span-4 p-6 rounded-lg bg-surface-container border border-outline-variant flex flex-col justify-between space-y-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-medium text-on-surface">Método Ativo</h3>
              <span className="px-2 py-0.5 rounded bg-success/10 text-success font-mono text-xs font-semibold border border-success/25">
                PREDEFINIDO
              </span>
            </div>
            <p className="text-xs text-on-surface-variant mt-1">Cobranças e conciliação bancária</p>

            {/* Instrument Summary */}
            <div className="mt-5 p-5 rounded-md bg-surface-container-low border border-outline-variant">
              <div className="flex items-center justify-between mb-6">
                <Icon icon={CreditCard} size={22} className="text-on-surface-variant" />
                <span className="font-semibold tracking-wider text-on-surface font-mono text-xs">MULTICAIXA / BIC</span>
              </div>
              <div className="space-y-1">
                <div className="font-mono text-on-surface tracking-widest text-sm tabular-nums">
                  •••• •••• •••• 4242
                </div>
                <div className="flex items-center justify-between pt-2 text-xs font-mono text-on-surface-variant gap-2">
                  <div className="min-w-0">
                    <span className="block text-xs uppercase tracking-wider text-on-surface-variant">TITULAR</span>
                    <span className="text-on-surface font-medium truncate block">{ws.name}</span>
                  </div>
                  <div className="shrink-0">
                    <span className="block text-xs uppercase tracking-wider text-on-surface-variant">STATUS</span>
                    <span className="text-success font-medium">ATIVO</span>
                  </div>
                </div>
              </div>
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
              onClick={() => showToast("Os dados de pagamento podem ser atualizados nos métodos bancários.", true)}
              className="w-full py-2.5 px-3 rounded-md bg-surface-container-low hover:bg-surface-container-high text-on-surface font-mono text-xs border border-outline-variant transition-colors flex items-center justify-center gap-2"
            >
              <Icon icon={CreditCard} size={14} />
              <span>Instruções de Pagamento</span>
            </button>
          </div>
        </div>

        {/* Right: Histórico de Subscrições (8 cols) */}
        <div className="lg:col-span-8 p-6 rounded-lg bg-surface-container border border-outline-variant flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-outline-variant gap-4">
              <div>
                <h3 className="font-serif text-lg font-medium text-on-surface">
                  Histórico de Faturação &amp; Pedidos ({requests.length})
                </h3>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  Subscrições e comprovativos submetidos à validação
                </p>
              </div>
              <button
                onClick={() => showToast("Relatório de faturas em processamento.", true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-on-surface font-mono text-xs transition-colors shrink-0"
              >
                <Icon icon={Download} size={14} />
                <span>Exportar</span>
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
                    {requests.map((r) => (
                      <tr key={r.id} className="hover:bg-surface-container-low/60 transition-colors group">
                        <td className="py-3 px-2 font-mono whitespace-nowrap tabular-nums">
                          <span className="text-on-surface block">
                            {new Date(r.createdAt).toLocaleDateString()}
                          </span>
                          <span className="text-xs text-on-surface-variant">{r.paymentRef}</span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-medium text-on-surface block">
                            Plano {PLANS[r.plan].label}
                            {r.billingCycle === "annual" && (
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
                    ))}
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
          onClick={() => setConfirmSuspendOpen(true)}
          className="font-mono text-xs text-on-surface-variant hover:text-on-surface transition-colors underline underline-offset-4 shrink-0"
        >
          Suspender plano temporariamente ou suporte fiscal
        </button>
      </section>
      <ConfirmDialog
        open={confirmSuspendOpen}
        title="Suspender plano ou obter suporte fiscal?"
        description="O suporte executivo Ghost Profile entrará em contacto contigo para tratar da suspensão ou esclarecimentos fiscais. Confirmas o pedido?"
        variant="warning"
        confirmLabel="Sim, entrar em contacto"
        cancelLabel="Cancelar"
        onConfirm={() => {
          setConfirmSuspendOpen(false);
          showToast("O suporte executivo entrará em contacto.", true);
        }}
        onCancel={() => setConfirmSuspendOpen(false)}
      />
    </div>
  );
}
