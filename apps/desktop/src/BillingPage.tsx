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
      {/* TOP SYSTEM BAR & BREADCRUMB */}
      <section className="border-b border-[#2e2b27] pb-6 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <div className="flex items-center gap-2 mb-2 font-mono text-[11px] tracking-wider uppercase text-[#cf7a5e] font-medium">
            <span>Conta &amp; Governança</span>
            <span className="text-[#38342e]">/</span>
            <span className="text-[#a09d96]">Faturação &amp; Subscrição</span>
          </div>

          <h1 className="text-3xl lg:text-4xl font-serif font-semibold text-[#f5f1eb] tracking-tight">
            Planos &amp; Subscrição Executiva
          </h1>
          <p className="mt-2 text-sm text-[#a09d96] max-w-2xl leading-relaxed font-sans">
            Potência ilimitada de inteligência editorial, agentes de ghostwriting e social CRM para líderes, fundadores e decisores corporativos de alto valor.
          </p>
        </div>

        {/* Telemetria de Segurança & Gateways */}
        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1c1b19] border border-[#2e2b27] shadow-sm">
            <span className="w-2 h-2 rounded-full bg-[#77d7ca] animate-pulse" />
            <span className="font-mono text-xs text-[#ded9d2]">Pagamento seguro</span>
            <span className="text-[#38342e] font-mono">·</span>
            <span className="font-mono text-xs text-[#a09d96] flex items-center gap-1">
              <Icon icon={Lock} size={12} className="text-[#77d7ca]" />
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
          className={`flex items-center gap-3 border p-4 rounded-xl text-sm ${toast.ok
            ? "border-[#77d7ca]/40 bg-[#77d7ca]/10 text-[#77d7ca]"
            : "border-[#cf7a5e]/50 bg-[#cf7a5e]/10 text-[#ffb59d]"
            }`}
        >
          <Icon icon={toast.ok ? CheckCircle : XCircle} size={18} />
          <span className="font-medium">{toast.message}</span>
        </div>
      )}

      {/* HEADER CONTROLS & BILLING SWITCHER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-[#1c1b19]/60 border border-[#2e2b27]">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-[#cf7a5e]/20 border border-[#cf7a5e]/30 flex items-center justify-center text-[#ffb59d]">
            <Icon icon={Zap} size={15} />
          </div>
          <span className="font-mono text-xs uppercase tracking-wider text-[#ded9d2] font-semibold">
            Ciclo de Faturação da Organização
          </span>
        </div>

        {/* Segmented Control */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#141311] border border-[#2e2b27] self-start sm:self-auto shadow-inner">
          <button
            onClick={() => setCycle("monthly")}
            aria-pressed={cycle === "monthly"}
            className={`px-4 py-2 rounded-lg text-xs font-medium transition-all ${cycle === "monthly"
              ? "bg-[#cf7a5e] text-[#141311] font-semibold shadow"
              : "text-[#a09d96] hover:text-white"
              }`}
          >
            Faturação Mensal
          </button>
          <button
            onClick={() => setCycle("annual")}
            aria-pressed={cycle === "annual"}
            className={`px-4 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 ${cycle === "annual"
              ? "bg-[#cf7a5e] text-[#141311] font-semibold shadow"
              : "text-[#a09d96] hover:text-white"
              }`}
          >
            <span>Faturação Anual</span>
            <span className="bg-[#141311]/40 text-white text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-full border border-white/20">
              -20% OFF
            </span>
          </button>
        </div>
      </div>

      {/* PRICING GRID (BENTO EXECUTIVE CARDS) */}
      <section className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-5 items-stretch">
        {PLAN_TIERS.map((tier) => {
          const plan = PLANS[tier];
          const isSelected = tier === selectedPlan;
          const isHero = plan.popular;
          const price = getPlanPrice(tier, cycle);

          return (
            <div
              key={tier}
              className={`rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 relative ${isHero
                ? "bg-[#1c1b19] border-2 border-[#cf7a5e] shadow-xl shadow-[#cf7a5e]/10 -translate-y-1"
                : isSelected
                  ? "bg-[#1c1b19] border-2 border-[#77d7ca] shadow-lg"
                  : "bg-[#1c1b19]/80 border border-[#2e2b27] hover:border-[#38342e]"
                }`}
            >
              {/* Badge Popular / Hero */}
              {isHero && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-gradient-to-r from-[#cf7a5e] to-[#e8a55a] text-[#141311] px-3 py-0.5 rounded-full font-mono text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 shadow-md whitespace-nowrap">
                  <Icon icon={Star} size={11} className="fill-current" />
                  <span>Escolha dos Fundadores</span>
                </div>
              )}

              <div className="space-y-4">
                <div className="flex items-center justify-between pt-1">
                  <div>
                    <h3 className="font-serif text-lg font-bold text-white">{plan.label}</h3>
                    <p className="text-[11px] text-[#8e897f] mt-0.5 leading-snug">{plan.description}</p>
                  </div>
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs shrink-0 border ${isHero
                      ? "bg-[#cf7a5e]/20 text-[#ffb59d] border-[#cf7a5e]/40"
                      : "bg-[#211f1d] text-[#8e897f] border-[#2e2b27]"
                      }`}
                  >
                    <Icon icon={tier === "free" ? User : tier === "platinum" ? Building : Sparkles} size={16} />
                  </div>
                </div>

                {/* Preço em Kwanzas */}
                <div className="py-2.5 border-y border-[#2e2b27] -mx-5 px-5 bg-[#181715]/40">
                  <div className="flex items-baseline gap-1">
                    <span className="font-mono text-2xl font-bold tracking-tight text-white">
                      {formatKz(price)}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#8e897f] block mt-0.5">
                    {cycle === "annual" ? "por mês (anual faturado hoje)" : "por mês"}
                  </span>
                </div>

                {/* Lista de Features */}
                <div className="space-y-2 pt-1">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#8e897f] block font-semibold">
                    Incluído no plano:
                  </span>
                  <ul className="space-y-2 text-xs text-[#ded9d2]">
                    {plan.features.map((f, i) => (
                      <li key={i} className="flex items-start gap-2 leading-relaxed">
                        <Icon
                          icon={Check}
                          size={13}
                          className={`shrink-0 mt-0.5 stroke-[2.5] ${isHero ? "text-[#cf7a5e]" : "text-[#77d7ca]"}`}
                        />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Ação de Seleção */}
              <div className="mt-6 pt-3 border-t border-[#2e2b27]/70">
                <button
                  onClick={() => setSelectedPlan(tier)}
                  aria-pressed={isSelected}
                  className={`w-full py-2.5 px-3 rounded-xl font-mono text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${isSelected
                    ? "bg-[#77d7ca] text-[#141311] shadow-md shadow-[#77d7ca]/20"
                    : isHero
                      ? "bg-[#cf7a5e] hover:bg-[#e58e72] text-[#141311] shadow"
                      : "bg-[#211f1d] hover:bg-[#2b2a28] text-white border border-[#2e2b27]"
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
      <section className="p-6 rounded-2xl bg-[#1c1b19]/90 border border-[#2e2b27] space-y-6 shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Icon icon={Sparkles} size={18} className="text-[#cf7a5e]" />
              <h2 className="font-serif text-xl font-semibold text-white">
                Recarga Imediata de Tokens &amp; Quota
              </h2>
            </div>
            <p className="text-xs text-[#8e897f] mt-1">
              Expande a tua capacidade computacional instantaneamente sem alterar a estrutura do teu plano base.
            </p>
          </div>
          <span className="font-mono text-xs text-[#8e897f] bg-[#181715] px-3 py-1.5 rounded-lg border border-[#2e2b27] shrink-0">
            Validade: Acumulável · Não expira no fim do ciclo
          </span>
        </div>

        {/* Quota Progress Bar */}
        <div className="p-4 rounded-xl bg-[#181715] border border-[#2e2b27] space-y-2">
          <div className="flex flex-wrap items-center justify-between font-mono text-xs gap-2">
            <span className="text-white flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#cf7a5e] animate-ping" />
              Quota Mensal Vigente: <strong className="text-[#cf7a5e]">{(ws?.aiQuotaUsedTokens ?? 0).toLocaleString()}</strong> / {(ws?.aiQuotaMonthlyTokens ?? 100000).toLocaleString()} tokens
            </span>
            <span className="text-[#77d7ca] font-semibold flex items-center gap-2">
              <span>
                Saldo IA:{" "}
                <strong className="text-white">
                  {loadingBalance ? (
                    <span className="inline-block animate-pulse text-[#a09d96]">A carregar...</span>
                  ) : (
                    `${creditBalance} créditos`
                  )}
                </strong>
              </span>
              <span className="text-[#38342e]">·</span>
              <span>
                {Math.min(100, Math.round(((ws?.aiQuotaUsedTokens ?? 0) / (ws?.aiQuotaMonthlyTokens ?? 100000)) * 100))}% consumido
              </span>
            </span>
          </div>
          <div className="w-full h-2.5 bg-[#211f1d] rounded-full overflow-hidden flex">
            <div
              className="h-full bg-gradient-to-r from-[#77d7ca] to-[#cf7a5e] rounded-full transition-all duration-500"
              style={{
                width: `${Math.min(100, Math.round(((ws?.aiQuotaUsedTokens ?? 0) / (ws?.aiQuotaMonthlyTokens ?? 100000)) * 100))}%`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-[#8e897f] pt-1">
            <span>Renovação automática no início do próximo ciclo</span>
            <span>Resta: {Math.max(0, (ws?.aiQuotaMonthlyTokens ?? 100000) - (ws?.aiQuotaUsedTokens ?? 0)).toLocaleString()} tokens</span>
          </div>
        </div>

        {/* Booster Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
          {/* Booster 1 */}
          <div className="p-4 rounded-xl bg-[#181715] border border-[#2e2b27] hover:border-[#38342e] transition-all flex flex-col justify-between group">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] text-[#8e897f] uppercase font-semibold">Pack Mini</span>
                <span className="font-mono text-xs text-white font-bold">{formatKz(4_900)}</span>
              </div>
              <h4 className="font-serif text-base text-white font-semibold mt-2 group-hover:text-[#cf7a5e] transition-colors">
                +25.000 tokens
              </h4>
              <p className="text-xs text-[#8e897f] mt-1 leading-relaxed">
                Ideal para ~15 posts aprofundados ou 2 artigos de liderança de pensamento.
              </p>
            </div>
            <button
              onClick={() => showToast("Adiciona este pacote no formulário abaixo ao submeteres o teu comprovativo.", true)}
              className="mt-4 w-full py-2 px-3 rounded-lg bg-[#211f1d] hover:bg-[#2b2a28] text-white font-mono text-xs border border-[#2e2b27] transition-colors flex items-center justify-center gap-1.5"
            >
              <span>Selecionar Booster</span>
            </button>
          </div>

          {/* Booster 2 (Popular) */}
          <div className="p-4 rounded-xl bg-[#181715] border border-[#cf7a5e]/50 relative flex flex-col justify-between shadow-md shadow-[#cf7a5e]/5 group">
            <span className="absolute -top-2.5 right-3 bg-[#cf7a5e]/20 text-[#ffb59d] text-[9px] font-mono uppercase px-2 py-0.5 rounded-full border border-[#cf7a5e]/30 font-bold">
              Mais Popular
            </span>
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] text-[#cf7a5e] uppercase font-semibold">Pack Pro</span>
                <span className="font-mono text-xs text-[#cf7a5e] font-bold">{formatKz(9_900)}</span>
              </div>
              <h4 className="font-serif text-base text-white font-semibold mt-2 group-hover:text-[#cf7a5e] transition-colors">
                +75.000 tokens
              </h4>
              <p className="text-xs text-[#a09d96] mt-1 leading-relaxed">
                Potência ideal para semanas intensivas de social selling e prospeção C-Level.
              </p>
            </div>
            <button
              onClick={() => showToast("Adiciona este pacote no formulário abaixo ao submeteres o teu comprovativo.", true)}
              className="mt-4 w-full py-2 px-3 rounded-lg bg-[#cf7a5e] hover:bg-[#e58e72] text-[#141311] font-mono text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 shadow-sm"
            >
              <Icon icon={Zap} size={14} />
              <span>Selecionar Booster</span>
            </button>
          </div>

          {/* Booster 3 */}
          <div className="p-4 rounded-xl bg-[#181715] border border-[#2e2b27] hover:border-[#38342e] transition-all flex flex-col justify-between group">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] text-[#8e897f] uppercase font-semibold">Pack Master</span>
                <span className="font-mono text-xs text-white font-bold">{formatKz(19_900)}</span>
              </div>
              <h4 className="font-serif text-base text-white font-semibold mt-2 group-hover:text-[#cf7a5e] transition-colors">
                +200.000 tokens
              </h4>
              <p className="text-xs text-[#8e897f] mt-1 leading-relaxed">
                Volume máximo para transcrições em lote e relatórios executivos omni-canal.
              </p>
            </div>
            <button
              onClick={() => showToast("Adiciona este pacote no formulário abaixo ao submeteres o teu comprovativo.", true)}
              className="mt-4 w-full py-2 px-3 rounded-lg bg-[#211f1d] hover:bg-[#2b2a28] text-white font-mono text-xs border border-[#2e2b27] transition-colors flex items-center justify-center gap-1.5"
            >
              <span>Selecionar Booster</span>
            </button>
          </div>
        </div>
      </section>

      {/* CHECKOUT & CONFIRMAÇÃO DE PEDIDO */}
      {selectedPlan !== "free" && (
        <section className="bg-[#1c1b19] border border-[#2e2b27] rounded-2xl p-6 lg:p-7 shadow-xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#2e2b27] pb-4">
            <div>
              <h3 className="font-serif text-xl font-semibold text-white">
                Confirmar Pedido — Plano {PLANS[selectedPlan].label}
              </h3>
              <p className="text-xs text-[#8e897f] mt-0.5">
                Total a liquidar: <strong className="text-white font-mono">{formatKz(getPlanPrice(selectedPlan, cycle))}</strong> ({cycle === "annual" ? "Compromisso Anual" : "Mensal"})
              </p>
            </div>
            <span className="font-mono text-xs uppercase tracking-wider text-[#cf7a5e] bg-[#cf7a5e]/10 px-3 py-1 rounded-lg border border-[#cf7a5e]/20">
              Pagamento Angolano em Kwanzas
            </span>
          </div>

          <div className="space-y-5">
            {/* Método de Pagamento */}
            <div>
              <label
                htmlFor="billing-method-select"
                className="mb-1.5 block text-xs font-mono uppercase tracking-wider text-[#a09d96]"
              >
                Método de Pagamento
              </label>
              <select
                id="billing-method-select"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                aria-label="Método de pagamento"
                data-testid="billing-method"
                className="w-full bg-[#181715] border border-[#2e2b27] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-[#cf7a5e] transition-colors"
              >
                {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHODS[m]}
                  </option>
                ))}
              </select>
            </div>

            {/* Caixa de Instruções Bancárias */}
            <div className="flex items-start gap-3.5 rounded-xl bg-[#181715] p-4 border border-[#2e2b27]">
              <div className="w-8 h-8 rounded-lg bg-[#cf7a5e]/20 border border-[#cf7a5e]/30 flex items-center justify-center text-[#ffb59d] shrink-0 mt-0.5">
                <Icon icon={Info} size={16} />
              </div>
              <div className="text-xs space-y-1">
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-white">{PAYMENT_INSTRUCTIONS[paymentMethod].title}</p>
                  <span className="font-mono text-[9px] uppercase px-1.5 py-0.2 rounded bg-[#211f1d] text-[#77d7ca] border border-[#2e2b27]">
                    {PAYMENT_INSTRUCTIONS[paymentMethod].badge}
                  </span>
                </div>
                <p className="text-[#a09d96] font-mono leading-relaxed">
                  {PAYMENT_INSTRUCTIONS[paymentMethod].details}
                </p>
              </div>
            </div>

            {/* Comprovativo e Notas */}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="receipt-url-input"
                  className="mb-1.5 block text-xs font-mono uppercase tracking-wider text-[#a09d96]"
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
                    className="w-full bg-[#181715] border border-[#2e2b27] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-[#cf7a5e] transition-colors pr-10"
                  />
                  <span className="absolute right-3.5 top-2.5 text-[#8e897f] pointer-events-none">
                    <Icon icon={UploadCloud} size={16} />
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="billing-notes-input"
                  className="mb-1.5 block text-xs font-mono uppercase tracking-wider text-[#a09d96]"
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
                  className="w-full bg-[#181715] border border-[#2e2b27] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-[#cf7a5e] transition-colors"
                />
              </div>
            </div>

            {/* Botão de Envio & Confirmação */}
            <button
              onClick={() => void handleSubmit()}
              disabled={loading}
              data-testid="billing-submit"
              className="w-full py-3.5 px-4 bg-[#cf7a5e] hover:bg-[#e58e72] disabled:opacity-50 text-[#141311] font-semibold rounded-xl text-xs font-mono transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#cf7a5e]/20 cursor-pointer"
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
        <div className="lg:col-span-4 p-6 rounded-2xl bg-[#1c1b19]/90 border border-[#2e2b27] flex flex-col justify-between space-y-6 shadow-md">
          <div>
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg font-semibold text-white">Método Ativo</h3>
              <span className="px-2 py-0.5 rounded bg-[#77d7ca]/15 text-[#77d7ca] font-mono text-[10px] font-bold border border-[#77d7ca]/30">
                PREDEFINIDO
              </span>
            </div>
            <p className="text-xs text-[#8e897f] mt-1">Cobranças e conciliação bancária</p>

            {/* Graphic Card Simulation */}
            <div className="mt-5 p-5 rounded-2xl bg-gradient-to-br from-[#211f1d] via-[#1c1b19] to-[#141311] border border-[#2e2b27] relative overflow-hidden shadow-lg">
              <div className="absolute -right-6 -bottom-6 w-24 h-24 bg-[#cf7a5e]/10 rounded-full blur-xl pointer-events-none" />
              <div className="flex items-center justify-between mb-6">
                <Icon icon={CreditCard} size={22} className="text-[#a09d96]" />
                <span className="font-bold tracking-wider text-white font-mono text-xs">MULTICAIXA / BIC</span>
              </div>
              <div className="space-y-1">
                <div className="font-mono text-white tracking-widest text-sm">
                  •••• •••• •••• 4242
                </div>
                <div className="flex items-center justify-between pt-2 text-[10px] font-mono text-[#8e897f]">
                  <div>
                    <span className="block text-[8px] uppercase tracking-wider text-[#706b62]">TITULAR</span>
                    <span className="text-[#ded9d2] font-medium">{ws.name}</span>
                  </div>
                  <div>
                    <span className="block text-[8px] uppercase tracking-wider text-[#706b62]">STATUS</span>
                    <span className="text-[#77d7ca] font-medium">ATIVO</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Dados Fiscais */}
            <div className="mt-4 p-3.5 rounded-xl bg-[#181715] border border-[#2e2b27] space-y-1 text-xs">
              <div className="flex items-center gap-1.5 text-white font-medium">
                <Icon icon={FileText} size={14} className="text-[#77d7ca]" />
                <span>Dados de Faturação Corporativa</span>
              </div>
              <p className="font-mono text-[11px] text-[#8e897f] leading-relaxed pt-1">
                Organização: {ws.name}<br />
                Persona: {ws.persona} · Mercado: Angola (KZ)
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <button
              onClick={() => showToast("Os dados de pagamento podem ser atualizados nos métodos bancários.", true)}
              className="w-full py-2.5 px-3 rounded-xl bg-[#211f1d] hover:bg-[#2b2a28] text-white font-mono text-xs border border-[#2e2b27] transition-colors flex items-center justify-center gap-2"
            >
              <Icon icon={CreditCard} size={14} />
              <span>Instruções de Pagamento</span>
            </button>
          </div>
        </div>

        {/* Right: Histórico de Subscrições (8 cols) */}
        <div className="lg:col-span-8 p-6 rounded-2xl bg-[#1c1b19]/90 border border-[#2e2b27] flex flex-col justify-between space-y-4 shadow-md">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[#2e2b27]">
              <div>
                <h3 className="font-serif text-lg font-semibold text-white">
                  Histórico de Faturação &amp; Pedidos ({requests.length})
                </h3>
                <p className="text-xs text-[#8e897f] mt-0.5">
                  Subscrições e comprovativos submetidos à validação
                </p>
              </div>
              <button
                onClick={() => showToast("Relatório de faturas em processamento.", true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#181715] border border-[#2e2b27] text-[#a09d96] hover:text-white font-mono text-xs transition-colors"
              >
                <Icon icon={Download} size={14} />
                <span>Exportar</span>
              </button>
            </div>

            {/* Invoices Table */}
            <div className="overflow-x-auto mt-2">
              {requests.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#8e897f] font-mono">
                  Nenhum pedido de subscrição efetuado ainda.
                </div>
              ) : (
                <table className="w-full min-w-[600px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#2e2b27] font-mono text-[11px] text-[#8e897f] uppercase tracking-wider">
                      <th className="py-3 px-2 font-normal">Data / Ref</th>
                      <th className="py-3 px-3 font-normal">Plano &amp; Método</th>
                      <th className="py-3 px-2 font-normal">Valor</th>
                      <th className="py-3 px-2 font-normal">Estado</th>
                      <th className="py-3 px-2 font-normal text-right">Comprovativo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2e2b27]/60 text-xs">
                    {requests.map((r) => (
                      <tr key={r.id} className="hover:bg-[#181715]/50 transition-colors group">
                        <td className="py-3 px-2 font-mono whitespace-nowrap">
                          <span className="text-white block">
                            {new Date(r.createdAt).toLocaleDateString()}
                          </span>
                          <span className="text-[10px] text-[#8e897f]">{r.paymentRef}</span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-medium text-white block">
                            Plano {PLANS[r.plan].label}
                            {r.billingCycle === "annual" && (
                              <span className="ml-1.5 rounded bg-[#77d7ca]/20 px-1 py-0.2 text-[9px] font-mono text-[#77d7ca]">
                                Anual
                              </span>
                            )}
                          </span>
                          <span className="text-[11px] text-[#8e897f]">
                            {PAYMENT_METHODS[r.paymentMethod]}
                            {r.notes && ` · "${r.notes}"`}
                          </span>
                        </td>
                        <td className="py-3 px-2 font-mono font-semibold text-white whitespace-nowrap">
                          {formatKz(r.amountKz)}
                        </td>
                        <td className="py-3 px-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-medium border ${r.status === "approved"
                              ? "bg-[#77d7ca]/15 text-[#77d7ca] border-[#77d7ca]/30"
                              : r.status === "rejected"
                                ? "bg-[#cf7a5e]/15 text-[#ffb59d] border-[#cf7a5e]/30"
                                : "bg-[#e8a55a]/15 text-[#e8a55a] border-[#e8a55a]/30"
                              }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${r.status === "approved"
                                ? "bg-[#77d7ca]"
                                : r.status === "rejected"
                                  ? "bg-[#cf7a5e]"
                                  : "bg-[#e8a55a]"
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
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#cf7a5e] hover:underline"
                            >
                              <Icon icon={Eye} size={13} /> Ver
                            </a>
                          ) : (
                            <span className="text-[#706b62] font-mono text-[11px]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-[#2e2b27] flex items-center justify-between text-[11px] font-mono text-[#8e897f]">
            <span>{requests.length} transações registradas</span>
            <span className="flex items-center gap-1 text-[#a09d96]">
              <Icon icon={Shield} size={13} className="text-[#77d7ca]" />
              Validação bancária auditável
            </span>
          </div>
        </div>
      </section>

      {/* SAFEGUARD DE GOVERNANÇA NO RODAPÉ */}
      <section className="p-5 rounded-2xl bg-[#181715] border border-[#2e2b27] flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-9 h-9 rounded-xl bg-[#211f1d] border border-[#2e2b27] flex items-center justify-center text-[#cf7a5e] shrink-0">
            <Icon icon={Shield} size={18} />
          </div>
          <div>
            <p className="text-xs font-semibold text-white">Controlo Total de Governança Editorial</p>
            <p className="text-[11px] text-[#8e897f] mt-0.5">
              Os teus dados editoriais, rascunhos de liderança e audiências são propriedade estrita da tua organização.
            </p>
          </div>
        </div>

        <button
          onClick={() => setConfirmSuspendOpen(true)}
          className="font-mono text-xs text-[#a09d96] hover:text-[#ffb59d] transition-colors underline underline-offset-4 shrink-0"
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
