import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { suggestNextAction, type NetworkingSuggestion } from "./lib/networkingSuggestions";
import { Card, CardHeader, EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import type { Contact } from "@ghost/domain";

const PHASE_LABEL: Record<Contact["connectionPhase"], string> = {
  observing: "A observar",
  commenting: "A comentar",
  connect_requested: "Convite enviado",
  connected: "Conectado",
  relationship: "Relação",
};

/**
 * Networking (Fase B) — ações sugeridas por contacto com base nas regras
 * determinísticas do approachGuard (RF-4.2). Sem provedor de IA configurado,
 * todas as sugestões são offline e marcadas como tal (honestidade — não se
 * finge IA real).
 */
export default function NetworkingPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ws) return;
    appState.store.listContacts(ws.id).then((list) => {
      setContacts(list);
      setLoading(false);
    });
  }, [ws?.id]);

  if (!ws) return <LoadingState message="Sem conta ativa." />;

  const suggestions: NetworkingSuggestion[] = contacts.map((c) => suggestNextAction(c));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Networking"
        subtitle="Próximas ações por contacto (regras determinísticas — IA não configurada)."
      />

      {loading ? (
        <LoadingState message="A carregar contactos..." />
      ) : contacts.length === 0 ? (
        <Card>
          <EmptyState
            message="Sem contactos ainda. Adiciona-os no ecrã Contactos para veres as ações de networking."
            icon="🤝"
          />
        </Card>
      ) : (
        <Card>
          <CardHeader>Próximas ações ({contacts.length})</CardHeader>
          <ul className="divide-y">
            {suggestions.map((s) => (
              <li key={s.contactId} className="flex items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-medium text-slate-800">
                    {s.name}
                    <StatusBadge
                      status={s.allowed ? "approved" : "rejected"}
                      label={s.allowed ? "pronto" : "aguarda"}
                      colorMap={{
                        approved: "bg-emerald-100 text-emerald-700",
                        rejected: "bg-slate-100 text-slate-500",
                      }}
                    />
                    <span className="text-xs font-normal text-slate-400">{PHASE_LABEL[s.phase]} · tier {s.tier}</span>
                  </div>
                  <div className="mt-0.5 text-slate-600">{s.action}</div>
                  {s.reason && <div className="text-xs text-slate-400">{s.reason}</div>}
                </div>
                <span className="shrink-0 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800" role="status">
                  ⚙️ offline
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-400">
            Ações geradas pelo motor determinístico (RF-4.2 — parasitagem ética). Com um provedor de IA
            configurado, estas sugestões serão personalizadas por IA.
          </p>
        </Card>
      )}
    </div>
  );
}
