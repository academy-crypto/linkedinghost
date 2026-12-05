import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAppStore } from "./lib/appState";
import { hydrateFromCloud } from "./lib/authService";
import { mensagemDeErro } from "./lib/copy";
import { handleTabListKeyDown } from "./lib/dom";
import { exportLeadsToCsv, triggerFileDownload } from "./lib/editorialExport";
import {
  isValidEmail,
  LEAD_SOURCE_LABELS_PT,
  LEAD_STATUS_LABELS_PT,
  sanitizeHttpUrl,
} from "./lib/urlSafety";
import { generateNetworkingMessage } from "./lib/networkingSuggestions";
import { useToast } from "./components/ToastProvider";
import ConfirmDialog from "./components/ConfirmDialog";
import ModalDialog from "./components/ModalDialog";
import { PageHeader } from "./components/ui";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  Edit2,
  ExternalLink,
  Flame,
  Kanban,
  List,
  Lock,
  MailCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  applyRedactionRules,
  type Lead,
  type LeadSource,
  type LeadStatus,
  type LeadTier,
  type RedactionRule,
  type Workspace,
} from "@ghost/domain";

const STATUS_CONFIG: Record<
  LeadStatus,
  { label: string; column: string; badgeClass: string; dotClass: string }
> = {
  new: {
    label: LEAD_STATUS_LABELS_PT.new,
    column: "descoberta",
    badgeClass: "bg-surface-container-high text-on-surface-variant border-outline-variant",
    dotClass: "bg-outline",
  },
  nurturing: {
    label: LEAD_STATUS_LABELS_PT.nurturing,
    column: "aquecimento",
    badgeClass: "bg-primary/10 text-primary border-primary/30",
    dotClass: "bg-primary",
  },
  contacted: {
    label: LEAD_STATUS_LABELS_PT.contacted,
    column: "abordagem",
    badgeClass: "bg-secondary/10 text-secondary border-secondary/30",
    dotClass: "bg-secondary",
  },
  qualified: {
    label: LEAD_STATUS_LABELS_PT.qualified,
    column: "oportunidade",
    badgeClass: "bg-success/10 text-success border-success/30",
    dotClass: "bg-success",
  },
  converted: {
    label: LEAD_STATUS_LABELS_PT.converted,
    column: "oportunidade",
    badgeClass: "bg-success/10 text-success border-success/40",
    dotClass: "bg-success",
  },
  lost: {
    label: LEAD_STATUS_LABELS_PT.lost,
    column: "perdido",
    badgeClass: "bg-error/10 text-error border-error/30",
    dotClass: "bg-error",
  },
};

const TIER_META: Record<LeadTier, { label: string; color: string }> = {
  1: { label: "Tier 1 · Prioritário", color: "text-primary bg-primary/10 border-primary/30" },
  2: { label: "Tier 2 · Médio", color: "text-success bg-success/10 border-success/30" },
  3: { label: "Tier 3 · Acompanhar", color: "text-on-surface-variant bg-surface-container-low border-outline-variant" },
};

const NEXT_STATUS: Partial<Record<LeadStatus, LeadStatus>> = {
  new: "nurturing",
  nurturing: "contacted",
  contacted: "qualified",
  qualified: "converted",
};

/**
 * Mensagem sugerida contextual (sem tópicos hardcoded), respeitando o nicho
 * do workspace e regras NDA configuradas.
 */
function buildSuggestedMessage(
  lead: Lead,
  workspace: Workspace | null,
  redactionRules: RedactionRule[],
): string {
  const name = lead.name.split(" ")[0] ?? "Olá";
  const company = lead.company ? ` na ${lead.company}` : "";
  const role = lead.position ? ` como ${lead.position}` : "";
  const niche =
    workspace?.profile?.niche?.trim() ||
    workspace?.voice.audience?.trim() ||
    "liderança e estratégia no setor";
  const raw = `Olá ${name}, reparei no teu percurso${role}${company}. Tenho partilhado notas práticas sobre ${niche}. Gostarias de trocar 10 minutos de impressões sobre os desafios atuais da vossa equipa na próxima semana?`;
  return applyRedactionRules(raw, redactionRules);
}

interface LeadsPageProps {
  embedded?: boolean;
  initialSelectedLeadId?: string | null;
}

