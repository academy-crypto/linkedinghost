import { useEffect, useMemo, useState } from "react";
import {
  Users,
  UserPlus,
  ExternalLink,
  Clock,
  AlertTriangle,
  CheckCircle2,
  MessageSquare,
  Sparkles,
  Search,
  Trash2,
  Edit2,
  Plus,
  RefreshCw,
  Send,
  Calendar,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { useToast } from "./components/ToastProvider";
import { mensagemDeErro } from "./lib/copy";
import ConfirmDialog from "./components/ConfirmDialog";
import {
  suggestNextAction,
  type NetworkingSuggestion,
} from "./lib/networkingSuggestions";
import {
  APPROACH_MIN_COMMENT_DAYS,
  canRequestConnection,
  type Contact,
  type ContactPriority,
  type ContactTier,
  type ContactConnectionPhase,
  type LeadTier,
} from "@ghost/domain";

/**
 * CRM de Contactos & Pipeline de Relacionamento (PRD P1 + RF-4.1 + RF-4.2).
 * Implementa o protocolo de Aquecimento de Relação / Engajamento Prévio, Tiers de relacionamento,
 * alertas automáticos de inatividade (7 dias) e integração com Leads.
 */

export const TIER_CONFIG: Record<
  ContactTier,
  { label: string; badge: string; border: string; desc: string }
> = {
  1: {
    label: "Tier 1 · Elite",
    badge: "bg-warning/10 text-warning border-warning/30",
    border: "border-outline-variant",
    desc: "Alvos estratégicos C-Level e decisores principais.",
  },
  2: {
    label: "Tier 2 · Nicho",
    badge: "bg-primary/10 text-primary border-primary/30",
    border: "border-outline-variant",
    desc: "Pares do setor, influenciadores e potenciais parceiros.",
  },
  3: {
    label: "Tier 3 · Suporte",
    badge: "bg-surface-container-low text-on-surface-variant border-outline-variant",
    border: "border-outline-variant",
    desc: "Comunidade alargada e amplificadores de conteúdo.",
  },
};

export const PHASE_CONFIG: Record<
  ContactConnectionPhase,
  { label: string; badgeClass: string; icon: typeof Clock }
> = {
  observing: {
    label: "A Observar",
    badgeClass: "bg-surface-container-low text-on-surface-variant border-outline-variant",
    icon: Clock,
  },
  commenting: {
    label: "Engajamento Prévio (Comentários)",
    badgeClass: "bg-primary/10 text-primary border-primary/30",
    icon: MessageSquare,
  },
  connect_requested: {
    label: "Convite Enviado",
    badgeClass: "bg-secondary/10 text-secondary border-secondary/30",
    icon: Send,
  },
  connected: {
    label: "Conectado",
    badgeClass: "bg-success/10 text-success border-success/30",
    icon: CheckCircle2,
  },
  relationship: {
    label: "Relação Ativa & Follow-up",
    badgeClass: "bg-success/10 text-success border-success/40 font-semibold",
    icon: Sparkles,
  },
};

export const PRIORITY_CONFIG: Record<ContactPriority, { label: string; color: string }> = {
  high: { label: "Alta", color: "bg-warning/10 text-warning border border-warning/30" },
  medium: { label: "Média", color: "bg-secondary/10 text-secondary border border-secondary/30" },
  low: { label: "Baixa", color: "bg-surface-container-low text-on-surface-variant border border-outline-variant" },
};

/**
 * CONTACTS-01 — mapeamento EXPLÍCITO de tiers na ponte Contacto → Lead.
 * As duas escalas são independentes (tier do contacto = profundidade da
 * relação; tier do lead = potencial de conversão), por isso a cópia cega do
 * valor era um defeito latente: só funcionava por coincidência de ambas
 * usarem 1/2/3 na mesma ordem de valor estratégico (Elite → alto potencial,
 * comunidade → a monitorizar). Mapear à mão documenta a intenção.
 */
const CONTACT_TO_LEAD_TIER: Record<ContactTier, LeadTier> = {
  1: 1,
  2: 2,
  3: 3,
};

interface ContactsPageProps {
  onConvertToLead?: (contact: Contact) => void;
  onNavigateToLeads?: () => void;
}

export default function ContactsPage({ onConvertToLead, onNavigateToLeads }: ContactsPageProps) {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const toast = useToast();

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Confirmação de eliminação
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; name: string } | null>(null);

  // Filtros e pesquisa
  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [phaseFilter, setPhaseFilter] = useState<string>("all");
  const [onlyInactive, setOnlyInactive] = useState(false);

  // Modal de criação / edição
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);

  // Campos do formulário
  const [formName, setFormName] = useState("");
  const [formCompany, setFormCompany] = useState("");
  const [formRole, setFormRole] = useState("");
  const [formLinkedinUrl, setFormLinkedinUrl] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formTags, setFormTags] = useState("");
  const [formPriority, setFormPriority] = useState<ContactPriority>("medium");
  const [formTier, setFormTier] = useState<ContactTier>(2);
  const [formPhase, setFormPhase] = useState<ContactConnectionPhase>("observing");
  const [formNotes, setFormNotes] = useState("");

  useEffect(() => {
    if (!ws) {
      setContacts([]);
      setLoading(false);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void store
      .listContacts(ws.id)
      .then((list) => {
        if (cancelled) return;
        setContacts(list);
      })
      .catch((e) => {
        if (cancelled) return;
        const message = mensagemDeErro(e, "Não foi possível carregar a lista de contactos.");
        setLoadError(message);
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store, reloadNonce]);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsModalOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isModalOpen]);

  const handleReload = () => setReloadNonce((n) => n + 1);

  // Abre modal para criação
  const handleOpenCreate = () => {
    setEditingContact(null);
    setFormName("");
    setFormCompany("");
    setFormRole("");
    setFormLinkedinUrl("");
    setFormEmail("");
    setFormTags("");
    setFormPriority("medium");
    setFormTier(2);
    setFormPhase("observing");
    setFormNotes("");
    setIsModalOpen(true);
  };

  // Abre modal para edição
  const handleOpenEdit = (contact: Contact) => {
    setEditingContact(contact);
    setFormName(contact.name);
    setFormCompany(contact.company ?? "");
    setFormRole(contact.role ?? "");
    setFormLinkedinUrl(contact.linkedinUrl ?? "");
    setFormEmail(contact.email ?? "");
    setFormTags(contact.tags.join(", "));
    setFormPriority(contact.priority);
    setFormTier(contact.tier);
    setFormPhase(contact.connectionPhase);
    setFormNotes(contact.notes ?? "");
    setIsModalOpen(true);
  };

  const handleSaveContact = async () => {
    if (!ws || !formName.trim()) {
      toast.warning("Indica pelo menos o nome do contacto.");
      return;
    }

    // CRM-06: RF-4.2 é uma restrição de sistema, não sugestão. A única write
    // path de fase na UI é este modal — validar a transição (e a criação direta)
    // para "connect_requested" com o guard. Só se isenta um contacto já em fase
    // de convite (ou além) ao editar outros campos.
    const previousPhase: ContactConnectionPhase = editingContact?.connectionPhase ?? "observing";
    const alreadyRequestedOrBeyond =
      editingContact !== null &&
      (previousPhase === "connect_requested" ||
        previousPhase === "connected" ||
        previousPhase === "relationship");
    if (formPhase === "connect_requested" && !alreadyRequestedOrBeyond) {
      const decision = canRequestConnection({
        contact: {
          tier: formTier,
          connectionPhase: previousPhase,
          commentActivityStartedAt: editingContact?.commentActivityStartedAt ?? null,
        },
      });
      if (!decision.allowed) {
        toast.warning(`Não é possível pedir conexão ainda: ${decision.reason}.`);
        return;
      }
    }

    try {
      const tags = formTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      const contactData = {
        id: editingContact ? editingContact.id : crypto.randomUUID(),
        workspaceId: ws.id,
        name: formName.trim(),
        company: formCompany.trim() || undefined,
        role: formRole.trim() || undefined,
        linkedinUrl: formLinkedinUrl.trim() || undefined,
        email: formEmail.trim() || undefined,
        tags,
        priority: formPriority,
        tier: formTier,
        connectionPhase: formPhase,
        notes: formNotes.trim() || undefined,
        // CONTACTS-05: ao SAIR de "commenting" o relógio dos 14 dias perde
        // sentido — limpar o timestamp para não contar dias de um ciclo que
        // foi interrompido (antes a data antiga ficava retida).
        commentActivityStartedAt:
          formPhase === "commenting"
            ? (editingContact?.commentActivityStartedAt ?? new Date().toISOString())
            : null,
        // CRM-07: criar contacto NÃO conta como intereração — antes o
        // alerta de 7 dias ficava a contar desde a criação de um contacto
        // que nunca foi abordado ("0d sem interação").
        lastInteractionAt: editingContact ? editingContact.lastInteractionAt : null,
      };

      const saved = await store.upsertContact(contactData);

      setContacts((prev) => {
        const filtered = prev.filter((c) => c.id !== saved.id);
        return [...filtered, saved].sort((a, b) => a.name.localeCompare(b.name));
      });

      setIsModalOpen(false);
      toast.success(
        editingContact
          ? "Contacto atualizado com sucesso."
          : "Contacto adicionado à tua rede com sucesso.",
      );
    } catch (e) {
      toast.error(mensagemDeErro(e, "Erro ao guardar contacto."));
    }
  };

  const handleRemove = async (id: string, name: string) => {
    // Abre o ConfirmDialog em vez de window.confirm
    setConfirmDelete({ id, name });
  };

  const handleConfirmRemove = async () => {
    if (!confirmDelete) return;
    const { id, name } = confirmDelete;
    setConfirmDelete(null);
    try {
      await store.removeContact(id);
      setContacts((prev) => prev.filter((c) => c.id !== id));
      toast.info(`Contacto "${name}" removido.`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível remover o contacto."));
    }
  };

  // Registar interação imediata (atualiza lastInteractionAt e inicia comentários se aplicável)
  const handleRecordInteraction = async (contact: Contact, type: "comment" | "dm" | "meeting") => {
    try {
      const now = new Date().toISOString();
      const updated = await store.upsertContact({
        ...contact,
        lastInteractionAt: now,
        lastDMAt: type === "dm" ? now : contact.lastDMAt,
        commentActivityStartedAt:
          type === "comment" && !contact.commentActivityStartedAt
            ? now
            : contact.commentActivityStartedAt,
        connectionPhase:
          type === "comment" && contact.connectionPhase === "observing"
            ? "commenting"
            : contact.connectionPhase,
      });

      setContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      toast.success(`Interação registada com ${contact.name}!`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível registar a interação."));
    }
  };

  // Promover contacto diretamente para o pipeline de Leads
  const handlePromoteToLead = async (contact: Contact) => {
    if (!ws) return;
    try {
      await store.createLead({
        workspaceId: ws.id,
        name: contact.name,
        company: contact.company,
        position: contact.role,
        linkedinUrl: contact.linkedinUrl,
        email: contact.email,
        source: "manual",
        tier: CONTACT_TO_LEAD_TIER[contact.tier],
        notes: `Promovido de Contacto da Rede. ${contact.notes ? `Notas: ${contact.notes}` : ""}`,
      });

      toast.success(
        `"${contact.name}" foi promovido a Oportunidade no funil de Leads!`,
      );

      if (onConvertToLead) {
        onConvertToLead(contact);
      } else if (onNavigateToLeads) {
        onNavigateToLeads();
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível converter em lead."));
    }
  };

  // Cálculos de Aquecimento de Relação e Alertas
  const contactAnalysis = useMemo(() => {
    const nowMs = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    return contacts.map((c) => {
      const suggestion: NetworkingSuggestion = suggestNextAction(c);

      // Cálculo de dias de atividade de comentários
      let commentDays = 0;
      if (c.commentActivityStartedAt) {
        const startMs = new Date(c.commentActivityStartedAt).getTime();
        commentDays = Math.max(0, Math.floor((nowMs - startMs) / (24 * 60 * 60 * 1000)));
      }

      // Alerta de 7 dias sem interação
      let isInactive = false;
      let daysSinceInteraction = 0;
      if (c.lastInteractionAt) {
        const lastMs = new Date(c.lastInteractionAt).getTime();
        const elapsedMs = nowMs - lastMs;
        // CONTACTS-04: o limiar é a constante sevenDaysMs (antes um magic
        // number `>= 7` duplicava a constante morta acima).
        isInactive = elapsedMs >= sevenDaysMs;
        daysSinceInteraction = Math.floor(elapsedMs / (24 * 60 * 60 * 1000));
      } else {
        // Se nunca interagiu e não está em "observing", considera inativo
        isInactive = c.connectionPhase !== "observing";
      }

      return {
        contact: c,
        suggestion,
        commentDays,
        isInactive,
        daysSinceInteraction,
      };
    });
  }, [contacts]);

  // Estatísticas de Relacionamento
  const stats = useMemo(() => {
    const total = contacts.length;
    const tier1 = contacts.filter((c) => c.tier === 1).length;
    const commenting = contacts.filter((c) => c.connectionPhase === "commenting").length;
    const readyToConnect = contactAnalysis.filter(
      (item) =>
        item.contact.connectionPhase === "commenting" &&
        item.suggestion.allowed === true,
    ).length;
    const inactiveCount = contactAnalysis.filter((item) => item.isInactive).length;

    return { total, tier1, commenting, readyToConnect, inactiveCount };
  }, [contacts, contactAnalysis]);

  // Filtragem
  const filteredItems = useMemo(() => {
    return contactAnalysis.filter((item) => {
      const c = item.contact;
      const matchesSearch =
        !searchQuery ||
        c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.company && c.company.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (c.role && c.role.toLowerCase().includes(searchQuery.toLowerCase())) ||
        c.tags.some((t) => t.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchesTier = tierFilter === "all" || c.tier.toString() === tierFilter;
      const matchesPhase = phaseFilter === "all" || c.connectionPhase === phaseFilter;
      const matchesInactive = !onlyInactive || item.isInactive;

      return matchesSearch && matchesTier && matchesPhase && matchesInactive;
    });
  }, [contactAnalysis, searchQuery, tierFilter, phaseFilter, onlyInactive]);

  return (
    <div className="space-y-6 pb-12">
      {/* Barra de Título & Ações Principais */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-outline-variant/30 pb-5">
        <div>
          <h1 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-on-surface">
            Contactos Estratégicos &amp; Networking
          </h1>
          <p className="mt-1 text-xs text-on-surface-variant max-w-2xl leading-relaxed">
            Aquecimento de Relação / Engajamento Prévio orientado pelo protocolo dos 14 dias de comentários prévios,
            alocação em Tiers e alertas de cadência para conexões C-Level.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleReload}
            className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-outline-variant/40 bg-surface-container px-3.5 py-2 text-xs font-medium text-on-surface hover:border-primary/40 transition-all"
          >
            <RefreshCw className="h-3.5 w-3.5 text-outline" />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            onClick={handleOpenCreate}
            data-testid="contact-add-btn"
            className="inline-flex min-h-[36px] items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-active transition-colors active:scale-[0.98]"
          >
            <UserPlus className="h-4 w-4" />
            <span>Novo Contacto</span>
          </button>
        </div>
      </div>

      {/* Cartões de Indicadores Estratégicos */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-xl bg-surface-container border border-outline-variant">
          <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
            Total na Rede
          </span>
          <p className="text-xl font-bold font-serif text-on-surface mt-1 tabular-nums">{stats.total}</p>
          <span className="text-xs text-on-surface-variant">Contactos monitorizados</span>
        </div>

        <div className="p-3.5 rounded-xl bg-surface-container border border-outline-variant">
          <span className="font-mono text-xs uppercase tracking-wider text-warning">
            Tier 1 Elite
          </span>
          <p className="text-xl font-bold font-serif text-warning mt-1 tabular-nums">{stats.tier1}</p>
          <span className="text-xs text-on-surface-variant">Alvos de maior valor</span>
        </div>

        <div className="p-3.5 rounded-xl bg-surface-container border border-outline-variant">
          <span className="font-mono text-xs uppercase tracking-wider text-primary">
            Engajamento Prévio
          </span>
          <p className="text-xl font-bold font-serif text-primary mt-1 tabular-nums">{stats.commenting}</p>
          <span className="text-xs text-on-surface-variant">Em ciclo de comentários</span>
        </div>

        <div className="p-3.5 rounded-xl bg-surface-container border border-outline-variant">
          <span className="font-mono text-xs uppercase tracking-wider text-success">
            Prontos para Conectar
          </span>
          <p className="text-xl font-bold font-serif text-success mt-1 tabular-nums">{stats.readyToConnect}</p>
          <span className="text-xs text-on-surface-variant">≥14 dias cumpridos</span>
        </div>

        <div className={`p-3.5 rounded-xl border ${stats.inactiveCount > 0 ? "bg-error/5 border-error/30" : "bg-surface-container border-outline-variant"}`}>
          <span className={`font-mono text-xs uppercase tracking-wider ${stats.inactiveCount > 0 ? "text-error font-semibold" : "text-on-surface-variant"}`}>
            7+ Dias Sem Interação
          </span>
          <p className={`text-xl font-bold font-serif mt-1 tabular-nums ${stats.inactiveCount > 0 ? "text-error" : "text-on-surface"}`}>
            {stats.inactiveCount}
          </p>
          <span className="text-xs text-on-surface-variant">Risco de arrefecimento</span>
        </div>
      </div>

      {/* Barra de Filtros e Busca */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 p-3 rounded-xl bg-surface-container border border-outline-variant/30">
        <div className="relative flex-1">
          <label htmlFor="contacts-search" className="sr-only">
            Pesquisar contactos
          </label>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-outline" />
          <input
            id="contacts-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar por nome, empresa, cargo ou tag..."
            className="w-full bg-surface-container-high border border-outline-variant/40 rounded-lg pl-9 pr-3 py-1.5 text-xs text-on-surface placeholder:text-outline focus:border-primary/50"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="contacts-tier-filter" className="sr-only">
            Filtrar por Tier
          </label>
          <select
            id="contacts-tier-filter"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            className="min-h-[32px] bg-surface-container-high border border-outline-variant/40 rounded-lg px-2.5 py-1.5 text-xs text-on-surface"
          >
            <option value="all">Todos os Tiers</option>
            <option value="1">Tier 1 · Elite</option>
            <option value="2">Tier 2 · Nicho</option>
            <option value="3">Tier 3 · Suporte</option>
          </select>

          <label htmlFor="contacts-phase-filter" className="sr-only">
            Filtrar por fase
          </label>
          <select
            id="contacts-phase-filter"
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
            className="min-h-[32px] bg-surface-container-high border border-outline-variant/40 rounded-lg px-2.5 py-1.5 text-xs text-on-surface"
          >
            <option value="all">Todas as Fases</option>
            <option value="observing">A Observar</option>
            <option value="commenting">Engajamento Prévio</option>
            <option value="connect_requested">Convite Enviado</option>
            <option value="connected">Conectado</option>
            <option value="relationship">Relação Ativa</option>
          </select>

          <button
            type="button"
            onClick={() => setOnlyInactive(!onlyInactive)}
            className={`flex min-h-[32px] items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${onlyInactive
                ? "bg-error/15 border-error/40 text-error font-semibold"
                : "bg-surface-container-high border-outline-variant/40 text-on-surface-variant hover:text-on-surface"
              }`}
          >
            <AlertTriangle className="h-3 w-3" />
            <span>Apenas Inativos (&gt;7d)</span>
          </button>
        </div>
      </div>

      {/* Estado de erro com retry */}
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-error/40 bg-error/10 p-4 text-xs text-error"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={handleReload}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-error/40 bg-surface px-3 py-1.5 font-semibold text-error transition-colors hover:bg-error/10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Tentar novamente</span>
          </button>
        </div>
      )}

      {/* Lista de Contactos com Estética Executiva */}
      <section aria-labelledby="contacts-list-heading">
        <h2 id="contacts-list-heading" className="sr-only">
          Lista de contactos
        </h2>
        {loading ? (
          <div className="p-12 text-center text-xs text-outline">A carregar contactos da rede...</div>
        ) : filteredItems.length === 0 ? (
          <div className="p-12 text-center rounded-xl border border-dashed border-outline-variant/50 bg-surface-container/40">
            <Users className="h-8 w-8 text-outline mx-auto mb-2 opacity-50" />
            <h3 className="font-serif text-base font-semibold text-on-surface">Nenhum contacto encontrado</h3>
            <p className="text-xs text-on-surface-variant mt-1 max-w-sm mx-auto">
              {searchQuery || tierFilter !== "all" || phaseFilter !== "all" || onlyInactive
                ? "Tenta ajustar os filtros para ver outros contactos."
                : "Começa por adicionar os teus primeiros alvos C-Level e decisores estratégicos."}
            </p>
            <button
              type="button"
              onClick={handleOpenCreate}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary-active transition-colors text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Adicionar Primeiro Contacto</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {filteredItems.map(({ contact: c, suggestion, commentDays, isInactive, daysSinceInteraction }) => {
              const tierInfo = TIER_CONFIG[c.tier];
              const phaseInfo = PHASE_CONFIG[c.connectionPhase];
              const PhaseIcon = phaseInfo.icon;

              return (
                <div
                  key={c.id}
                  className="p-4 rounded-xl bg-surface-container border border-outline-variant hover:border-outline transition-colors"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    {/* Informações Principais do Perfil */}
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-serif text-base font-bold text-on-surface truncate">
                          {c.name}
                        </h3>

                        {/* Badge de Tier */}
                        <span className={`px-2 py-0.5 rounded text-xs font-mono uppercase tracking-wider border ${tierInfo.badge}`}>
                          {tierInfo.label}
                        </span>

                        {/* Badge de Fase */}
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs border ${phaseInfo.badgeClass}`}>
                          <PhaseIcon className="h-3 w-3" />
                          <span>{phaseInfo.label}</span>
                        </span>

                        {/* Alerta de Inatividade (>7 dias) */}
                        {isInactive && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-error/10 text-error border border-error/30 font-medium">
                            <AlertTriangle className="h-3 w-3" />
                            <span>{daysSinceInteraction > 0 ? `${daysSinceInteraction}d sem interação` : "Sem interação recente"}</span>
                          </span>
                        )}

                        {/* Prioridade */}
                        <span className={`px-2 py-0.5 text-xs rounded ${PRIORITY_CONFIG[c.priority].color}`}>
                          {PRIORITY_CONFIG[c.priority].label}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-on-surface-variant">
                        <span>{[c.role, c.company].filter(Boolean).join(" na ") || "Sem cargo definido"}</span>

                        {c.linkedinUrl && (
                          <a
                            href={c.linkedinUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline text-xs"
                          >
                            <span>Perfil LinkedIn</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}

                        {c.tags.length > 0 && (
                          <div className="flex items-center gap-1.5">
                            {c.tags.map((t) => (
                              <span key={t} className="text-xs text-on-surface-variant font-mono">
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Barra de Progresso do Aquecimento de Relação (14 dias mínimos de comentário) */}
                      {c.connectionPhase === "commenting" && (
                        <div className="mt-2.5 p-2.5 rounded-lg bg-surface-container-low border border-outline-variant flex items-center gap-3">
                          <div className="flex-1">
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="font-mono text-on-surface-variant">
                                Atividade de comentários: <strong className="text-primary">{commentDays} de {APPROACH_MIN_COMMENT_DAYS} dias</strong>
                              </span>
                              <span className="text-xs text-on-surface-variant">
                                {suggestion.allowed ? "✓ Conexão autorizada" : `${APPROACH_MIN_COMMENT_DAYS - commentDays} dias restantes`}
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-surface-container-highest overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${suggestion.allowed ? "bg-success" : "bg-primary"}`}
                                style={{ width: `${Math.min(100, Math.round((commentDays / APPROACH_MIN_COMMENT_DAYS) * 100))}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Próxima Ação Sugerida pelo Motor ApproachGuard */}
                      <div className="mt-2 flex items-center gap-2 text-xs">
                        <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                          Diretriz:
                        </span>
                        <span className={suggestion.allowed ? "text-success font-medium" : "text-on-surface"}>
                          {suggestion.action}
                        </span>
                      </div>
                    </div>

                    {/* Ações Rápidas à Direita */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 lg:pt-0 border-t lg:border-t-0 border-outline-variant/30 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleRecordInteraction(c, "comment")}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface border border-outline-variant/40 text-xs transition-colors"
                        title="Registar comentário de valor hoje"
                      >
                        <MessageSquare className="h-3 w-3 text-primary" />
                        <span>Comentei hoje</span>
                      </button>

                      {/* CRM-04: handleRecordInteraction aceitava dm/meeting mas só "comment" tinha botão — sem estes, lastDMAt também nunca era escrito. */}
                      <button
                        type="button"
                        onClick={() => void handleRecordInteraction(c, "dm")}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface border border-outline-variant/40 text-xs transition-colors"
                        title="Registar DM enviada hoje"
                      >
                        <Send className="h-3 w-3 text-secondary" />
                        <span>Enviei DM</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleRecordInteraction(c, "meeting")}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface border border-outline-variant/40 text-xs transition-colors"
                        title="Registar reunião realizada"
                      >
                        <Calendar className="h-3 w-3 text-success" />
                        <span>Reunião</span>
                      </button>

                      {/* Promover a Lead */}
                      <button
                        type="button"
                        onClick={() => void handlePromoteToLead(c)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 text-xs font-medium transition-colors"
                        title="Converter contacto em oportunidade no funil de leads"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Promover a Lead</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenEdit(c)}
                        className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-lg p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
                        title="Editar contacto"
                        aria-label={`Editar ${c.name}`}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleRemove(c.id, c.name)}
                        className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-lg p-1.5 text-error hover:bg-error/15 transition-colors"
                        title="Remover contacto"
                        aria-label={`Remover ${c.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal de Criação / Edição de Contacto */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40"
        >
          <div className="w-full max-w-lg rounded-2xl bg-surface-container p-6 border border-outline-variant shadow-md space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-outline-variant/30 pb-3">
              <h2 id="contact-modal-title" className="font-serif text-lg font-bold text-on-surface">
                {editingContact ? "Editar Contacto Estratégico" : "Novo Contacto de Rede"}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Fechar modal"
                className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface text-sm"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="contact-name" className="block text-on-surface-variant mb-1 font-medium">Nome *</label>
                <input
                  id="contact-name"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="ex: Dr. António Ferreira"
                  data-testid="contact-name"
                  className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-3 py-2 text-on-surface focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="contact-company" className="block text-on-surface-variant mb-1 font-medium">Empresa</label>
                  <input
                    id="contact-company"
                    value={formCompany}
                    onChange={(e) => setFormCompany(e.target.value)}
                    placeholder="ex: Banco Nacional"
                    data-testid="contact-company"
                    className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-3 py-2 text-on-surface focus:border-primary"
                  />
                </div>
                <div>
                  <label htmlFor="contact-role" className="block text-on-surface-variant mb-1 font-medium">Função / Cargo</label>
                  <input
                    id="contact-role"
                    value={formRole}
                    onChange={(e) => setFormRole(e.target.value)}
                    placeholder="ex: Administrador Executivo"
                    data-testid="contact-role"
                    className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-3 py-2 text-on-surface focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="contact-linkedin" className="block text-on-surface-variant mb-1 font-medium">LinkedIn URL</label>
                  <input
                    id="contact-linkedin"
                    type="url"
                    value={formLinkedinUrl}
                    onChange={(e) => setFormLinkedinUrl(e.target.value)}
                    placeholder="https://linkedin.com/in/..."
                    className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-3 py-2 text-on-surface focus:border-primary"
                  />
                </div>
                <div>
                  <label htmlFor="contact-email" className="block text-on-surface-variant mb-1 font-medium">Email</label>
                  <input
                    id="contact-email"
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="contacto@empresa.com"
                    className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-3 py-2 text-on-surface focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <label htmlFor="contact-tier" className="block text-on-surface-variant mb-1 font-medium">Tier</label>
                  <select
                    id="contact-tier"
                    value={formTier}
                    onChange={(e) => setFormTier(Number(e.target.value) as ContactTier)}
                    data-testid="contact-tier"
                    className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-2.5 py-2 text-on-surface focus:border-primary"
                  >
                    <option value={1}>Tier 1 (Elite)</option>
                    <option value={2}>Tier 2 (Nicho)</option>
                    <option value={3}>Tier 3 (Suporte)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="contact-phase" className="block text-on-surface-variant mb-1 font-medium">Fase de Engajamento</label>
                  <select
                    id="contact-phase"
                    value={formPhase}
                    onChange={(e) => setFormPhase(e.target.value as ContactConnectionPhase)}
                    data-testid="contact-phase"
                    className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-2.5 py-2 text-on-surface focus:border-primary"
                  >
                    <option value="observing">A Observar</option>
                    <option value="commenting">Engajamento Prévio</option>
                    <option value="connect_requested">Convite Enviado</option>
                    <option value="connected">Conectado</option>
                    <option value="relationship">Relação Ativa</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="contact-priority" className="block text-on-surface-variant mb-1 font-medium">Prioridade</label>
                  <select
                    id="contact-priority"
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as ContactPriority)}
                    data-testid="contact-priority"
                    className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-2.5 py-2 text-on-surface focus:border-primary"
                  >
                    <option value="high">Alta</option>
                    <option value="medium">Média</option>
                    <option value="low">Baixa</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="contact-tags" className="block text-on-surface-variant mb-1 font-medium">Tags (separadas por vírgula)</label>
                <input
                  id="contact-tags"
                  value={formTags}
                  onChange={(e) => setFormTags(e.target.value)}
                  placeholder="banca, c-level, investidor, angola"
                  data-testid="contact-tags"
                  className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-3 py-2 text-on-surface focus:border-primary"
                />
              </div>

              <div>
                <label htmlFor="contact-notes" className="block text-on-surface-variant mb-1 font-medium">Notas &amp; Contexto da Relação</label>
                <textarea
                  id="contact-notes"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  rows={3}
                  placeholder="Pontos de ligação em comum, temas de interesse ou histórico de conversas..."
                  className="w-full rounded-lg border border-outline-variant/50 bg-surface-container-high px-3 py-2 text-on-surface focus:border-primary"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-outline-variant/30">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleSaveContact()}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary-active transition-colors shadow-sm"
              >
                {editingContact ? "Atualizar Contacto" : "Guardar Contacto"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmação de eliminação de contacto */}
      <ConfirmDialog
        open={!!confirmDelete}
        title={`Remover "${confirmDelete?.name}"?`}
        description="Vais remover este contacto da tua rede. As notas e o historial de interacções serão eliminados. Esta acção não pode ser revertida."
        variant="danger"
        confirmLabel="Sim, remover"
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
