import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, MessageSquare, Send, Sparkles, Users } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { useToast } from "./components/ToastProvider";
import { mensagemDeErro } from "./lib/copy";
import { PageHeader } from "./components/ui";
import {
  generateNetworkingMessage,
  suggestNextAction,
  type NetworkingMessageOperation,
} from "./lib/networkingSuggestions";
import { LEAD_STATUS_LABELS_PT } from "./lib/urlSafety";
import ContactsPage from "./ContactsPage";
import LeadsPage from "./LeadsPage";
import type { Contact, Lead, RedactionRule } from "@ghost/domain";

export type NetworkPipelineTab = "today" | "directory" | "pipeline";

interface NetworkPipelinePageProps {
  initialTab?: NetworkPipelineTab;
}

export default function NetworkPipelinePage({ initialTab = "today" }: NetworkPipelinePageProps) {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const toast = useToast();

  const [tab, setTab] = useState<NetworkPipelineTab>(initialTab);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [redactionRules, setRedactionRules] = useState<RedactionRule[]>([]);
  const [loadingToday, setLoadingToday] = useState(true);
  const [generatedDraft, setGeneratedDraft] = useState<{
    targetName: string;
    text: string;
    source: "ai" | "offline";
  } | null>(null);
  const [generatingId, setGeneratingId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!ws || tab !== "today") return;
    let cancelled = false;
    setLoadingToday(true);
    void Promise.all([
      store.listContacts(ws.id),
      store.listLeads(ws.id),
      store.listRedactionRules(ws.id),
    ])
      .then(([cList, lList, rList]) => {
        if (cancelled) return;
        setContacts(cList);
        setLeads(lList);
        setRedactionRules(rList.filter((r) => r.isActive));
      })
      .catch((e) => {
        if (!cancelled) toast.error(mensagemDeErro(e, "Erro ao carregar ações de hoje."));
      })
      .finally(() => {
        if (!cancelled) setLoadingToday(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store, tab]);

  const todayQueue = useMemo(() => {
    const nowMs = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    const readyContacts = contacts
      .filter(
        (c) =>
          (c.connectionPhase === "commenting" || c.connectionPhase === "observing") &&
          suggestNextAction(c).allowed,
      )
      .map((c) => ({ contact: c, reason: suggestNextAction(c).action }));

    const coolingContacts = contacts
      .filter((c) => {
        if (c.connectionPhase === "observing") return false;
        if (!c.lastInteractionAt) return true;
        return nowMs - new Date(c.lastInteractionAt).getTime() >= sevenDaysMs;
      })
      .filter((c) => !readyContacts.some((r) => r.contact.id === c.id))
      .slice(0, 6);

    const priorityLeads = leads
      .filter((l) => l.status !== "lost" && l.status !== "converted" && (l.tier === 1 || !l.lastContactAt))
      .slice(0, 6);

    return { readyContacts, coolingContacts, priorityLeads };
  }, [contacts, leads]);

  const handleQuickComment = async (contact: Contact) => {
    try {
      const now = new Date().toISOString();
      const prevHistory = contact.interactionHistory ?? [];
      const nextHistory = [
        ...prevHistory,
        { id: crypto.randomUUID(), type: "comment" as const, at: now },
      ].slice(-100);
      const updated = await store.upsertContact({
        ...contact,
        lastInteractionAt: now,
        commentActivityStartedAt: contact.commentActivityStartedAt ?? now,
        connectionPhase: contact.connectionPhase === "observing" ? "commenting" : contact.connectionPhase,
        interactionHistory: nextHistory,
      });
      setContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      toast.success(`Comentário registado para ${contact.name}.`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível registar a interação."));
    }
  };

  const handleGenerateForContact = async (
    contact: Contact,
    operation: NetworkingMessageOperation,
  ) => {
    if (!ws) return;
    setGeneratingId(contact.id);
    try {
      const res = await generateNetworkingMessage({
        workspace: ws,
        accessToken: user?.accessToken,
        demo: user?.demo,
        operation,
        contactName: contact.name,
        company: contact.company,
        role: contact.role,
        detail: contact.notes ?? undefined,
        redactionRules,
      });
      setGeneratedDraft({
        targetName: contact.name,
        text: res.text,
        source: res.source,
      });
    } catch (e) {
      toast.error(mensagemDeErro(e, "Falha ao gerar sugestão de abordagem."));
    } finally {
      setGeneratingId(null);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const order: NetworkPipelineTab[] = ["today", "directory", "pipeline"];
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setTab(order[(idx + 1) % order.length]!);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setTab(order[(idx - 1 + order.length) % order.length]!);
    }
  };

  const tabs: Array<{ id: NetworkPipelineTab; label: string }> = [
    { id: "today", label: "Ações de Hoje" },
    { id: "directory", label: "Rede de Contactos" },
    { id: "pipeline", label: "Pipeline de Leads" },
  ];

  return (
    <div className="space-y-6">
      <div className="border-b border-outline-variant/40 pb-4 space-y-4">
        <PageHeader
          title="Rede & Pipeline"
          subtitle="Gere o aquecimento orgânico dos contactos e acompanha oportunidades no mesmo fluxo."
        />

        <div role="tablist" aria-label="Secções de Rede e Pipeline" className="flex flex-wrap gap-1 border-t border-outline-variant/30 pt-3">
          {tabs.map((item, idx) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground font-semibold"
                    : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === "today" && (
        <div className="space-y-6 pb-12" role="tabpanel" aria-label="Ações de Hoje">
          {generatedDraft && (
            <div className="rounded-md border border-primary/40 bg-surface-container p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Sugestão para {generatedDraft.targetName}</span>
                  <span className="rounded border border-outline-variant bg-surface px-1.5 py-0.5 font-mono text-xs text-on-surface-variant">
                    {generatedDraft.source === "ai" ? "IA · NDA verificado" : "Modelo offline"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(generatedDraft.text);
                      toast.success("Sugestão copiada.");
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-md bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copiar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeneratedDraft(null)}
                    className="min-h-[32px] px-2 text-xs text-on-surface-variant hover:text-on-surface"
                  >
                    Fechar
                  </button>
                </div>
              </div>
              <p className="font-serif text-xs italic leading-relaxed text-on-surface">
                {generatedDraft.text}
              </p>
            </div>
          )}

          {loadingToday ? (
            <p className="text-xs text-on-surface-variant" role="status" aria-busy="true">
              A calcular prioridades do dia...
            </p>
          ) : todayQueue.readyContacts.length === 0 &&
            todayQueue.coolingContacts.length === 0 &&
            todayQueue.priorityLeads.length === 0 ? (
            <div className="rounded-md border border-dashed border-outline-variant bg-surface-container-low p-10 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 mx-auto text-success" aria-hidden="true" />
              <h2 className="font-serif text-base font-semibold text-on-surface">
                Tudo em dia na tua rede
              </h2>
              <p className="text-xs text-on-surface-variant max-w-md mx-auto">
                Adiciona novos contactos no separador Rede de Contactos ou revê o Pipeline de Leads para acompanhar conversas em curso.
              </p>
              <div className="pt-2 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab("directory")}
                  className="min-h-[36px] rounded-md border border-outline-variant bg-surface px-3.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-high"
                >
                  Abrir Rede de Contactos
                </button>
                <button
                  type="button"
                  onClick={() => setTab("pipeline")}
                  className="min-h-[36px] rounded-md bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground"
                >
                  Abrir Pipeline
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Prontos para ligação */}
              <div className="rounded-md border border-outline-variant bg-surface-container p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-outline-variant/40 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Send className="h-4 w-4 text-success" aria-hidden="true" />
                    <h2 className="font-sans text-sm font-semibold text-on-surface">
                      Prontos para convite de ligação ({todayQueue.readyContacts.length})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab("directory")}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Ver todos
                  </button>
                </div>

                {todayQueue.readyContacts.length === 0 ? (
                  <p className="text-xs text-on-surface-variant py-4">
                    Ainda não há contactos com ciclo de 14 dias concluído hoje.
                  </p>
                ) : (
                  <ul className="divide-y divide-outline-variant/40">
                    {todayQueue.readyContacts.slice(0, 5).map(({ contact, reason }) => (
                      <li key={contact.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-on-surface truncate">{contact.name}</p>
                          <p className="text-xs text-on-surface-variant truncate">{reason}</p>
                        </div>
                        <button
                          type="button"
                          disabled={generatingId === contact.id}
                          onClick={() =>
                            void handleGenerateForContact(
                              contact,
                              contact.tier === 3 ? "generate_post_connect_dm" : "generate_cold_connection",
                            )
                          }
                          className="shrink-0 inline-flex min-h-[32px] items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20"
                        >
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          <span>{generatingId === contact.id ? "A gerar..." : "Preparar convite"}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Em arrefecimento (>7d) */}
              <div className="rounded-md border border-outline-variant bg-surface-container p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-outline-variant/40 pb-2.5">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
                    <h2 className="font-sans text-sm font-semibold text-on-surface">
                      Contactos sem interação recente ({todayQueue.coolingContacts.length})
                    </h2>
                  </div>
                </div>

                {todayQueue.coolingContacts.length === 0 ? (
                  <p className="text-xs text-on-surface-variant py-4">
                    Sem contactos em risco de arrefecimento (&gt;7 dias).
                  </p>
                ) : (
                  <ul className="divide-y divide-outline-variant/40">
                    {todayQueue.coolingContacts.map((contact) => (
                      <li key={contact.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-on-surface truncate">{contact.name}</p>
                          <p className="text-xs text-on-surface-variant truncate">
                            {[contact.role, contact.company].filter(Boolean).join(" · ") || "Sem cargo definido"}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleQuickComment(contact)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-on-surface hover:bg-surface-container-high"
                          >
                            <MessageSquare className="h-3 w-3 text-primary" aria-hidden="true" />
                            <span>Comentei hoje</span>
                          </button>
                          <button
                            type="button"
                            disabled={generatingId === contact.id}
                            onClick={() => void handleGenerateForContact(contact, "generate_strategic_comment")}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20"
                          >
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            <span>Gerar comentário</span>
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Leads prioritários no pipeline */}
              <div className="lg:col-span-2 rounded-md border border-outline-variant bg-surface-container p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-outline-variant/40 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-primary" aria-hidden="true" />
                    <h2 className="font-sans text-sm font-semibold text-on-surface">
                      Leads que pedem seguimento ({todayQueue.priorityLeads.length})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab("pipeline")}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Abrir Pipeline completo
                  </button>
                </div>

                {todayQueue.priorityLeads.length === 0 ? (
                  <p className="text-xs text-on-surface-variant py-3">
                    Nenhum lead prioritário pendente neste momento.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {todayQueue.priorityLeads.map((lead) => (
                      <button
                        key={lead.id}
                        type="button"
                        onClick={() => {
                          setSelectedLeadId(lead.id);
                          setTab("pipeline");
                        }}
                        className="text-left rounded-md border border-outline-variant bg-surface p-3 hover:border-primary transition-colors flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-on-surface truncate">{lead.name}</p>
                          <p className="text-xs text-on-surface-variant truncate">
                            {LEAD_STATUS_LABELS_PT[lead.status]} · Tier {lead.tier}
                          </p>
                        </div>
                        <span className="text-xs font-medium text-primary shrink-0">Abrir &rarr;</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "directory" && (
        <div role="tabpanel" aria-label="Rede de Contactos">
          <ContactsPage
            embedded
            onConvertToLead={(_contact, leadId) => {
              if (leadId) setSelectedLeadId(leadId);
              setTab("pipeline");
            }}
            onNavigateToLeads={(leadId) => {
              if (leadId) setSelectedLeadId(leadId);
              setTab("pipeline");
            }}
          />
        </div>
      )}

      {tab === "pipeline" && (
        <div role="tabpanel" aria-label="Pipeline de Leads">
          <LeadsPage embedded initialSelectedLeadId={selectedLeadId} />
        </div>
      )}
    </div>
  );
}
