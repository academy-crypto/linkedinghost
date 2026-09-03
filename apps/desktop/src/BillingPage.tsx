import { useEffect, useState } from "react";
import { CreditCard, Star } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { Button, Card, CardHeader, EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import Icon from "./components/Icon";
import { getPlanPrice, generatePaymentRef, formatKz, PLANS, PAYMENT_METHODS, PLAN_TIERS, type BillingRequest, type PaymentMethod, type PlanTier } from "@ghost/domain";

/**
 * Billing — planos em KZ e pedido de upgrade.
 * O utilizador escolhe um plano pago, método de pagamento e submete um pedido
 * (status pending). O painel admin aprova/rejeita.
 */

const FIELD_CLASS =
  "w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant";

export default function BillingPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [selectedPlan, setSelectedPlan] = useState<PlanTier>("silver");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("transferencia");
  const [notes, setNotes] = useState("");
  const [requests, setRequests] = useState<BillingRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!ws) return;
    appState.store.listBillingRequests(ws.id).then(setRequests);
  }, [ws?.id]);

  if (!ws) return <LoadingState message="Sem workspace ativa..." />;

  const handleSubmit = async () => {
    if (!ws) return;
    setLoading(true);
    setMessage(null);
    try {
      const price = getPlanPrice(selectedPlan, cycle);
      const req = await appState.store.createBillingRequest({
        workspaceId: ws.id,
        plan: selectedPlan,
        billingCycle: cycle,
        paymentMethod,
        paymentRef: generatePaymentRef(),
        amountKz: price,
        notes: notes.trim() || undefined,
      });
      setRequests((prev) => [...prev, req]);
      setMessage(`Pedido criado! Referência: ${req.paymentRef} — aguarda validação no painel admin.`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Falha ao criar pedido");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing & Upgrade"
        subtitle="Planos em Kwanzas para o mercado angolano. Escolhe um plano, método de pagamento e submete o pedido."
      />

      {/* Ciclo de faturamento */}
      <div className="flex gap-1">
        <button
          onClick={() => setCycle("monthly")}
          aria-pressed={cycle === "monthly"}
          className={`px-3 py-1.5 text-sm ${cycle === "monthly" ? "bg-primary text-primary-foreground" : "text-on-surface-variant hover:bg-surface-container"}`}
        >
          Mensal
        </button>
        <button
          onClick={() => setCycle("annual")}
          aria-pressed={cycle === "annual"}
          className={`px-3 py-1.5 text-sm ${cycle === "annual" ? "bg-primary text-primary-foreground" : "text-on-surface-variant hover:bg-surface-container"}`}
        >
          Anual (desconto)
        </button>
      </div>

      {/* Grelha de planos — comparação em linguagem de produto (Geração Standard/Avançada/Prioritária) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {PLAN_TIERS.map((tier) => {
          const plan = PLANS[tier];
          return (
            <Card key={tier} className={`relative overflow-visible ${tier === selectedPlan ? "ring-2 ring-primary" : ""}`}>
              {plan.popular && (
                <span className="absolute -top-2 right-2 z-10 flex items-center gap-1 bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
                  <Icon icon={Star} size={12} />
                  Popular
                </span>
              )}
              <CardHeader className="mb-1 text-sm">{plan.label}</CardHeader>
              <p className="font-mono text-2xl font-bold text-on-surface">{formatKz(getPlanPrice(tier, cycle))}</p>
              <p className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">{cycle === "annual" ? `por mês · total ${formatKz(plan.totalAnnualKz)}/ano` : "por mês"}</p>
              <ul className="my-3 space-y-1 text-xs text-on-surface-variant">
                {plan.features.map((f) => (
                  <li key={f}>• {f}</li>
                ))}
              </ul>
              <Button
                variant={tier === selectedPlan ? "primary" : "outline"}
                onClick={() => setSelectedPlan(tier)}
                aria-pressed={tier === selectedPlan}
                className="w-full"
              >
                {tier === selectedPlan ? "Selecionado" : plan.cta}
              </Button>
            </Card>
          );
        })}
      </div>

      {/* Checkout simulado */}
      <Card>
        <CardHeader>Pedido de upgrade — {PLANS[selectedPlan].label}</CardHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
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
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notas (opcional)"
            aria-label="Notas do pedido"
            data-testid="billing-notes"
            className={FIELD_CLASS}
          />
        </div>
        <Button onClick={() => void handleSubmit()} disabled={loading || selectedPlan === "free"} className="mt-3" data-testid="billing-submit">
          {loading ? "A criar..." : `Submeter pedido (${formatKz(getPlanPrice(selectedPlan, cycle))})`}
        </Button>
        {selectedPlan === "free" && (
          <p className="mt-2 text-xs text-on-surface-variant">O plano gratuito não requer pagamento.</p>
        )}
        {message && <p className="mt-2 border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface">{message}</p>}
      </Card>

      {/* Histórico de pedidos */}
      <Card>
        <CardHeader>Os teus pedidos ({requests.length})</CardHeader>
        {requests.length === 0 ? (
          <EmptyState message="Nenhum pedido ainda. Escolhe um plano acima." icon={<Icon icon={CreditCard} />} />
        ) : (
          <ul className="divide-y">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-on-surface">{PLANS[r.plan].label} · {formatKz(r.amountKz)}</div>
                  <div className="text-xs text-on-surface-variant">
                    {r.paymentRef} · {PAYMENT_METHODS[r.paymentMethod]} · {r.billingCycle}
                  </div>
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
