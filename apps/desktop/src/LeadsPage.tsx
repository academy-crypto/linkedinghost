import React, { useEffect, useMemo, useState } from "react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { useToast } from "./components/ToastProvider";
import ConfirmDialog from "./components/ConfirmDialog";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  ExternalLink,
  Flame,
  Kanban,
  List,
  Lock,
  MailCheck,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { Lead, LeadSource, LeadStatus, LeadTier } from "@ghost/domain";

const STATUS_CONFIG: Record<
  LeadStatus,
  { label: string; column: string; badgeClass: string; dotClass: string }
> = {
  new: {
    label: "Descoberta",
    column: "descoberta",
    badgeClass: "bg-surface-container-high text-on-surface-variant border-outline-variant",
    dotClass: "bg-outline",
  },
  nurturing: {
    label: "Aquecimento",
    column: "aquecimento",
    badgeClass: "bg-primary/10 text-primary border-primary/30",
    dotClass: "bg-primary",
  },
  contacted: {
    label: "Abordagem Realizada",
    column: "abordagem",
    badgeClass: "bg-secondary/10 text-secondary border-secondary/30",
    dotClass: "bg-secondary",
  },
  qualified: {
    label: "Qualificado / Reunião",
    column: "oportunidade",
    badgeClass: "bg-success/10 text-success border-success/30",
    dotClass: "bg-success",
  },
  converted: {
    label: "Convertido",
    column: "oportunidade",
    badgeClass: "bg-success/10 text-success border-success/40",
    dotClass: "bg-success",
  },
  lost: {
    label: "Perdido",
    column: "perdido",
    badgeClass: "bg-error/10 text-error border-error/30",
    dotClass: "bg-error",
  },
};

const SOURCE_LABEL: Record<LeadSource, string> = {
  post_comment: "Comentário em post",
  dm_inbound: "DM recebida",
  connection_request: "Pedido de conexão",
  manual: "Manual",
  campaign: "Campanha",
};

const TIER_AFFINITY: Record<LeadTier, { score: number; label: string; color: string }> = {
  1: { score: 92, label: "Alta Afinidade", color: "text-primary bg-primary/10 border-primary/30" },
  2: { score: 78, label: "Média", color: "text-success bg-success/10 border-success/30" },
  3: { score: 55, label: "A Monitorizar", color: "text-on-surface-variant bg-surface-container-low border-outline-variant" },
};

// Next status in pipeline cycle
const NEXT_STATUS: Partial<Record<LeadStatus, LeadStatus>> = {
  new: "nurturing",
  nurturing: "contacted",
  contacted: "qualified",
  qualified: "converted",
};

/**
 * Mensagem de abordagem sugerida para um lead (heurística offline).
 * LEADS-01: extraída para função porque os botões "Copiar Gancho" dos cards
 * precisam da mensagem do SEU lead — antes partilhavam a do lead selecionado
 * no drawer (e o stopPropagation impedia a seleção prévia), copiando assim a
 * mensagem errada.
 */
function buildSuggestedMessage(lead: Lead): string {
  const name = lead.name.split(" ")[0] ?? "Olá";
  const company = lead.company ? ` na ${lead.company}` : "";
  const role = lead.position ? ` como ${lead.position}` : "";
  return `Olá ${name}, reparei no teu percurso${role}${company}. Tenho partilhado reflexões sobre autonomia e cultura assíncrona para equipas em escala. Gostarias de trocar 10 minutos de impressões sobre o vosso modelo atual na próxima semana?`;
}

