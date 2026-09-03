import { useEffect, useState } from "react";
import { ClipboardList } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { Button, Card, CardHeader, EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import Icon from "./components/Icon";
import { formatKz, PLANS, PAYMENT_METHODS, type BillingRequest, type PaymentStatus } from "@ghost/domain";

/**
 * Painel Admin — validação de pedidos de upgrade.
 * Lista os pedidos pending e permite aprovar/rejeitar cada um.
 */

export default function AdminPage() {
  const appState = useAppStore();
  const [requests, setRequests] = useState<BillingRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | PaymentStatus>("all");

  const load = async () => {
    setLoading(true);
    const all = await appState.store.listBillingRequests();
    setRequests(all);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const decide = async (id: string, status: PaymentStatus) => {
    await appState.store.updateBillingRequestStatus(id, status, appState.user?.id ?? null);
    void load();
  };

  const visible = filter === "all" ? requests : requests.filter((r) => r.status === filter);
  const pending = requests.filter((r) => r.status === "pending").length;
  const approved = requests.filter((r) => r.status === "approved").length;

  if (loading) return <LoadingState message="A carregar pedidos..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Painel Admin"
        subtitle="Validação de subscrições — aprova ou rejeita os pedidos de upgrade pendentes."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="mb-1 text-sm text-on-surface-variant">Pendentes</CardHeader>
          <p className="font-mono text-2xl font-bold text-primary">{pending}</p>
        </Card>
        <Card>
          <CardHeader className="mb-1 text-sm text-on-surface-variant">Aprovados</CardHeader>
          <p className="font-mono text-2xl font-bold text-secondary">{approved}</p>
        </Card>
        <Card>
          <CardHeader className="mb-1 text-sm text-on-surface-variant">Total</CardHeader>
          <p className="font-mono text-2xl font-bold text-on-surface">{requests.length}</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-1">
        {(["all", "pending", "approved", "rejected"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            aria-pressed={filter === s}
            className={`px-3 py-1.5 text-sm ${filter === s ? "bg-primary text-primary-foreground" : "text-on-surface-variant hover:bg-surface-container"}`}
          >
            {s === "all" ? "Todos" : s.charAt(0).toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader>Pedidos ({visible.length})</CardHeader>
        {visible.length === 0 ? (
          <EmptyState message="Nenhum pedido neste estado." icon={<Icon icon={ClipboardList} />} />
        ) : (
          <ul className="divide-y">
            {visible.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-on-surface">
                    {PLANS[r.plan].label} · {formatKz(r.amountKz)}
                  </div>
                  <div className="text-xs text-on-surface-variant">
                    {r.paymentRef} · {PAYMENT_METHODS[r.paymentMethod]} · {r.billingCycle} · {r.workspaceId.slice(0, 8)}
                    {r.notes && <span className="ml-2">“{r.notes}”</span>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusBadge
                    status={r.status}
                    label={r.status === "approved" ? "Aprovado" : r.status === "rejected" ? "Rejeitado" : "Pendente"}
                    colorMap={{
                      pending: "bg-primary text-primary-foreground",
                      approved: "bg-secondary text-secondary-foreground",
                      rejected: "bg-[#3a2f0a] text-[#e4c56a]",
                    }}
                  />
                  {r.status === "pending" && (
                    <>
                      <Button variant="cta" onClick={() => void decide(r.id, "approved")} aria-label={`Aprovar pedido ${r.paymentRef}`}>
                        Aprovar
                      </Button>
                      <Button variant="danger" onClick={() => void decide(r.id, "rejected")} aria-label={`Rejeitar pedido ${r.paymentRef}`}>
                        Rejeitar
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
