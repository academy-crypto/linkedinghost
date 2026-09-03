import { useEffect, useState } from "react";
import { CreditCard, Star, CheckCircle, XCircle, Eye, UploadCloud, Info } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { Button, Card, CardHeader, EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import Icon from "./components/Icon";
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
 * Billing & Checkout — Planos em KZ e submissão com comprovativo de pagamento.
 * Suporta instruções bancárias angolanas e anexação de comprovativo.
 */

const FIELD_CLASS =
  "w-full border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none";

const PAYMENT_INSTRUCTIONS: Record<PaymentMethod, { title: string; details: string }> = {
  transferencia: {
    title: "Transferência Bancária (IBAN)",
    details: "IBAN: AO06.0040.0000.8972.1234.5019.2 · Banco: BAI · Beneficiário: GHOST PROFILE LDA",
  },
  multicaixa_express: {
    title: "Multicaixa Express",
    details: "Envia o pagamento para o número 923 456 789 no aplicativo Multicaixa Express.",
  },
  unitel_money: {
    title: "UNITEL Money",
    details: "Envia o valor para a carteira UNITEL Money: 923 456 789 (Ghost Profile).",
  },
  referencia: {
    title: "Pagamento por Referência Bancária",
    details: "Entidade: 00142 · A referência única é gerada automaticamente ao submeter o pedido.",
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
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ message: string; ok: boolean } | null>(null);

  const showToast = (message: string, ok: boolean) => {
    setToast({ message, ok });
    setTimeout(() => setToast(null), 4000);
  };

  const loadRequests = async () => {
    if (!ws) return;
    try {
      const all = await appState.store.listBillingRequests(ws.id);
      setRequests(all);
    } catch {
      showToast("Erro ao carregar histórico de pedidos.", false);
    }
  };

  useEffect(() => {
    void loadRequests();
  }, [ws?.id]);

  if (!ws) return <LoadingState message="Sem workspace ativa..." />;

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
    <div className="space-y-6">
      <PageHeader
        title="Billing & Planos"
        subtitle="Planos em Kwanzas para o mercado angolano. Escolhe um plano, efetua o pagamento e anexa o comprovativo."
      />

      {toast && (
        <div
          role="alert"
          aria-live="polite"
          className={`flex items-center gap-2 border px-4 py-3 text-sm ${
            toast.ok
              ? "border-secondary bg-secondary/10 text-secondary"
              : "border-[#b45309] bg-[#3a2f0a] text-[#e4c56a]"
          }`}
        >
          <Icon icon={toast.ok ? CheckCircle : XCircle} size={16} />
          {toast.message}
        </div>
      )}

      {/* Ciclo de faturamento */}
      <div className="flex gap-1">
        <button
          onClick={() => setCycle("monthly")}
          aria-pressed={cycle === "monthly"}
          className={`px-4 py-2 text-sm font-medium transition-colors ${
            cycle === "monthly" ? "bg-primary text-primary-foreground" : "text-on-surface-variant hover:bg-surface-container"
          }`}
        >
          Mensal
        </button>
        <button
          onClick={() => setCycle("annual")}
          aria-pressed={cycle === "annual"}
          className={`px-4 py-2 text-sm font-medium transition-colors ${
            cycle === "annual" ? "bg-primary text-primary-foreground" : "text-on-surface-variant hover:bg-surface-container"
          }`}
        >
          Anual (desconto especial)
        </button>
      </div>

      {/* Grelha de planos */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {PLAN_TIERS.map((tier) => {
          const plan = PLANS[tier];
          const isSelected = tier === selectedPlan;
          return (
            <Card key={tier} className={`relative overflow-visible flex flex-col justify-between ${isSelected ? "ring-2 ring-primary" : ""}`}>
              <div>
                {plan.popular && (
                  <span className="absolute -top-2.5 right-2 z-10 flex items-center gap-1 bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
                    <Icon icon={Star} size={12} />
                    Popular
                  </span>
                )}
                <CardHeader className="mb-1 text-sm">{plan.label}</CardHeader>
                <p className="font-mono text-2xl font-bold text-on-surface">{formatKz(getPlanPrice(tier, cycle))}</p>
                <p className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                  {cycle === "annual" ? `por mês · total ${formatKz(plan.totalAnnualKz)}/ano` : "por mês"}
                </p>
                <ul className="my-3 space-y-1 text-xs text-on-surface-variant">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-1">
                      <span className="text-primary">•</span>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Button
                variant={isSelected ? "primary" : "outline"}
                onClick={() => setSelectedPlan(tier)}
                aria-pressed={isSelected}
                className="w-full mt-4"
              >
                {isSelected ? "Selecionado" : plan.cta}
              </Button>
            </Card>
          );
        })}
      </div>

      {/* Formulário de Checkout */}
      {selectedPlan !== "free" && (
        <Card>
          <CardHeader>Confirmar Pedido — Plano {PLANS[selectedPlan].label} ({formatKz(getPlanPrice(selectedPlan, cycle))})</CardHeader>
          
          <div className="space-y-4">
            {/* Seletor de método de pagamento */}
            <div>
              <label htmlFor="billing-method-select" className="mb-1 block text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                Método de Pagamento
              </label>
              <select
                id="billing-method-select"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                aria-label="Método de pagamento"
                data-testid="billing-method"
                className={FIELD_CLASS}
              >
                {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>{PAYMENT_METHODS[m]}</option>
                ))}
              </select>
            </div>

            {/* Caixa de instruções bancárias */}
            <div className="flex items-start gap-3 rounded bg-surface-container p-3 border border-outline-variant">
              <Icon icon={Info} size={18} className="text-primary shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-on-surface">{PAYMENT_INSTRUCTIONS[paymentMethod].title}</p>
                <p className="text-on-surface-variant mt-0.5">{PAYMENT_INSTRUCTIONS[paymentMethod].details}</p>
              </div>
            </div>

            {/* Comprovativo e notas */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="receipt-url-input" className="mb-1 block text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                  Comprovativo de Pagamento (URL ou Anexo)
                </label>
                <div className="relative">
                  <input
                    id="receipt-url-input"
                    value={receiptUrl}
                    onChange={(e) => setReceiptUrl(e.target.value)}
                    placeholder="https://... ou caminho do comprovativo"
                    aria-label="Comprovativo de pagamento"
                    className={FIELD_CLASS}
                  />
                  <span className="absolute right-3 top-2.5 text-on-surface-variant pointer-events-none">
                    <Icon icon={UploadCloud} size={16} />
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="billing-notes-input" className="mb-1 block text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                  Observações (Opcional)
                </label>
                <input
                  id="billing-notes-input"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex: Nome do titular da conta de envio"
                  aria-label="Notas do pedido"
                  data-testid="billing-notes"
                  className={FIELD_CLASS}
                />
              </div>
            </div>

            <Button
              variant="cta"
              onClick={() => void handleSubmit()}
              disabled={loading}
              data-testid="billing-submit"
            >
              {loading ? "A processar..." : `Enviar Comprovativo & Submeter (${formatKz(getPlanPrice(selectedPlan, cycle))})`}
            </Button>
          </div>
        </Card>
      )}

      {/* Histórico de pedidos */}
      <Card>
        <CardHeader>Histórico de Subscrições ({requests.length})</CardHeader>
        {requests.length === 0 ? (
          <EmptyState message="Nenhum pedido efetuado ainda." icon={<Icon icon={CreditCard} />} />
        ) : (
          <ul className="divide-y">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-on-surface">
                    {PLANS[r.plan].label} · {formatKz(r.amountKz)}
                    {r.billingCycle === "annual" && (
                      <span className="ml-2 rounded bg-secondary/20 px-1.5 py-0.5 text-xs text-secondary">Anual</span>
                    )}
                  </div>
                  <div className="text-xs text-on-surface-variant mt-0.5">
                    Ref: <span className="font-mono">{r.paymentRef}</span> · {PAYMENT_METHODS[r.paymentMethod]}
                    {r.notes && <span className="ml-2 italic">“{r.notes}”</span>}
                  </div>
                  {r.receiptUrl && (
                    <a
                      href={r.receiptUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline"
                    >
                      <Icon icon={Eye} size={12} /> Comprovativo anexado
                    </a>
                  )}
                </div>
                <StatusBadge
                  status={r.status}
                  label={r.status === "approved" ? "Aprovado" : r.status === "rejected" ? "Rejeitado" : "Pendente"}
                  colorMap={{
                    pending: "bg-primary text-primary-foreground",
                    approved: "bg-secondary text-secondary-foreground",
                    rejected: "bg-[#3a2f0a] text-[#e4c56a]",
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