export default function LeadsPage({ embedded = false, initialSelectedLeadId = null }: LeadsPageProps) {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const toast = useToast();

  const canDelete =
    currentUserRole === "owner" ||
    currentUserRole === "admin" ||
    (Boolean(user?.demo) && currentUserRole === null);

  const [leads, setLeads] = useState<Lead[]>([]);
  const [redactionRules, setRedactionRules] = useState<RedactionRule[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [viewMode, setViewMode] = useState<"kanban" | "table">("kanban");
  const [activeStageFilter, setActiveStageFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [icpFilter, setIcpFilter] = useState<string | null>(null);

  // Lead selecionado para o Drawer lateral (partilhado entre Kanban e Lista)
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [leadNotes, setLeadNotes] = useState("");
  const [aiGeneratedMessage, setAiGeneratedMessage] = useState<string | null>(null);
  const [generatingAi, setGeneratingAi] = useState(false);

  // Modal Criar / Editar Lead
  const [formModalMode, setFormModalMode] = useState<"create" | "edit" | null>(null);
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formCompany, setFormCompany] = useState("");
  const [formPosition, setFormPosition] = useState("");
  const [formLinkedinUrl, setFormLinkedinUrl] = useState("");
  const [formSource, setSource] = useState<LeadSource>("manual");
  const [formTier, setFormTier] = useState<LeadTier>(2);
  const [formNotes, setFormNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmCloseLeadModal, setConfirmCloseLeadModal] = useState(false);
  const [busyLeadIds, setBusyLeadIds] = useState<Set<string>>(() => new Set());
  const savingLeadRef = useRef(false);
  const leadActionInFlightRef = useRef(new Set<string>());

  // Confirm Dialog — remover lead
  const [deletingLeadId, setDeletingLeadId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedLead) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (formModalMode !== null || deletingLeadId !== null) return;
      if (document.querySelector('[role="dialog"]') !== null) return;
      if (document.activeElement?.id === "lead-drawer-notes") return;
      setSelectedLead(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedLead, formModalMode, deletingLeadId]);

  const loadLeads = async (shouldApply: () => boolean = () => true) => {
    if (!ws) {
      if (shouldApply()) {
        setLeads([]);
        setRedactionRules([]);
        setLoadError(null);
      }
      return false;
    }
    setLoadError(null);
    try {
      const [list, rules] = await Promise.all([
        store.listLeads(ws.id),
        store.listRedactionRules(ws.id),
      ]);
      if (!shouldApply()) return false;
      setLeads(list);
      setRedactionRules(rules.filter((r) => r.isActive));
      setSelectedLead((prev) => {
        if (initialSelectedLeadId) {
          const target = list.find((l) => l.id === initialSelectedLeadId);
          if (target) return target;
        }
        if (prev) {
          const refreshed = list.find((l) => l.id === prev.id);
          return refreshed ?? list.find((l) => l.status !== "lost") ?? list[0] ?? null;
        }
        return list.find((l) => l.status !== "lost") ?? list[0] ?? null;
      });
      return true;
    } catch (e) {
      if (!shouldApply()) return false;
      const message = mensagemDeErro(e, "Não foi possível carregar a lista de leads.");
      setLoadError(message);
      toast.error(message);
      return false;
    }
  };

  useEffect(() => {
    setFormModalMode(null);
    setDeletingLeadId(null);
    let cancelled = false;
    void loadLeads(() => !cancelled);
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store, initialSelectedLeadId]);

  useEffect(() => {
    if (selectedLead) {
      setLeadNotes(selectedLead.notes ?? "");
      setAiGeneratedMessage(null);
    }
  }, [selectedLead?.id]);

  const handleRefreshFromCloud = async () => {
    if (!ws) return;
    setRefreshing(true);
    try {
      if (user && !user.demo) {
        await hydrateFromCloud(ws.id, store);
      }
      const ok = await loadLeads();
      if (ok) {
        toast.success("Pipeline atualizado.");
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível sincronizar o pipeline."));
    } finally {
      setRefreshing(false);
    }
  };

  const stats = useMemo(() => {
    const active = leads.filter((l) => l.status !== "lost");
    const converted = leads.filter((l) => l.status === "converted").length;
    const lost = leads.filter((l) => l.status === "lost").length;
    const total = leads.length;
    const tier1Count = active.filter((l) => l.tier === 1).length;
    const conversionRate = total > 0 ? Math.round((converted / total) * 100) : 0;
    return {
      total,
      activeTotal: active.length,
      converted,
      lost,
      tier1Count,
      conversionRate,
    };
  }, [leads]);

  const openCreateModal = () => {
    setFormModalMode("create");
    setFormName("");
    setFormEmail("");
    setFormCompany("");
    setFormPosition("");
    setFormLinkedinUrl("");
    setSource("manual");
    setFormTier(2);
    setFormNotes("");
    setFormError(null);
  };

  const openEditModal = (lead: Lead) => {
    setFormModalMode("edit");
    setFormName(lead.name);
    setFormEmail(lead.email ?? "");
    setFormCompany(lead.company ?? "");
    setFormPosition(lead.position ?? "");
    setFormLinkedinUrl(lead.linkedinUrl ?? "");
    setSource(lead.source);
    setFormTier(lead.tier);
    setFormNotes(lead.notes ?? "");
    setFormError(null);
  };

  const handleSaveLeadForm = async () => {
    if (!ws || savingLeadRef.current) return;
    const trimmedName = formName.trim();
    if (!trimmedName) {
      setFormError("Indica pelo menos o nome do lead.");
      toast.warning("Indica pelo menos o nome do lead.");
      return;
    }

    const rawUrl = formLinkedinUrl.trim();
    let safeUrl: string | null = null;
    if (rawUrl) {
      safeUrl = sanitizeHttpUrl(rawUrl);
      if (!safeUrl) {
        setFormError("URL do LinkedIn inválido. Usa um endereço http:// ou https:// válido.");
        toast.warning("URL do LinkedIn inválido.");
        return;
      }
    }

    const rawEmail = formEmail.trim();
    if (rawEmail && !isValidEmail(rawEmail)) {
      setFormError("Formato de email inválido.");
      toast.warning("Formato de email inválido.");
      return;
    }

    setFormError(null);
    savingLeadRef.current = true;

    try {
      if (formModalMode === "edit" && selectedLead) {
        const updated = await store.updateLead(
          selectedLead.id,
          {
            name: trimmedName.slice(0, 200),
            email: rawEmail ? rawEmail.slice(0, 320) : null,
            company: formCompany.trim() ? formCompany.trim().slice(0, 200) : null,
            position: formPosition.trim() ? formPosition.trim().slice(0, 200) : null,
            linkedinUrl: safeUrl ? safeUrl.slice(0, 500) : null,
            source: formSource,
            tier: formTier,
            notes: formNotes.trim() ? formNotes.trim().slice(0, 5000) : null,
          },
          ws.id,
        );
        if (updated) {
          // Sincroniza dados canónicos com o Contact ligado
          if (updated.contactId) {
            try {
              const contacts = await store.listContacts(ws.id);
              const linked = contacts.find((c) => c.id === updated.contactId);
              if (linked) {
                await store.upsertContact({
                  ...linked,
                  name: updated.name,
                  email: updated.email ?? null,
                  company: updated.company ?? null,
                  role: updated.position ?? null,
                  linkedinUrl: updated.linkedinUrl ?? null,
                });
              }
            } catch (syncErr) {
              toast.warning(
                mensagemDeErro(
                  syncErr,
                  "Lead atualizado, mas não foi possível sincronizar o contacto ligado.",
                ),
              );
            }
          }
          setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
          setSelectedLead(updated);
          setLeadNotes(updated.notes ?? "");
          toast.success("Dados do lead atualizados.");
        }
        setConfirmCloseLeadModal(false);
        setFormModalMode(null);
        return;
      }

      const created = await store.createLead({
        workspaceId: ws.id,
        name: trimmedName.slice(0, 200),
        email: rawEmail ? rawEmail.slice(0, 320) : undefined,
        company: formCompany.trim() ? formCompany.trim().slice(0, 200) : undefined,
        position: formPosition.trim() ? formPosition.trim().slice(0, 200) : undefined,
        linkedinUrl: safeUrl ? safeUrl.slice(0, 500) : undefined,
        source: formSource,
        tier: formTier,
        notes: formNotes.trim() ? formNotes.trim().slice(0, 5000) : undefined,
      });
      setLeads((prev) => [created, ...prev]);
      setSelectedLead(created);
      setLeadNotes(created.notes ?? "");
      toast.success("Novo lead adicionado ao pipeline.");
      setConfirmCloseLeadModal(false);
      setFormModalMode(null);
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível guardar os dados do lead.");
      setFormError(msg);
      toast.error(msg);
    } finally {
      savingLeadRef.current = false;
    }
  };

  const handleSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    void handleSaveLeadForm();
  };

  const handleStatusChange = async (id: string, newStatus: LeadStatus) => {
    if (!ws || leadActionInFlightRef.current.has(id)) return;
    leadActionInFlightRef.current.add(id);
    setBusyLeadIds((prev) => new Set(prev).add(id));
    try {
      const existingLead = leads.find((l) => l.id === id);
      const prevHistory = existingLead?.interactionHistory ?? [];
      const nextHistory = [
        ...prevHistory,
        {
          id: crypto.randomUUID(),
          type: "status_change" as const,
          at: new Date().toISOString(),
          note: STATUS_CONFIG[newStatus].label,
        },
      ].slice(-100);
      const updated = await store.updateLead(
        id,
        { status: newStatus, interactionHistory: nextHistory },
        ws.id,
      );
      if (updated) {
        setLeads((prev) => prev.map((l) => (l.id === id ? updated : l)));
        if (selectedLead?.id === id) setSelectedLead(updated);
        toast.info(`Lead movido para: ${STATUS_CONFIG[newStatus].label}`);
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível mudar a etapa."));
    } finally {
      leadActionInFlightRef.current.delete(id);
      setBusyLeadIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  // Nunca regride leads já qualificados ou convertidos ao marcar abordagem enviada
  const handleMarkSent = async (lead: Lead) => {
    if (!ws || leadActionInFlightRef.current.has(lead.id)) return;
    leadActionInFlightRef.current.add(lead.id);
    setBusyLeadIds((prev) => new Set(prev).add(lead.id));
    const shouldAdvanceToContacted = lead.status === "new" || lead.status === "nurturing";
    const nowIso = new Date().toISOString();
    const prevHistory = lead.interactionHistory ?? [];
    const nextHistory = [
      ...prevHistory,
      {
        id: crypto.randomUUID(),
        type: "dm" as const,
        at: nowIso,
        note: "Abordagem enviada",
      },
    ].slice(-100);
    try {
      const updated = await store.updateLead(
        lead.id,
        shouldAdvanceToContacted
          ? { status: "contacted", lastContactAt: nowIso, interactionHistory: nextHistory }
          : { lastContactAt: nowIso, interactionHistory: nextHistory },
        ws.id,
      );
      if (updated) {
        setLeads((prev) => prev.map((l) => (l.id === lead.id ? updated : l)));
        if (selectedLead?.id === lead.id) setSelectedLead(updated);
        toast.success(
          shouldAdvanceToContacted
            ? "Abordagem registada — movido para Abordagem Realizada."
            : "Data da última abordagem atualizada.",
        );
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível registar a abordagem."));
    } finally {
      leadActionInFlightRef.current.delete(lead.id);
      setBusyLeadIds((prev) => {
        const next = new Set(prev);
        next.delete(lead.id);
        return next;
      });
    }
  };

  const handleAdvanceStage = (lead: Lead) => {
    const next = NEXT_STATUS[lead.status];
    if (next) {
      void handleStatusChange(lead.id, next);
    } else if (lead.status === "lost") {
      void handleStatusChange(lead.id, "new");
    } else {
      toast.info("Este lead já se encontra na etapa final do funil.");
    }
  };

  const handleSaveNotes = async (onlyIfDirty = false) => {
    if (!selectedLead || !ws) return;
    const nextNotes = leadNotes.trim();
    const prevNotes = (selectedLead.notes ?? "").trim();
    if (onlyIfDirty && nextNotes === prevNotes) return;

    try {
      const updated = await store.updateLead(
        selectedLead.id,
        { notes: nextNotes || null },
        ws.id,
      );
      if (updated) {
        setLeads((prev) => prev.map((l) => (l.id === selectedLead.id ? updated : l)));
        setSelectedLead(updated);
        toast.success("Notas estratégicas gravadas.");
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar as notas."));
    }
  };

  const handleRemoveLead = async (id: string) => {
    if (!ws) return;
    if (!canDelete) {
      toast.warning("Apenas proprietários ou administradores podem eliminar leads.");
      return;
    }
    try {
      await store.removeLead(id, ws.id);
      const remaining = leads.filter((l) => l.id !== id);
      setLeads(remaining);
      if (selectedLead?.id === id) {
        setSelectedLead(remaining.find((l) => l.status !== "lost") ?? remaining[0] ?? null);
      }
      toast.success("Lead removido do pipeline.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível remover este lead."));
    }
  };

  const copyToClipboard = (text: string, label = "Texto") => {
    if (!navigator.clipboard?.writeText) {
      toast.error("Não foi possível copiar para a área de transferência.");
      return;
    }
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        toast.success(`${label} copiado para a área de transferência.`);
      })
      .catch(() => {
        toast.error("Não foi possível copiar para a área de transferência.");
      });
  };

  const handleGenerateAiMessage = async () => {
    if (!ws || !selectedLead) return;
    setGeneratingAi(true);
    try {
      const op =
        selectedLead.status === "new" || selectedLead.status === "nurturing"
          ? "generate_dm_conversion"
          : selectedLead.status === "contacted"
            ? "generate_follow_up"
            : "generate_post_connect_dm";

      const result = await generateNetworkingMessage({
        workspace: ws,
        accessToken: user?.accessToken,
        demo: user?.demo,
        operation: op,
        contactName: selectedLead.name,
        company: selectedLead.company,
        role: selectedLead.position,
        detail: selectedLead.notes ?? LEAD_SOURCE_LABELS_PT[selectedLead.source],
        redactionRules,
      });
      setAiGeneratedMessage(result.text);
      toast.success(
        result.source === "ai"
          ? "Abordagem gerada com Voice DNA & NDA."
          : "Sugestão gerada com base no perfil (modo offline).",
      );
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível gerar sugestão de abordagem."));
    } finally {
      setGeneratingAi(false);
    }
  };

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        l.name.toLowerCase().includes(q) ||
        (l.company && l.company.toLowerCase().includes(q)) ||
        (l.position && l.position.toLowerCase().includes(q)) ||
        (l.email && l.email.toLowerCase().includes(q));

      const matchesStage =
        (activeStageFilter === "all" && l.status !== "lost") ||
        (activeStageFilter === "new" && l.status === "new") ||
        (activeStageFilter === "nurturing" && l.status === "nurturing") ||
        (activeStageFilter === "contacted" && l.status === "contacted") ||
        (activeStageFilter === "qualified" && (l.status === "qualified" || l.status === "converted")) ||
        (activeStageFilter === "lost" && l.status === "lost");

      const matchesIcp =
        !icpFilter ||
        (l.position && l.position.toLowerCase().includes(icpFilter.toLowerCase()));

      return matchesSearch && matchesStage && matchesIcp;
    });
  }, [leads, searchQuery, activeStageFilter, icpFilter]);

  const kanbanColumns = useMemo(() => {
    return {
      descoberta: filteredLeads.filter((l) => l.status === "new"),
      aquecimento: filteredLeads.filter((l) => l.status === "nurturing"),
      abordagem: filteredLeads.filter((l) => l.status === "contacted"),
      oportunidade: filteredLeads.filter(
        (l) => l.status === "qualified" || l.status === "converted",
      ),
    };
  }, [filteredLeads]);

  const suggestedMessage = useMemo(() => {
    if (aiGeneratedMessage) return aiGeneratedMessage;
    if (!selectedLead) return "";
    return buildSuggestedMessage(selectedLead, ws, redactionRules);
  }, [aiGeneratedMessage, selectedLead, ws, redactionRules]);

  const safeSelectedLinkedin = sanitizeHttpUrl(selectedLead?.linkedinUrl);

  const headerControls = (
    <div className="flex flex-wrap items-center gap-2.5">
      <div
        role="group"
        aria-label="Modo de visualização do pipeline"
        className="flex items-center rounded-md border border-outline-variant bg-surface-container p-1"
      >
        <button
          type="button"
          aria-pressed={viewMode === "kanban"}
          onClick={() => setViewMode("kanban")}
          className={`flex min-h-[32px] items-center gap-1.5 rounded px-3 py-1 font-sans text-xs transition-colors ${
            viewMode === "kanban"
              ? "bg-surface-container-high font-semibold text-primary"
              : "text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Kanban className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Kanban</span>
        </button>
        <button
          type="button"
          aria-pressed={viewMode === "table"}
          onClick={() => setViewMode("table")}
          className={`flex min-h-[32px] items-center gap-1.5 rounded px-3 py-1 font-sans text-xs transition-colors ${
            viewMode === "table"
              ? "bg-surface-container-high font-semibold text-primary"
              : "text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <List className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Lista</span>
        </button>
      </div>

      <button
        type="button"
        onClick={() => {
          const csv = exportLeadsToCsv(leads);
          triggerFileDownload(csv, "ghost-profile-leads.csv", "text/csv;charset=utf-8");
          toast.success("Leads exportados em CSV.");
        }}
        disabled={leads.length === 0}
        className="inline-flex min-h-[36px] items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-3.5 py-2 font-sans text-xs font-medium text-on-surface hover:border-primary/40 transition-colors disabled:opacity-50"
      >
        <Download className="h-3.5 w-3.5 text-on-surface-variant" aria-hidden="true" />
        <span>Exportar CSV</span>
      </button>

      <button
        type="button"
        onClick={() => void handleRefreshFromCloud()}
        disabled={refreshing}
        className="inline-flex min-h-[36px] items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-3.5 py-2 font-sans text-xs font-medium text-on-surface hover:border-primary/40 transition-colors disabled:opacity-60"
      >
        <RefreshCw className={`h-3.5 w-3.5 text-on-surface-variant ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
        <span>Atualizar lista</span>
      </button>

      <button
        type="button"
        data-testid="lead-add-btn"
        onClick={openCreateModal}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        <span>Novo Lead</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-6 pb-16">
      {!embedded ? (
        <div className="border-b border-outline-variant/40 pb-5">
          <PageHeader
            title="Pipeline & CRM Social"
            subtitle="Acompanhamento de oportunidades desde o primeiro contacto até à conversão, com notas privadas e sugestões adaptadas ao teu perfil."
            action={headerControls}
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-on-surface-variant">
            Oportunidades em curso ligadas à tua rede de contactos.
          </p>
          {headerControls}
        </div>
      )}

      {/* Métricas Reais do Pipeline */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-4">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium text-on-surface-variant">Leads ativos no funil</span>
            <Users className="h-4 w-4 text-on-surface-variant" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-on-surface tabular-nums">
              {stats.activeTotal}
            </span>
            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              ({stats.total} no total · {stats.lost} perdido{stats.lost === 1 ? "" : "s"})
            </span>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-4">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium text-on-surface-variant">Prioridade alta (Tier 1)</span>
            <Flame className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <span className="font-mono text-2xl font-bold text-primary tabular-nums">
            {stats.tier1Count}
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-4">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium text-on-surface-variant">Taxa de conversão</span>
            <MailCheck className="h-4 w-4 text-success" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-success tabular-nums">
              {stats.conversionRate}%
            </span>
            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              ({stats.converted} convertido{stats.converted === 1 ? "" : "s"})
            </span>
          </div>
        </div>
      </div>

      {/* Tabs de Etapa & Filtros */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-outline-variant/40 pb-2">
        <div role="tablist" aria-label="Etapas do pipeline" className="flex items-center gap-1 overflow-x-auto pb-1 text-xs">
          {[
            { id: "all", label: "Ativos", count: stats.activeTotal },
            { id: "new", label: "Descoberta", count: leads.filter((l) => l.status === "new").length },
            { id: "nurturing", label: "Em aquecimento", count: leads.filter((l) => l.status === "nurturing").length },
            { id: "contacted", label: "Abordagem realizada", count: leads.filter((l) => l.status === "contacted").length },
            {
              id: "qualified",
              label: "Qualificados",
              count: leads.filter((l) => l.status === "qualified" || l.status === "converted").length,
            },
            { id: "lost", label: "Perdidos", count: stats.lost },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeStageFilter === tab.id}
              tabIndex={activeStageFilter === tab.id ? 0 : -1}
              onClick={() => setActiveStageFilter(tab.id)}
              onKeyDown={(e) =>
                handleTabListKeyDown(
                  e,
                  ["all", "new", "nurturing", "contacted", "qualified", "lost"] as const,
                  tab.id,
                  setActiveStageFilter,
                )
              }
              className={`min-h-[36px] whitespace-nowrap px-3.5 py-2 font-sans transition-colors ${
                activeStageFilter === tab.id
                  ? "border-b-2 border-primary font-semibold text-primary"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {tab.label}{" "}
              <span className="ml-1 font-mono text-xs text-on-surface-variant tabular-nums">
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <label htmlFor="leads-search" className="sr-only">
              Pesquisar leads
            </label>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-on-surface-variant" aria-hidden="true" />
            <input
              id="leads-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar leads..."
              className="w-48 min-h-[36px] rounded-md border border-outline-variant bg-surface-container py-1.5 pl-8 pr-3 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs text-on-surface-variant">
            <span className="font-mono text-xs uppercase text-on-surface-variant">Cargo:</span>
            {["Founder", "VP", "CTO", "Head"].map((icp) => (
              <button
                key={icp}
                type="button"
                aria-pressed={icpFilter === icp}
                onClick={() => setIcpFilter(icpFilter === icp ? null : icp)}
                className={`min-h-[32px] rounded-md border px-2.5 py-1 text-xs transition-colors ${
                  icpFilter === icp
                    ? "border-primary bg-primary/10 text-primary font-medium"
                    : "border-outline-variant bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
                }`}
              >
                {icp}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-error/40 bg-error/10 p-4 text-xs text-error"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadLeads()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-error/40 bg-surface px-3 py-1.5 font-semibold text-error transition-colors hover:bg-error/10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Tentar novamente</span>
          </button>
        </div>
      )}

      {/* MAIN VIEW + DRAWER LATERAL UNIFICADO (funciona tanto em Kanban quanto em Tabela) */}
      <section aria-labelledby="leads-funnel-heading">
        <h2 id="leads-funnel-heading" className="sr-only">
          Funil de leads
        </h2>
        <div className="flex flex-col xl:flex-row items-start gap-6">
          <div className="min-w-0 flex-1 w-full">
            {viewMode === "kanban" ? (
              activeStageFilter === "lost" ? (
                <div className="rounded-md border border-outline-variant bg-surface-container p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-sans text-sm font-semibold text-on-surface">
                      Leads perdidos ({filteredLeads.length})
                    </h3>
                  </div>
                  {filteredLeads.length === 0 ? (
                    <p className="py-8 text-center text-xs text-on-surface-variant">
                      Nenhum lead marcado como perdido.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {filteredLeads.map((lead) => (
                        <div
                          key={lead.id}
                          className="rounded-md border border-outline-variant bg-surface p-3.5 flex items-center justify-between gap-3"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedLead(lead)}
                            className="text-left min-w-0 flex-1"
                          >
                            <p className="font-sans text-xs font-semibold text-on-surface truncate">
                              {lead.name}
                            </p>
                            <p className="text-xs text-on-surface-variant truncate">
                              {[lead.position, lead.company].filter(Boolean).join(" · ") || "Sem cargo definido"}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleStatusChange(lead.id, "new")}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-outline-variant px-2.5 py-1 text-xs font-medium text-on-surface hover:bg-surface-container-high"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Reativar</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className={`grid grid-cols-1 md:grid-cols-2 gap-4 items-start ${
                    selectedLead ? "2xl:grid-cols-4" : "xl:grid-cols-4"
                  }`}
                >
                  {[
                    { key: "descoberta", title: "Descoberta", dot: "bg-outline", list: kanbanColumns.descoberta, empty: "Nenhum lead em descoberta", highlight: false },
                    { key: "aquecimento", title: "Em aquecimento", dot: "bg-primary", list: kanbanColumns.aquecimento, empty: "Nenhum lead em aquecimento", highlight: true },
                    { key: "abordagem", title: "Abordagem realizada", dot: "bg-secondary", list: kanbanColumns.abordagem, empty: "Nenhum lead abordado", highlight: false },
                    { key: "oportunidade", title: "Qualificados & Convertidos", dot: "bg-success", list: kanbanColumns.oportunidade, empty: "Nenhuma oportunidade ainda", highlight: false },
                  ].map((col) => (
                    <div
                      key={col.key}
                      className={`flex flex-col gap-3 rounded-md border p-3 ${
                        col.highlight
                          ? "border-primary/40 bg-surface-container-low"
                          : "border-outline-variant bg-surface-container-low"
                      }`}
                    >
                      <div className="flex items-center justify-between px-1 py-1">
                        <div className="flex items-center gap-2">
                          <span className={`h-2 w-2 rounded-full ${col.dot}`} aria-hidden="true" />
                          <h3 className={`font-sans text-xs font-semibold ${col.highlight ? "text-primary" : "text-on-surface"}`}>
                            {col.title}
                          </h3>
                          <span className="rounded bg-surface-container px-1.5 py-0.5 font-mono text-xs text-on-surface-variant tabular-nums">
                            {col.list.length}
                          </span>
                        </div>
                      </div>

                      {col.list.map((lead) => (
                        <LeadCard
                          key={lead.id}
                          lead={lead}
                          isSelected={selectedLead?.id === lead.id}
                          onSelect={() => setSelectedLead(lead)}
                          onAdvance={() => handleAdvanceStage(lead)}
                          onCopy={() =>
                            copyToClipboard(buildSuggestedMessage(lead, ws, redactionRules), "Gancho de abordagem")
                          }
                        />
                      ))}

                      {col.list.length === 0 && (
                        <div className="py-8 text-center text-xs text-on-surface-variant border border-dashed border-outline-variant rounded-md">
                          {col.empty}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )
            ) : (
              /* MODO LISTA / TABELA — com empty state e seleção acessível por teclado */
              <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container">
                {filteredLeads.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <Users className="h-7 w-7 mx-auto text-on-surface-variant opacity-60" aria-hidden="true" />
                    <p className="font-serif text-base font-semibold text-on-surface">
                      Nenhum lead encontrado
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      Ajusta os filtros de etapa/cargo ou adiciona um novo lead ao funil.
                    </p>
                  </div>
                ) : (
                  <table className="w-full min-w-[650px] text-left text-xs">
                    <thead className="border-b border-outline-variant bg-surface-container-low font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                      <tr>
                        <th className="px-4 py-3">Nome &amp; Perfil</th>
                        <th className="px-4 py-3">Empresa &amp; Cargo</th>
                        <th className="px-4 py-3">Prioridade</th>
                        <th className="px-4 py-3">Origem</th>
                        <th className="px-4 py-3">Etapa</th>
                        <th className="px-4 py-3 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant/40 font-sans">
                      {filteredLeads.map((lead) => (
                        <tr
                          key={lead.id}
                          className={`transition-colors ${
                            selectedLead?.id === lead.id
                              ? "bg-surface-container-high"
                              : "hover:bg-surface-container-low"
                          }`}
                        >
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setSelectedLead(lead)}
                              aria-pressed={selectedLead?.id === lead.id}
                              className="flex items-center gap-2.5 text-left w-full rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 font-serif font-bold text-primary">
                                {lead.name.charAt(0)}
                              </div>
                              <div className="min-w-0">
                                <span className="font-semibold text-on-surface block truncate">{lead.name}</span>
                                {lead.email && (
                                  <span className="font-mono text-xs text-on-surface-variant block truncate">
                                    {lead.email}
                                  </span>
                                )}
                              </div>
                            </button>
                          </td>
                          <td className="px-4 py-3 text-on-surface-variant">
                            <span className="block font-medium text-on-surface">{lead.position || "—"}</span>
                            <span className="text-xs text-on-surface-variant">{lead.company || "—"}</span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-xs ${
                                TIER_META[lead.tier].color
                              }`}
                            >
                              {TIER_META[lead.tier].label}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-on-surface-variant">
                            {LEAD_SOURCE_LABELS_PT[lead.source]}
                          </td>
                          <td className="px-4 py-3">
                            <select
                              value={lead.status}
                              disabled={busyLeadIds.has(lead.id)}
                              aria-label={`Etapa de ${lead.name}`}
                              onChange={(e) => void handleStatusChange(lead.id, e.target.value as LeadStatus)}
                              className="min-h-[36px] rounded-md border border-outline-variant bg-surface px-2 py-1 font-sans text-xs text-on-surface focus:border-primary disabled:opacity-50"
                            >
                              {Object.keys(STATUS_CONFIG).map((st) => (
                                <option key={st} value={st}>
                                  {STATUS_CONFIG[st as LeadStatus].label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Abrir ficha de ${lead.name}`}
                                onClick={() => setSelectedLead(lead)}
                                className="inline-flex min-h-[36px] items-center rounded-md px-2 text-xs text-primary hover:bg-primary/10 transition-colors"
                              >
                                Ficha
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  aria-label={`Remover ${lead.name}`}
                                  onClick={() => setDeletingLeadId(lead.id)}
                                  className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md p-1 text-on-surface-variant hover:text-error transition-colors"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>

          {/* DRAWER LATERAL UNIFICADO (Kanban & Tabela) */}
          {selectedLead && (
            <aside
              aria-labelledby="lead-drawer-heading"
              className="w-full xl:w-[380px] xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto shrink-0 rounded-md border border-outline-variant bg-surface-container p-5 space-y-5 xl:sticky xl:top-20"
            >
              <h2 id="lead-drawer-heading" className="sr-only">
                Perfil do lead selecionado
              </h2>

              <div className="flex items-start justify-between gap-2 border-b border-outline-variant/40 pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/10 font-serif text-lg font-bold text-primary">
                    {selectedLead.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-serif text-base font-bold text-on-surface truncate">
                      {selectedLead.name}
                    </h3>
                    <p className="font-sans text-xs text-on-surface-variant truncate">
                      {[selectedLead.position, selectedLead.company].filter(Boolean).join(" @ ") ||
                        "Sem cargo/empresa"}
                    </p>
                    {selectedLead.email && (
                      <p className="font-mono text-xs text-on-surface-variant truncate">{selectedLead.email}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedLead)}
                    title="Editar dados do lead"
                    aria-label={`Editar ${selectedLead.name}`}
                    className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md p-1.5 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
                  >
                    <Edit2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeletingLeadId(selectedLead.id)}
                      title="Remover lead"
                      aria-label={`Remover ${selectedLead.name}`}
                      className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md p-1.5 text-on-surface-variant hover:bg-error/10 hover:text-error transition-colors"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedLead(null)}
                    title="Fechar painel do lead"
                    aria-label="Fechar painel do lead"
                    className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md p-1.5 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Resumo de Etapa & Origem (sem cartões aninhados nem pontuações artificiais) */}
              <div className="space-y-2 border-b border-outline-variant/40 pb-4 font-sans text-xs">
                <div className="flex justify-between items-center text-on-surface-variant">
                  <span>Etapa no funil:</span>
                  <select
                    value={selectedLead.status}
                    aria-label="Alterar etapa do lead selecionado"
                    onChange={(e) => void handleStatusChange(selectedLead.id, e.target.value as LeadStatus)}
                    className="min-h-[32px] rounded-md border border-outline-variant bg-surface px-2 py-1 font-sans text-xs font-medium text-on-surface"
                  >
                    {(Object.keys(STATUS_CONFIG) as LeadStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {STATUS_CONFIG[st].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-between items-center text-on-surface-variant">
                  <span>Origem:</span>
                  <span className="font-mono text-xs text-on-surface">
                    {LEAD_SOURCE_LABELS_PT[selectedLead.source]}
                  </span>
                </div>
                <div className="flex justify-between items-center text-on-surface-variant">
                  <span>Prioridade:</span>
                  <span className="font-mono text-xs text-primary font-medium">
                    {TIER_META[selectedLead.tier].label}
                  </span>
                </div>
              </div>

              {/* Sugestão de Abordagem Contextual (com Voice DNA & NDA quando online) */}
              <div className="space-y-2.5 border-b border-outline-variant/40 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-primary font-sans text-xs font-semibold">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sugestão de abordagem</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleGenerateAiMessage()}
                    disabled={generatingAi}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 transition-colors disabled:opacity-60"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>{generatingAi ? "A gerar..." : "Gerar com IA"}</span>
                  </button>
                </div>

                <p className="font-serif text-xs italic leading-relaxed text-on-surface bg-surface p-3 rounded-md border border-outline-variant">
                  "{suggestedMessage}"
                </p>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => copyToClipboard(suggestedMessage, "Mensagem")}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copiar Mensagem</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyLeadIds.has(selectedLead.id)}
                    onClick={() => void handleMarkSent(selectedLead)}
                    className="inline-flex min-h-[36px] items-center gap-1 px-2 font-mono text-xs text-on-surface-variant hover:text-success transition-colors disabled:opacity-50"
                    title="Registar abordagem enviada"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{busyLeadIds.has(selectedLead.id) ? "A registar..." : "Marcar Enviada"}</span>
                  </button>
                </div>
              </div>

              {/* Histórico Real (append-only) */}
              <div className="space-y-2 border-b border-outline-variant/40 pb-4">
                <div className="flex items-center justify-between">
                  <span className="font-sans text-xs font-semibold text-on-surface">Histórico</span>
                  <span className="font-mono text-xs text-on-surface-variant">
                    {selectedLead.interactionHistory?.length ?? (selectedLead.lastContactAt ? 1 : 0)}
                  </span>
                </div>

                <div className="relative space-y-3 border-l border-outline-variant pl-3.5 ml-1 pt-1 text-xs">
                  {selectedLead.interactionHistory && selectedLead.interactionHistory.length > 0 ? (
                    (() => {
                      const recent = [...selectedLead.interactionHistory].reverse().slice(0, 12);
                      const firstDmIdx = recent.findIndex((item) => item.type === "dm");
                      return recent.map((ev, idx) => (
                        <div key={ev.id} className="relative">
                          <span className="absolute -left-[19px] top-1 h-2 w-2 rounded-full border-2 border-surface bg-primary" aria-hidden="true" />
                          <span className="font-mono text-xs text-on-surface-variant uppercase">
                            {idx === firstDmIdx
                              ? `Última abordagem · ${new Date(ev.at).toLocaleDateString("pt-PT")}`
                              : new Date(ev.at).toLocaleDateString("pt-PT")}
                          </span>
                          <p className="mt-0.5 text-on-surface font-sans">
                            {ev.note || (ev.type === "dm" ? "Abordagem registada" : "Mudança de estado")}
                          </p>
                        </div>
                      ));
                    })()
                  ) : selectedLead.lastContactAt ? (
                    <div className="relative">
                      <span className="absolute -left-[19px] top-1 h-2 w-2 rounded-full border-2 border-surface bg-primary" aria-hidden="true" />
                      <span className="font-mono text-xs text-on-surface-variant uppercase">
                        Última abordagem
                      </span>
                      <p className="mt-0.5 text-on-surface font-sans">
                        {new Date(selectedLead.lastContactAt).toLocaleDateString("pt-PT")} — abordagem registada.
                      </p>
                    </div>
                  ) : null}

                  <div className="relative">
                    <span className="absolute -left-[19px] top-1 h-2 w-2 rounded-full border-2 border-surface bg-outline" aria-hidden="true" />
                    <span className="font-mono text-xs text-on-surface-variant uppercase">
                      Criado em {new Date(selectedLead.createdAt).toLocaleDateString("pt-PT")}
                    </span>
                    <p className="mt-0.5 text-on-surface-variant font-sans">
                      Adicionado ao pipeline via {LEAD_SOURCE_LABELS_PT[selectedLead.source].toLowerCase()}.
                    </p>
                  </div>
                </div>
              </div>

              {/* Notas Estratégicas Privadas (dirty-check no onBlur) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="lead-drawer-notes" className="flex items-center gap-1.5 font-sans text-xs font-medium text-on-surface">
                    <Lock className="h-3 w-3 text-on-surface-variant" aria-hidden="true" />
                    <span>Notas Estratégicas Privadas</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleSaveNotes(false)}
                    className="min-h-[32px] px-2 font-mono text-xs text-primary hover:underline"
                  >
                    Guardar
                  </button>
                </div>
                <textarea
                  id="lead-drawer-notes"
                  rows={2}
                  maxLength={5000}
                  value={leadNotes}
                  onChange={(e) => setLeadNotes(e.target.value)}
                  onBlur={() => void handleSaveNotes(true)}
                  placeholder="Adiciona anotações, necessidades ou notas de reunião..."
                  className="w-full rounded-md border border-outline-variant bg-surface p-2.5 font-sans text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary resize-none"
                />
              </div>

              {/* Ações de Rodapé */}
              <div className="flex items-center gap-2 pt-2 border-t border-outline-variant/40">
                {safeSelectedLinkedin && (
                  <a
                    href={safeSelectedLinkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md border border-outline-variant bg-surface py-2 font-sans text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-on-surface-variant" aria-hidden="true" />
                    <span>Abrir LinkedIn</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => handleAdvanceStage(selectedLead)}
                  className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md bg-primary py-2 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors"
                >
                  <span>{selectedLead.status === "lost" ? "Reativar" : "Avançar Etapa"}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </aside>
          )}
        </div>
      </section>

      {/* Modal Acessível Criar / Editar Lead */}
      {(() => {
        const isLeadFormDirty =
          formModalMode === "edit" && selectedLead
            ? formName !== selectedLead.name ||
              formEmail !== (selectedLead.email ?? "") ||
              formCompany !== (selectedLead.company ?? "") ||
              formPosition !== (selectedLead.position ?? "") ||
              formLinkedinUrl !== (selectedLead.linkedinUrl ?? "") ||
              formSource !== selectedLead.source ||
              formTier !== selectedLead.tier ||
              formNotes !== (selectedLead.notes ?? "")
            : Boolean(
                formName.trim() ||
                  formEmail.trim() ||
                  formCompany.trim() ||
                  formPosition.trim() ||
                  formLinkedinUrl.trim() ||
                  formNotes.trim(),
              );
        const requestCloseLeadModal = () => {
          if (savingLeadRef.current) return;
          if (isLeadFormDirty) {
            setConfirmCloseLeadModal(true);
            return;
          }
          setFormModalMode(null);
        };
        return (
          <ModalDialog
            open={formModalMode !== null}
            title={formModalMode === "edit" ? "Editar Dados do Lead" : "Adicionar Novo Lead"}
            onClose={requestCloseLeadModal}
            closeOnBackdrop={!isLeadFormDirty}
          >
        <form onSubmit={handleSubmitForm} className="space-y-4 text-xs">
          {formError && (
            <div role="alert" className="rounded-md border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="lead-name" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
              Nome Completo *
            </label>
            <input
              id="lead-name"
              required
              maxLength={200}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="Ex: Marta Silveira"
              data-testid="lead-name"
              className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="lead-company" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                Empresa
              </label>
              <input
                id="lead-company"
                maxLength={200}
                value={formCompany}
                onChange={(e) => setFormCompany(e.target.value)}
                placeholder="Ex: FinScale Technologies"
                data-testid="lead-company"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
              />
            </div>

            <div>
              <label htmlFor="lead-position" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                Cargo / Função
              </label>
              <input
                id="lead-position"
                maxLength={200}
                value={formPosition}
                onChange={(e) => setFormPosition(e.target.value)}
                placeholder="Ex: VP of Product"
                data-testid="lead-position"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="lead-email" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                Email Profissional
              </label>
              <input
                id="lead-email"
                type="email"
                maxLength={320}
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                placeholder="marta@finscale.pt"
                data-testid="lead-email"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
              />
            </div>

            <div>
              <label htmlFor="lead-linkedin" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                Perfil LinkedIn
              </label>
              <input
                id="lead-linkedin"
                type="url"
                maxLength={500}
                value={formLinkedinUrl}
                onChange={(e) => setFormLinkedinUrl(e.target.value)}
                placeholder="https://linkedin.com/in/marta"
                data-testid="lead-linkedin"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="lead-source" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                Origem do Lead
              </label>
              <select
                id="lead-source"
                value={formSource}
                onChange={(e) => setSource(e.target.value as LeadSource)}
                data-testid="lead-source"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface focus:border-primary"
              >
                {(Object.keys(LEAD_SOURCE_LABELS_PT) as LeadSource[]).map((s) => (
                  <option key={s} value={s}>
                    {LEAD_SOURCE_LABELS_PT[s]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lead-tier" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                Prioridade (Tier)
              </label>
              <select
                id="lead-tier"
                value={formTier}
                onChange={(e) => setFormTier(Number(e.target.value) as LeadTier)}
                data-testid="lead-tier"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface focus:border-primary"
              >
                <option value={1}>Tier 1 · Prioritário</option>
                <option value={2}>Tier 2 · Médio potencial</option>
                <option value={3}>Tier 3 · A acompanhar</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="lead-notes" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
              Notas Estratégicas Iniciais
            </label>
            <textarea
              id="lead-notes"
              rows={2}
              maxLength={5000}
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="Contexto da interação, comentários ou interesses..."
              className="w-full rounded-md border border-outline-variant bg-surface p-2.5 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary resize-none"
            />
          </div>

          <div className="flex justify-end gap-3 border-t border-outline-variant/40 pt-4">
            <button
              type="button"
              onClick={() => {
                if (!savingLeadRef.current) {
                  setConfirmCloseLeadModal(false);
                  setFormModalMode(null);
                }
              }}
              className="min-h-[36px] rounded-md border border-outline-variant px-4 py-2 font-sans text-xs font-medium text-on-surface-variant hover:bg-surface-container-high transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[36px] rounded-md bg-primary px-5 py-2 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors"
            >
              {formModalMode === "edit" ? "Guardar Alterações" : "Adicionar Lead"}
            </button>
          </div>
        </form>
      </ModalDialog>
        );
      })()}

      <ConfirmDialog
        open={confirmCloseLeadModal}
        title="Descartar alterações no lead?"
        description="Tens alterações não guardadas neste formulário."
        variant="warning"
        confirmLabel="Descartar"
        cancelLabel="Continuar a editar"
        onConfirm={() => {
          setConfirmCloseLeadModal(false);
          setFormModalMode(null);
        }}
        onCancel={() => setConfirmCloseLeadModal(false)}
      />

      <ConfirmDialog
        open={deletingLeadId !== null}
        title="Remover lead do pipeline?"
        description="Este lead será removido permanentemente do teu pipeline. Se preferires manter o registo arquivado, altera a etapa para Perdido."
        variant="danger"
        confirmLabel="Sim, remover"
        onConfirm={() => {
          if (deletingLeadId) void handleRemoveLead(deletingLeadId);
          setDeletingLeadId(null);
        }}
        onCancel={() => setDeletingLeadId(null)}
      />
    </div>
  );
}

interface LeadCardProps {
  lead: Lead;
  isSelected: boolean;
  onSelect: () => void;
  onAdvance: () => void;
  onCopy: () => void;
}

function LeadCard({ lead, isSelected, onSelect, onAdvance, onCopy }: LeadCardProps) {
  const tierInfo = TIER_META[lead.tier];

  return (
    <div
      className={`group relative rounded-md p-3.5 space-y-3 transition-colors duration-150 ${
        isSelected
          ? "border-2 border-primary bg-surface-container"
          : "border border-outline-variant bg-surface-container hover:border-outline"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={isSelected}
        className="w-full space-y-2.5 text-left"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-high font-serif text-sm font-bold text-primary">
              {lead.name.charAt(0)}
            </div>
            <div className="min-w-0">
              <h4 className="font-sans text-xs font-semibold text-on-surface leading-tight truncate group-hover:text-primary transition-colors">
                {lead.name}
              </h4>
              <p className="font-sans text-xs text-on-surface-variant truncate">
                {lead.position || "Sem cargo"}
              </p>
              <p className="font-mono text-xs text-on-surface-variant truncate">
                {lead.company ? `@ ${lead.company}` : "Sem empresa"}
              </p>
            </div>
          </div>

          <span className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-xs font-semibold border ${tierInfo.color}`}>
            Tier {lead.tier}
          </span>
        </div>

        <p className="line-clamp-2 text-xs text-on-surface-variant leading-relaxed">
          {lead.notes || `Origem: ${LEAD_SOURCE_LABELS_PT[lead.source].toLowerCase()}.`}
        </p>
      </button>

      <div className="flex items-center justify-between border-t border-outline-variant/40 pt-2 text-xs">
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex min-h-[32px] items-center gap-1 font-sans text-xs font-semibold text-primary hover:text-primary-active transition-colors"
        >
          <Copy className="h-3 w-3" aria-hidden="true" />
          <span>Copiar Gancho</span>
        </button>

        <button
          type="button"
          onClick={onAdvance}
          title="Avançar para a etapa seguinte"
          className="inline-flex min-h-[32px] items-center gap-0.5 font-mono text-xs text-on-surface-variant hover:text-on-surface transition-colors"
        >
          <span>Avançar</span>
          <ChevronRight className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
