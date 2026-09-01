import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { Button, Card, CardHeader, EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import { getPlanPrice, generatePaymentRef, formatKz, PLANS, PAYMENT_METHODS, PLAN_TIERS, type BillingRequest, type PaymentMethod, type PlanTier } from "@ghost/domain";

/**
 * Billing — planos em KZ e pedido de upgrade (adaptado de sindicate_Linkedin).
 * O utilizador escolhe um plano pago, método de pagamento e submete um pedido
 * (status pending). O painel admin aprova/rejeita.
 */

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
          className={`rounded px-3 py-1.5 text-sm ${cycle === "monthly" ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}
        >
          Mensal
        </button>
        <button
          onClick={() => setCycle("annual")}
          aria-pressed={cycle === "annual"}
          className={`rounded px-3 py-1.5 text-sm ${cycle === "annual" ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}
        >
          Anual (desconto)
        </button>
      </div>

      {/* Grelha de planos */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {PLAN_TIERS.map((tier) => {
          const plan = PLANS[tier];
          return (
            <Card key={tier} className={`relative ${tier === selectedPlan ? "ring-2 ring-brand" : ""}`}>
              {plan.popular && (
                <span className="absolute -top-2 right-2 rounded bg-brand px-2 py-0.5 text-xs font-semibold text-white">
                  Popular
                </span>
              )}
              <CardHeader className="mb-1 text-sm">{plan.label}</CardHeader>
              <p className="text-2xl font-bold text-slate-900">{formatKz(getPlanPrice(tier, cycle))}</p>
              <p className="text-xs text-slate-400">{cycle === "annual" ? `por mês · total ${formatKz(plan.totalAnnualKz)}/ano` : "por mês"}</p>
              <ul className="my-3 space-y-1 text-xs text-slate-600">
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
            className="w-full rounded border px-3 py-1.5 text-sm"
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
            className="w-full rounded border px-3 py-1.5 text-sm"
          />
        </div>
        <Button onClick={() => void handleSubmit()} disabled={loading || selectedPlan === "free"} className="mt-3" data-testid="billing-submit">
          {loading ? "A criar..." : `Submeter pedido (${formatKz(getPlanPrice(selectedPlan, cycle))})`}
        </Button>
        {selectedPlan === "free" && (
          <p className="mt-2 text-xs text-slate-400">O plano gratuito não requer pagamento.</p>
        )}
        {message && <p className="mt-2 rounded border bg-slate-50 px-3 py-2 text-sm text-slate-700">{message}</p>}
      </Card>

      {/* Histórico de pedidos */}
      <Card>
        <CardHeader>Os teus pedidos ({requests.length})</CardHeader>
        {requests.length === 0 ? (
          <EmptyState message="Nenhum pedido ainda. Escolhe um plano acima." icon="💳" />
        ) : (
          <ul className="divide-y">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-800">{PLANS[r.plan].label} · {formatKz(r.amountKz)}</div>
                  <div className="text-xs text-slate-400">
                    {r.paymentRef} · {PAYMENT_METHODS[r.paymentMethod]} · {r.billingCycle}
                  </div>
                </div>
                <StatusBadge
                  status={r.status}
                  label={r.status === "approved" ? "Aprovado" : r.status === "rejected" ? "Rejeitado" : "Pendente"}
                  colorMap={{
                    pending: "bg-amber-100 text-amber-800",
                    approved: "bg-emerald-100 text-emerald-800",
                    rejected: "bg-red-100 text-red-800",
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