export default function LeadsPage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const toast = useToast();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"kanban" | "table">("kanban");
  const [activeStageFilter, setActiveStageFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [icpFilter, setIcpFilter] = useState<string | null>(null);

  // Selected Lead for Profile Drawer
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [leadNotes, setLeadNotes] = useState("");

  // Create Modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formCompany, setFormCompany] = useState("");
  const [formPosition, setFormPosition] = useState("");
  const [formLinkedinUrl, setFormLinkedinUrl] = useState("");
  const [formSource, setSource] = useState<LeadSource>("manual");
  const [formTier, setFormTier] = useState<LeadTier>(2);
  const [formNotes, setFormNotes] = useState("");

  // Confirm Dialog — remover lead
  const [deletingLeadId, setDeletingLeadId] = useState<string | null>(null);

  const loadLeads = async (shouldApply: () => boolean = () => true) => {
    if (!ws) {
      if (shouldApply()) {
        setLeads([]);
        setLoadError(null);
      }
      return false;
    }
    setLoadError(null);
    try {
      const list = await store.listLeads(ws.id);
      if (!shouldApply()) return false;
      setLeads(list);
      setSelectedLead((prev) => {
        if (prev) {
          const refreshed = list.find((l) => l.id === prev.id);
          return refreshed ?? list[0] ?? null;
        }
        return list[0] ?? null;
      });
      return true;
    } catch (e) {
      if (!shouldApply()) return false;
      const message = mensagemDeErro(e, "Não foi possível carregar a tua lista. Tenta outra vez.");
      setLoadError(message);
      toast.error(message);
      return false;
    }
  };

  useEffect(() => {
    let cancelled = false;
    void loadLeads(() => !cancelled);
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store]);

  useEffect(() => {
    if (!createModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCreateModalOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [createModalOpen]);

  useEffect(() => {
    if (selectedLead) {
      setLeadNotes(selectedLead.notes ?? "");
    }
  }, [selectedLead?.id]);

  const stats = useMemo(() => {
    if (!ws) return { total: 0, byStatus: {}, conversionRate: 0, tier1Count: 0 };
    const st = store.leadStats(ws.id);
    const t1 = leads.filter((l) => l.tier === 1).length;
    return {
      ...st,
      tier1Count: t1,
    };
  }, [ws?.id, leads, store]);

  const handleAddLead = async () => {
    if (!ws || !formName.trim()) {
      toast.warning("Indica pelo menos o nome do lead.");
      return;
    }
    try {
      const created = await store.createLead({
        workspaceId: ws.id,
        name: formName.trim(),
        email: formEmail.trim() || undefined,
        company: formCompany.trim() || undefined,
        position: formPosition.trim() || undefined,
        linkedinUrl: formLinkedinUrl.trim() || undefined,
        source: formSource,
        tier: formTier,
        notes: formNotes.trim() || undefined,
      });
      setLeads((prev) => [created, ...prev]);
      setSelectedLead(created);
      setLeadNotes(created.notes ?? "");
      toast.success("Novo lead executivo adicionado com sucesso!");
      setCreateModalOpen(false);
      // Reset form
      setFormName("");
      setFormEmail("");
      setFormCompany("");
      setFormPosition("");
      setFormLinkedinUrl("");
      setSource("manual");
      setFormTier(2);
      setFormNotes("");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível adicionar este contacto. Tenta outra vez."));
    }
  };

  const handleStatusChange = async (id: string, newStatus: LeadStatus) => {
    try {
      const updated = await store.updateLead(id, { status: newStatus });
      if (updated) {
        setLeads((prev) => prev.map((l) => (l.id === id ? updated : l)));
        if (selectedLead?.id === id) setSelectedLead(updated);
        toast.info(`Lead movido para estágio: ${STATUS_CONFIG[newStatus].label}`);
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível mudar o estágio. Tenta outra vez."));
    }
  };

  const handleAdvanceStage = (lead: Lead) => {
    const next = NEXT_STATUS[lead.status];
    if (next) {
      void handleStatusChange(lead.id, next);
    } else {
      toast.info("Este lead já se encontra no estágio final do funil.");
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedLead) return;
    try {
      const updated = await store.updateLead(selectedLead.id, { notes: leadNotes.trim() });
      if (updated) {
        setLeads((prev) => prev.map((l) => (l.id === selectedLead.id ? updated : l)));
        setSelectedLead(updated);
        toast.success("Notas estratégicas gravadas.");
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar as notas. Tenta outra vez."));
    }
  };

  const handleRemoveLead = async (id: string) => {
    try {
      await store.removeLead(id);
      setLeads((prev) => prev.filter((l) => l.id !== id));
      if (selectedLead?.id === id) {
        const remaining = leads.filter((l) => l.id !== id);
        setSelectedLead(remaining[0] ?? null);
      }
      toast.success("Lead removido do pipeline.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível remover este contacto. Tenta outra vez."));
    }
  };

  const copyToClipboard = (text: string, label = "Texto") => {
    void navigator.clipboard?.writeText(text).then(() => {
      toast.success(`${label} copiado para a área de transferência!`);
    });
  };

  // Filtragem de leads
  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      const matchesSearch =
        !searchQuery.trim() ||
        l.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (l.company && l.company.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (l.position && l.position.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (l.email && l.email.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchesStage =
        activeStageFilter === "all" ||
        (activeStageFilter === "new" && l.status === "new") ||
        (activeStageFilter === "nurturing" && l.status === "nurturing") ||
        (activeStageFilter === "contacted" && l.status === "contacted") ||
        (activeStageFilter === "qualified" && (l.status === "qualified" || l.status === "converted"));

      const matchesIcp =
        !icpFilter ||
        (l.position && l.position.toLowerCase().includes(icpFilter.toLowerCase()));

      return matchesSearch && matchesStage && matchesIcp;
    });
  }, [leads, searchQuery, activeStageFilter, icpFilter]);

  // Colunas do Kanban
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

  // Mensagem sugerida dinâmica para o lead selecionado
  const suggestedMessage = useMemo(() => {
    if (!selectedLead) return "";
    return buildSuggestedMessage(selectedLead);
  }, [selectedLead]);

  return (
    <div className="space-y-8 pb-16">
      {/* Top Navigation & Actions Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-outline-variant/30 pb-6">
        <div>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">
            Rede Executiva &amp; Prospeção
          </h1>
          <p className="mt-1 max-w-2xl font-sans text-xs text-on-surface-variant leading-relaxed">
            Social CRM editorial para converter leitores frequentes em conexões bilaterais de alto valor com assistência do Compositor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Alternador de Visão (Kanban vs Lista) */}
          <div className="flex items-center rounded-xl border border-outline-variant/40 bg-surface-container p-1">
            <button
              type="button"
              onClick={() => setViewMode("kanban")}
              className={`flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 py-1 font-sans text-xs transition-colors ${
                viewMode === "kanban"
                  ? "border border-outline-variant/40 bg-surface-container-high font-semibold text-primary shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              <span>Kanban</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 py-1 font-sans text-xs transition-colors ${
                viewMode === "table"
                  ? "border border-outline-variant/40 bg-surface-container-high font-semibold text-primary shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>Lista</span>
            </button>
          </div>

          {/* Atualizar Dados Locais */}
          <button
            type="button"
            onClick={async () => {
              const ok = await loadLeads();
              if (ok) toast.success("Atualizado localmente.");
            }}
            className="group inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-outline-variant/40 bg-surface-container px-3.5 py-2 font-sans text-xs font-medium text-on-surface transition-all hover:border-primary/40 active:scale-[0.98]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-outline transition-transform duration-300 group-hover:rotate-180" />
            <span>Atualizar lista</span>
          </button>

          {/* Botão Novo Lead / Contacto */}
          <button
            type="button"
            data-testid="lead-add-btn"
            onClick={() => setCreateModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary-active active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" />
            <span>Novo Lead / Contacto</span>
          </button>
        </div>
      </div>

      {/* Executive Metric Stats Row (Bento Strip) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="flex flex-col justify-between rounded-xl border border-outline-variant bg-surface-container p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
              Total de Contactos Mapeados
            </span>
            <Users className="h-4 w-4 text-on-surface-variant" />
          </div>
          <div className="flex items-baseline gap-3">
            <span className="font-serif text-3xl font-bold text-on-surface tabular-nums">
              {stats.total}
            </span>
            <span className="inline-flex items-center gap-0.5 font-mono text-xs text-success">
              <Check className="h-3 w-3" /> Monitorização Ativa
            </span>
          </div>
          <p className="mt-2 font-sans text-xs text-on-surface-variant leading-relaxed">
            Perfis indexados com monitorização contínua de interação e afinidade de tópicos.
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-outline-variant bg-surface-container p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
              Leads de Alta Afinidade (Tier 1)
            </span>
            <Flame className="h-4 w-4 text-primary" />
          </div>
          <div className="flex items-baseline gap-3">
            <span className="font-serif text-3xl font-bold text-primary tabular-nums">
              {stats.tier1Count}
            </span>
            <span className="rounded border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-xs text-primary">
              Intenção Detetada
            </span>
          </div>
          <p className="mt-2 font-sans text-xs text-on-surface-variant leading-relaxed">
            Leads de maior potencial estratégico (Tier 1) — os teus alvos de conversão prioritários.
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-outline-variant bg-surface-container p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
              Taxa de Conversão do Funil
            </span>
            <MailCheck className="h-4 w-4 text-success" />
          </div>
          <div className="flex items-baseline gap-3">
            <span className="font-serif text-3xl font-bold text-success tabular-nums">
              {stats.conversionRate}%
            </span>
            <span className="rounded border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-xs text-success">
              Alta Eficácia
            </span>
          </div>
          <p className="mt-2 font-sans text-xs text-on-surface-variant leading-relaxed">
            Convertidos sobre o total de leads do teu funil — métrica real da tua workspace.
          </p>
        </div>
      </div>

      {/* Pipeline Stage Tabs & Filtros Rápidos */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-outline-variant/40 pb-2">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 text-xs">
          <button
            type="button"
            onClick={() => setActiveStageFilter("all")}
            className={`whitespace-nowrap px-3.5 py-2 font-sans transition-colors ${
              activeStageFilter === "all"
                ? "border-b-2 border-primary font-semibold text-primary"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            Todos <span className="ml-1 font-mono text-xs text-on-surface-variant">{leads.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveStageFilter("new")}
            className={`whitespace-nowrap px-3.5 py-2 font-sans transition-colors ${
              activeStageFilter === "new"
                ? "border-b-2 border-primary font-semibold text-primary"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            Descoberta{" "}
            <span className="ml-1 font-mono text-xs text-on-surface-variant">
              {leads.filter((l) => l.status === "new").length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveStageFilter("nurturing")}
            className={`whitespace-nowrap px-3.5 py-2 font-sans transition-colors ${
              activeStageFilter === "nurturing"
                ? "border-b-2 border-primary font-semibold text-primary"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            Aquecimento{" "}
            <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary">
              {leads.filter((l) => l.status === "nurturing").length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveStageFilter("contacted")}
            className={`whitespace-nowrap px-3.5 py-2 font-sans transition-colors ${
              activeStageFilter === "contacted"
                ? "border-b-2 border-primary font-semibold text-primary"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            Abordagem Realizada{" "}
            <span className="ml-1 font-mono text-xs text-on-surface-variant">
              {leads.filter((l) => l.status === "contacted").length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveStageFilter("qualified")}
            className={`whitespace-nowrap px-3.5 py-2 font-sans transition-colors ${
              activeStageFilter === "qualified"
                ? "border-b-2 border-primary font-semibold text-primary"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            Oportunidade / Conexão{" "}
            <span className="ml-1 font-mono text-xs text-on-surface-variant">
              {leads.filter((l) => l.status === "qualified" || l.status === "converted").length}
            </span>
          </button>
        </div>

        {/* Filtros de ICP e Pesquisa */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <label htmlFor="leads-search" className="sr-only">
              Pesquisar leads
            </label>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-on-surface-variant" />
            <input
              id="leads-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar leads..."
              className="w-48 rounded-xl border border-outline-variant bg-surface-container py-1.5 pl-8 pr-3 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs text-on-surface-variant">
            <span className="font-mono text-xs uppercase text-on-surface-variant">ICP:</span>
            {["Founder", "VP", "CTO", "Head"].map((icp) => (
              <button
                key={icp}
                type="button"
                onClick={() => setIcpFilter(icpFilter === icp ? null : icp)}
                className={`min-h-[28px] rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-error/40 bg-error/10 p-4 text-xs text-error"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadLeads()}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-error/40 bg-surface px-3 py-1.5 font-semibold text-error transition-colors hover:bg-error/10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Tentar novamente</span>
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MAIN VIEW: KANBAN COM DRAWER LATERAL OU MODO TABELA                       */}
      {/* ========================================================================= */}
      <section aria-labelledby="leads-funnel-heading">
        <h2 id="leads-funnel-heading" className="sr-only">
          Funil de leads
        </h2>
      {viewMode === "kanban" ? (
        <div className="flex flex-col xl:flex-row items-start gap-6">
          {/* Quadro Kanban de 4 Colunas (2 colunas em xl quando drawer aberto para evitar esmagamento) */}
          <div
            className={`min-w-0 flex-1 w-full grid grid-cols-1 md:grid-cols-2 gap-4 items-start ${
              selectedLead ? "2xl:grid-cols-4" : "xl:grid-cols-4"
            }`}
          >
            {/* Coluna 1: Descoberta */}
            <div className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-3">
              <div className="flex items-center justify-between px-1 py-1">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-outline" />
                  <h3 className="font-sans text-xs font-semibold text-on-surface">
                    Descoberta
                  </h3>
                  <span className="rounded bg-surface-container px-1.5 py-0.5 font-mono text-xs text-on-surface-variant">
                    {kanbanColumns.descoberta.length}
                  </span>
                </div>
              </div>

              {kanbanColumns.descoberta.map((lead) => (
                <LeadCard
                  key={lead.id}
                  lead={lead}
                  isSelected={selectedLead?.id === lead.id}
                  onSelect={() => setSelectedLead(lead)}
                  onAdvance={() => handleAdvanceStage(lead)}
                  onCopy={() => copyToClipboard(buildSuggestedMessage(lead), "Gancho de abordagem")}
                />
              ))}

              {kanbanColumns.descoberta.length === 0 && (
                <div className="py-8 text-center text-xs text-on-surface-variant border border-dashed border-outline-variant rounded-xl">
                  Nenhum lead em descoberta
                </div>
              )}
            </div>

            {/* Coluna 2: Aquecimento (Coluna em Destaque) */}
            <div className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-surface-container-low p-3">
              <div className="flex items-center justify-between border-b border-primary/20 px-1 py-1 pb-2">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  <h3 className="font-sans text-xs font-bold text-primary">Aquecimento</h3>
                  <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary">
                    {kanbanColumns.aquecimento.length}
                  </span>
                </div>
                <span className="font-mono text-xs uppercase tracking-wider text-primary">
                  Foco
                </span>
              </div>

              {kanbanColumns.aquecimento.map((lead) => (
                <LeadCard
                  key={lead.id}
                  lead={lead}
                  isSelected={selectedLead?.id === lead.id}
                  onSelect={() => setSelectedLead(lead)}
                  onAdvance={() => handleAdvanceStage(lead)}
                  onCopy={() => copyToClipboard(buildSuggestedMessage(lead), "Gancho de abordagem")}
                />
              ))}

              {kanbanColumns.aquecimento.length === 0 && (
                <div className="py-8 text-center text-xs text-on-surface-variant border border-dashed border-outline-variant rounded-xl">
                  Nenhum lead em aquecimento
                </div>
              )}
            </div>

            {/* Coluna 3: Abordagem Realizada */}
            <div className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-3">
              <div className="flex items-center justify-between px-1 py-1">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-secondary" />
                  <h3 className="font-sans text-xs font-semibold text-on-surface">
                    Abordagem Realizada
                  </h3>
                  <span className="rounded bg-surface-container px-1.5 py-0.5 font-mono text-xs text-on-surface-variant">
                    {kanbanColumns.abordagem.length}
                  </span>
                </div>
              </div>

              {kanbanColumns.abordagem.map((lead) => (
                <LeadCard
                  key={lead.id}
                  lead={lead}
                  isSelected={selectedLead?.id === lead.id}
                  onSelect={() => setSelectedLead(lead)}
                  onAdvance={() => handleAdvanceStage(lead)}
                  onCopy={() => copyToClipboard(buildSuggestedMessage(lead), "Gancho de abordagem")}
                />
              ))}

              {kanbanColumns.abordagem.length === 0 && (
                <div className="py-8 text-center text-xs text-on-surface-variant border border-dashed border-outline-variant rounded-xl">
                  Nenhum lead contactado
                </div>
              )}
            </div>

            {/* Coluna 4: Oportunidade / Conexão */}
            <div className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-3">
              <div className="flex items-center justify-between px-1 py-1">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-success" />
                  <h3 className="font-sans text-xs font-semibold text-on-surface">
                    Oportunidade / Chamada
                  </h3>
                  <span className="rounded border border-success/30 bg-success/10 px-1.5 py-0.5 font-mono text-xs text-success">
                    {kanbanColumns.oportunidade.length}
                  </span>
                </div>
              </div>

              {kanbanColumns.oportunidade.map((lead) => (
                <LeadCard
                  key={lead.id}
                  lead={lead}
                  isSelected={selectedLead?.id === lead.id}
                  onSelect={() => setSelectedLead(lead)}
                  onAdvance={() => handleAdvanceStage(lead)}
                  onCopy={() => copyToClipboard(buildSuggestedMessage(lead), "Gancho de abordagem")}
                />
              ))}

              {kanbanColumns.oportunidade.length === 0 && (
                <div className="py-8 text-center text-xs text-outline border border-dashed border-outline-variant/30 rounded-xl">
                  Nenhuma oportunidade ainda
                </div>
              )}
            </div>
          </div>

          {/* ========================================================================= */}
          {/* SLIDE-OUT PROFILE DRAWER (Painel Lateral de Inspeção & CRM)                */}
          {/* ========================================================================= */}
          {selectedLead && (
            <aside
              aria-labelledby="lead-drawer-heading"
              className="w-full xl:w-[380px] xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto shrink-0 rounded-2xl border border-outline-variant bg-surface-container p-5 space-y-5 xl:sticky xl:top-20"
            >
              <h2 id="lead-drawer-heading" className="sr-only">
                Perfil do lead selecionado
              </h2>
              {/* Drawer Header */}
              <div className="flex items-start justify-between gap-2 border-b border-outline-variant/40 pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/10 font-serif text-lg font-bold text-primary">
                    {selectedLead.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-serif text-base font-bold text-on-surface truncate">
                        {selectedLead.name}
                      </h3>
                      <span className="rounded bg-primary/10 border border-primary/20 px-1.5 py-0.5 font-mono text-xs font-semibold text-primary">
                        in
                      </span>
                    </div>
                    <p className="font-sans text-xs text-on-surface-variant truncate">
                      {[selectedLead.position, selectedLead.company].filter(Boolean).join(" @ ") ||
                        "Lead Executivo"}
                    </p>
                    {selectedLead.email && (
                      <p className="font-mono text-xs text-on-surface-variant truncate">{selectedLead.email}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDeletingLeadId(selectedLead.id)}
                    title="Remover lead"
                    aria-label={`Remover ${selectedLead.name}`}
                    className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg p-1.5 text-on-surface-variant hover:bg-error/10 hover:text-error transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedLead(null)}
                    title="Fechar painel do lead"
                    aria-label="Fechar painel do lead"
                    className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Affinity Gauge & Metrics Card */}
              <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                      Afinidade (heurística offline)
                    </span>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-serif text-3xl font-bold text-success tabular-nums">
                        {TIER_AFFINITY[selectedLead.tier].score}
                      </span>
                      <span className="font-mono text-xs text-on-surface-variant">/ 100</span>
                    </div>
                  </div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-success/30 bg-success/10 text-success">
                    <Sparkles className="h-6 w-6" />
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-outline-variant/40 pt-2 font-sans text-xs">
                  <div className="flex justify-between items-center text-on-surface-variant">
                    <span>Estágio do Funil:</span>
                    <span className="font-mono text-xs font-semibold text-primary">
                      {STATUS_CONFIG[selectedLead.status].label}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-on-surface-variant">
                    <span>Origem do Contacto:</span>
                    <span className="font-mono text-xs text-on-surface">
                      {SOURCE_LABEL[selectedLead.source]}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-on-surface-variant">
                    <span>Prioridade:</span>
                    <span className="font-mono text-xs text-success font-medium">
                      Tier {selectedLead.tier} · {TIER_AFFINITY[selectedLead.tier].label}
                    </span>
                  </div>
                </div>
              </div>

              {/* Abordagem The Architect (Mensagem de Prospeção Sugerida) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-primary font-sans text-xs font-semibold">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Abordagem The Architect</span>
                  </div>
                  <span className="rounded border border-outline-variant bg-surface-container-high px-2 py-0.5 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                    Gancho Pessoal
                  </span>
                </div>

                <div className="rounded-xl border border-primary/30 bg-surface-container-low p-3 space-y-2.5">
                  <p className="font-serif text-xs italic leading-relaxed text-on-surface">
                    "{suggestedMessage}"
                  </p>

                  <div className="flex items-center justify-between border-t border-outline-variant/40 pt-2">
                    <button
                      type="button"
                      onClick={() => copyToClipboard(suggestedMessage, "Mensagem")}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar Mensagem</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleStatusChange(selectedLead.id, "contacted")}
                      className="inline-flex items-center gap-1 font-mono text-xs text-on-surface-variant hover:text-success transition-colors"
                      title="Marcar como abordado"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Marcar Enviada</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Timeline de Interações Recentes */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-sans text-xs font-semibold text-on-surface">
                    Histórico
                  </span>
                </div>

                <div className="relative space-y-3 border-l border-outline-variant pl-3.5 ml-1 pt-1 text-xs">
                  {/* CRM-08: o evento "Reagiu e visualizou publicação sobre
                      autonomia de equipas" era hardcoded e idêntico para todos
                      os leads — removido. Só se mostra o que existe: a última
                      abordagem (CRM-03) e a criação. */}
                  {selectedLead.lastContactAt && (
                    <div className="relative">
                      <span className="absolute -left-[19px] top-1 h-2 w-2 rounded-full border-2 border-surface bg-primary" />
                      <span className="font-mono text-xs text-on-surface-variant uppercase">
                        Última abordagem
                      </span>
                      <p className="mt-0.5 text-on-surface font-sans">
                        {new Date(selectedLead.lastContactAt).toLocaleDateString("pt-PT")} — lead marcado como abordado.
                      </p>
                    </div>
                  )}

                  <div className="relative">
                    <span className="absolute -left-[19px] top-1 h-2 w-2 rounded-full border-2 border-surface bg-outline" />
                    <span className="font-mono text-xs text-on-surface-variant uppercase">
                      Criado em {new Date(selectedLead.createdAt).toLocaleDateString("pt-PT")}
                    </span>
                    <p className="mt-0.5 text-on-surface-variant font-sans">
                      Adicionado ao pipeline via {SOURCE_LABEL[selectedLead.source].toLowerCase()}.
                    </p>
                  </div>
                </div>
              </div>

              {/* Notas Estratégicas Privadas */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="lead-drawer-notes" className="flex items-center gap-1.5 font-sans text-xs font-medium text-on-surface">
                    <Lock className="h-3 w-3 text-on-surface-variant" />
                    <span>Notas Estratégicas Privadas</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleSaveNotes}
                    className="min-h-[28px] px-1 font-mono text-xs text-primary hover:underline"
                  >
                    Guardar
                  </button>
                </div>
                <textarea
                  id="lead-drawer-notes"
                  rows={2}
                  value={leadNotes}
                  onChange={(e) => setLeadNotes(e.target.value)}
                  onBlur={handleSaveNotes}
                  placeholder="Adiciona anotações, dores do decisor ou notas de call..."
                  className="w-full rounded-xl border border-outline-variant bg-surface-container-low p-2.5 font-sans text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary resize-none"
                />
              </div>

              {/* Bottom Drawer Actions */}
              <div className="flex items-center gap-2 pt-2 border-t border-outline-variant/40">
                {selectedLead.linkedinUrl && (
                  <a
                    href={selectedLead.linkedinUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-low py-2 font-sans text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-on-surface-variant" />
                    <span>Abrir LinkedIn</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => handleAdvanceStage(selectedLead)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary py-2 font-sans text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-active transition-colors active:scale-[0.98]"
                >
                  <span>Avançar Estágio</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </aside>
          )}
        </div>
      ) : (
        /* ========================================================================= */
        /* MODO LISTA / TABELA                                                       */
        /* ========================================================================= */
        <div className="overflow-x-auto rounded-2xl border border-outline-variant bg-surface-container">
          <table className="w-full min-w-[650px] text-left text-xs">
            <thead className="border-b border-outline-variant bg-surface-container-low font-mono text-xs uppercase tracking-wider text-on-surface-variant">
              <tr>
                <th className="px-5 py-3.5">Nome & Perfil</th>
                <th className="px-5 py-3.5">Empresa & Cargo</th>
                <th className="px-5 py-3.5">Prioridade / Afinidade</th>
                <th className="px-5 py-3.5">Origem</th>
                <th className="px-5 py-3.5">Estágio</th>
                <th className="px-5 py-3.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/40 font-sans">
              {filteredLeads.map((lead) => (
                <tr
                  key={lead.id}
                  onClick={() => setSelectedLead(lead)}
                  className={`cursor-pointer transition-colors ${
                    selectedLead?.id === lead.id
                      ? "bg-surface-container-high"
                      : "hover:bg-surface-container-low"
                  }`}
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 font-serif font-bold text-primary">
                        {lead.name.charAt(0)}
                      </div>
                      <div>
                        <span className="font-semibold text-on-surface block">{lead.name}</span>
                        {lead.email && <span className="font-mono text-xs text-on-surface-variant">{lead.email}</span>}
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-on-surface-variant">
                    <span className="block font-medium text-on-surface">{lead.position || "—"}</span>
                    <span className="text-xs text-on-surface-variant">{lead.company || "—"}</span>
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs ${
                        TIER_AFFINITY[lead.tier].color
                      }`}
                    >
                      Tier {lead.tier} · {TIER_AFFINITY[lead.tier].score}%
                    </span>
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-on-surface-variant">
                    {SOURCE_LABEL[lead.source]}
                  </td>
                  <td className="px-5 py-3">
                    <select
                      value={lead.status}
                      aria-label={`Estágio de ${lead.name}`}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => void handleStatusChange(lead.id, e.target.value as LeadStatus)}
                      className="min-h-[32px] rounded-lg border border-outline-variant/40 bg-surface-container-low px-2 py-1 font-sans text-xs text-on-surface focus:border-primary"
                    >
                      {Object.keys(STATUS_CONFIG).map((st) => (
                        <option key={st} value={st}>
                          {STATUS_CONFIG[st as LeadStatus].label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      aria-label={`Remover ${lead.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingLeadId(lead.id);
                      }}
                      className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded p-1 text-outline hover:text-error transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </section>

      {/* ========================================================================= */}
      {/* MODAL / DRAWER DE NOVO LEAD                                                */}
      {/* ========================================================================= */}
      {createModalOpen && (
        <>
          <div
            onClick={() => setCreateModalOpen(false)}
            className="fixed inset-0 z-50 bg-on-surface/40"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <div className="w-full max-w-lg rounded-2xl border border-outline-variant bg-surface-container p-6 shadow-md space-y-5">
              <div className="flex items-center justify-between border-b border-outline-variant/40 pb-4">
                <div className="flex items-center gap-2">
                  <UserPlus className="h-5 w-5 text-primary" />
                  <h2 id="modal-title" className="font-serif text-lg font-bold text-on-surface">
                    Adicionar Novo Lead Executivo
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  aria-label="Fechar modal"
                  className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg p-1 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-4 text-xs">
                <div>
                  <label htmlFor="lead-name" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                    Nome Completo *
                  </label>
                  <input
                    id="lead-name"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Ex: Marta Silveira"
                    data-testid="lead-name"
                    className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="lead-company" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                      Empresa
                    </label>
                    <input
                      id="lead-company"
                      value={formCompany}
                      onChange={(e) => setFormCompany(e.target.value)}
                      placeholder="Ex: FinScale Technologies"
                      data-testid="lead-company"
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                    />
                  </div>

                  <div>
                    <label htmlFor="lead-position" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                      Cargo / Função
                    </label>
                    <input
                      id="lead-position"
                      value={formPosition}
                      onChange={(e) => setFormPosition(e.target.value)}
                      placeholder="Ex: VP of Product"
                      data-testid="lead-position"
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="lead-email" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                      Email Corporativo
                    </label>
                    <input
                      id="lead-email"
                      type="email"
                      value={formEmail}
                      onChange={(e) => setFormEmail(e.target.value)}
                      placeholder="marta@finscale.io"
                      data-testid="lead-email"
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                    />
                  </div>

                  <div>
                    <label htmlFor="lead-linkedin" className="mb-1 block font-mono text-xs uppercase tracking-wider text-on-surface">
                      Perfil LinkedIn
                    </label>
                    <input
                      id="lead-linkedin"
                      value={formLinkedinUrl}
                      onChange={(e) => setFormLinkedinUrl(e.target.value)}
                      placeholder="https://linkedin.com/in/marta"
                      data-testid="lead-linkedin"
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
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
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-xs text-on-surface focus:border-primary"
                    >
                      {(Object.keys(SOURCE_LABEL) as LeadSource[]).map((s) => (
                        <option key={s} value={s}>
                          {SOURCE_LABEL[s]}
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
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-xs text-on-surface focus:border-primary"
                    >
                      <option value={1}>Tier 1 · Alta afinidade (92%)</option>
                      <option value={2}>Tier 2 · Médio potencial (78%)</option>
                      <option value={3}>Tier 3 · A monitorizar (55%)</option>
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
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="Contexto da interação, comentários ou interesses..."
                    className="w-full rounded-xl border border-outline-variant bg-surface-container-low p-2.5 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary resize-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-outline-variant/40 pt-4">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="rounded-xl border border-outline-variant px-4 py-2 font-sans text-xs font-medium text-on-surface-variant hover:bg-surface-container-high transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void handleAddLead()}
                  className="rounded-xl bg-primary px-5 py-2 font-sans text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-active transition-colors active:scale-[0.98]"
                >
                  Adicionar Lead
                </button>
              </div>
            </div>
          </div>
        </>
      )}
      <ConfirmDialog
        open={deletingLeadId !== null}
        title="Remover lead do pipeline?"
        description="Este lead será removido permanentemente do teu pipeline. Esta ação não pode ser revertida."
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
  const affinity = TIER_AFFINITY[lead.tier];

  return (
    <div
      className={`group relative rounded-xl p-3.5 space-y-3 transition-colors duration-150 ${
        isSelected
          ? "border-2 border-primary bg-surface-container"
          : "border border-outline-variant bg-surface-container hover:border-outline"
      }`}
    >
      {isSelected && (
        <div className="absolute -top-2.5 right-3 rounded bg-primary px-2 py-0.5 font-mono text-xs uppercase font-semibold text-primary-foreground">
          Selecionado
        </div>
      )}

      {/* Seleção do lead acessível por teclado (sem aninhar botões) */}
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={isSelected}
        className="w-full space-y-3 text-left"
      >
        {/* Card Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-high font-serif text-sm font-bold text-primary">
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
                {lead.company ? `@ ${lead.company}` : "LinkedIn Connection"}
              </p>
            </div>
          </div>

          <span
            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-xs font-semibold border ${affinity.color}`}
          >
            {affinity.score}%
          </span>
        </div>

        {/* Context note / interaction snippet */}
        <div className="rounded-lg border border-outline-variant/60 bg-surface-container-low p-2 text-xs text-on-surface-variant flex items-start gap-1.5">
          <Sparkles className="h-3 w-3 text-primary shrink-0 mt-0.5" />
          <p className="line-clamp-2 leading-relaxed">
            {lead.notes || `Interação recente via ${SOURCE_LABEL[lead.source].toLowerCase()}. Gancho contextual disponível.`}
          </p>
        </div>
      </button>

      {/* Action Row */}
      <div className="flex items-center justify-between border-t border-outline-variant/40 pt-2 text-xs">
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex min-h-[28px] items-center gap-1 font-sans text-xs font-semibold text-primary hover:text-primary-active transition-colors"
        >
          <Copy className="h-3 w-3" />
          <span>Copiar Gancho</span>
        </button>

        <button
          type="button"
          onClick={onAdvance}
          title="Avançar para o próximo estágio"
          className="inline-flex min-h-[28px] items-center gap-0.5 font-mono text-xs text-on-surface-variant hover:text-on-surface transition-colors"
        >
          <span>Avançar</span>
          <ChevronRight className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
