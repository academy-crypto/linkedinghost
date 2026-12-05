import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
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
  Download,
} from "lucide-react";
import { useAppStore } from "./lib/appState";
import { hydrateFromCloud } from "./lib/authService";
import { exportContactsToCsv, triggerFileDownload } from "./lib/editorialExport";
import { useToast } from "./components/ToastProvider";
import { mensagemDeErro } from "./lib/copy";
import { isValidEmail, sanitizeHttpUrl, LEAD_STATUS_LABELS_PT } from "./lib/urlSafety";
import ConfirmDialog from "./components/ConfirmDialog";
import ModalDialog from "./components/ModalDialog";
import { PageHeader } from "./components/ui";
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
  type Lead,
  type LeadTier,
} from "@ghost/domain";

/**
 * Diretório de Contactos & Aquecimento Orgânico (Rede & Pipeline).
 * Implementa o protocolo dos 14 dias de comentários prévios, Tiers de relação,
 * alertas de inatividade (7 dias) e ligação canónica com o Pipeline de Leads.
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
    label: "A observar",
    badgeClass: "bg-surface-container-low text-on-surface-variant border-outline-variant",
    icon: Clock,
  },
  commenting: {
    label: "Em aquecimento (comentários)",
    badgeClass: "bg-primary/10 text-primary border-primary/30",
    icon: MessageSquare,
  },
  connect_requested: {
    label: "Convite enviado",
    badgeClass: "bg-secondary/10 text-secondary border-secondary/30",
    icon: Send,
  },
  connected: {
    label: "Ligado",
    badgeClass: "bg-success/10 text-success border-success/30",
    icon: CheckCircle2,
  },
  relationship: {
    label: "Relação ativa",
    badgeClass: "bg-success/10 text-success border-success/40 font-semibold",
    icon: Sparkles,
  },
};

export const PRIORITY_CONFIG: Record<ContactPriority, { label: string; color: string }> = {
  high: { label: "Alta", color: "bg-warning/10 text-warning border border-warning/30" },
  medium: { label: "Média", color: "bg-secondary/10 text-secondary border border-secondary/30" },
  low: { label: "Baixa", color: "bg-surface-container-low text-on-surface-variant border border-outline-variant" },
};

const CONTACT_TO_LEAD_TIER: Record<ContactTier, LeadTier> = {
  1: 1,
  2: 2,
  3: 3,
};

interface ContactsPageProps {
  embedded?: boolean;
  onConvertToLead?: (contact: Contact, leadId?: string) => void;
  onNavigateToLeads?: (leadId?: string) => void;
}

export default function ContactsPage({
  embedded = false,
  onConvertToLead,
  onNavigateToLeads,
}: ContactsPageProps) {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const toast = useToast();

  const canDelete =
    currentUserRole === "owner" ||
    currentUserRole === "admin" ||
    (Boolean(user?.demo) && currentUserRole === null);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [leadsByContactId, setLeadsByContactId] = useState<Map<string, Lead>>(new Map());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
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
  const [formError, setFormError] = useState<string | null>(null);
  const [savingContact, setSavingContact] = useState(false);
  const [confirmCloseModal, setConfirmCloseModal] = useState(false);
  const [busyContactIds, setBusyContactIds] = useState<Set<string>>(() => new Set());
  const savingContactRef = useRef(false);
  const recordingInteractionIdsRef = useRef(new Set<string>());
  const promotingLeadIdsRef = useRef(new Set<string>());

  useEffect(() => {
    setIsModalOpen(false);
    setConfirmDelete(null);
    if (!ws) {
      setContacts([]);
      setLeadsByContactId(new Map());
      setLoading(false);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void Promise.all([store.listContacts(ws.id), store.listLeads(ws.id)])
      .then(([list, leadList]) => {
        if (cancelled) return;
        setContacts(list);
        const map = new Map<string, Lead>();
        for (const lead of leadList) {
          if (lead.contactId && lead.status !== "lost" && !map.has(lead.contactId)) {
            map.set(lead.contactId, lead);
          }
        }
        setLeadsByContactId(map);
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

  const handleReload = async () => {
    if (!ws) return;
    setRefreshing(true);
    try {
      if (user && !user.demo) {
        await hydrateFromCloud(ws.id, store);
      }
      setReloadNonce((n) => n + 1);
      toast.success("Lista de contactos atualizada.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível sincronizar os contactos."));
    } finally {
      setRefreshing(false);
    }
  };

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
    setFormError(null);
    setIsModalOpen(true);
  };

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
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSaveContact = async () => {
    if (!ws || savingContactRef.current) return;
    const trimmedName = formName.trim();
    if (!trimmedName) {
      setFormError("Indica pelo menos o nome do contacto.");
      toast.warning("Indica pelo menos o nome do contacto.");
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

    // Bloqueia TODAS as transições acima de "commenting" (connect_requested, connected, relationship)
    // se o protocolo de 14 dias não tiver sido cumprido, exceto quando o contacto já estava
    // numa fase de convite ou ligação.
    const previousPhase: ContactConnectionPhase = editingContact?.connectionPhase ?? "observing";
    const alreadyRequestedOrBeyond =
      editingContact !== null &&
      (previousPhase === "connect_requested" ||
        previousPhase === "connected" ||
        previousPhase === "relationship");
    const targetRequiresGuard =
      formPhase === "connect_requested" ||
      formPhase === "connected" ||
      formPhase === "relationship";

    if (targetRequiresGuard && !alreadyRequestedOrBeyond) {
      const decision = canRequestConnection({
        contact: {
          tier: formTier,
          connectionPhase: previousPhase,
          commentActivityStartedAt: editingContact?.commentActivityStartedAt ?? null,
        },
      });
      if (!decision.allowed) {
        setFormError(`Protocolo de aquecimento (14 dias): ${decision.reason}.`);
        toast.warning(`Não é possível pedir ligação ainda: ${decision.reason}.`);
        return;
      }
    }

    setFormError(null);
    savingContactRef.current = true;
    setSavingContact(true);

    try {
      const tags = formTags
        .split(",")
        .map((t) => t.trim().slice(0, 60))
        .filter(Boolean);

      const saved = await store.upsertContact({
        id: editingContact ? editingContact.id : crypto.randomUUID(),
        workspaceId: ws.id,
        name: trimmedName.slice(0, 200),
        company: formCompany.trim() ? formCompany.trim().slice(0, 200) : null,
        role: formRole.trim() ? formRole.trim().slice(0, 200) : null,
        linkedinUrl: safeUrl ? safeUrl.slice(0, 500) : null,
        email: rawEmail ? rawEmail.slice(0, 320) : null,
        tags,
        priority: formPriority,
        tier: formTier,
        connectionPhase: formPhase,
        notes: formNotes.trim() ? formNotes.trim().slice(0, 5000) : null,
        commentActivityStartedAt:
          formPhase === "commenting"
            ? (editingContact?.commentActivityStartedAt ?? new Date().toISOString())
            : null,
        lastInteractionAt: editingContact ? editingContact.lastInteractionAt : null,
      });

      setContacts((prev) => {
        const filtered = prev.filter((c) => c.id !== saved.id);
        return [...filtered, saved].sort((a, b) => a.name.localeCompare(b.name));
      });

      // Mantém lead ligado sincronizado com os dados canónicos do contacto
      const linkedLead = leadsByContactId.get(saved.id);
      if (linkedLead) {
        try {
          const updatedLead = await store.updateLead(
            linkedLead.id,
            {
              name: saved.name,
              company: saved.company ?? null,
              position: saved.role ?? null,
              linkedinUrl: saved.linkedinUrl ?? null,
              email: saved.email ?? null,
            },
            ws.id,
          );
          if (updatedLead) {
            setLeadsByContactId((prev) => {
              const next = new Map(prev);
              next.set(saved.id, updatedLead);
              return next;
            });
          }
        } catch (syncErr) {
          toast.warning(
            mensagemDeErro(
              syncErr,
              "Contacto guardado, mas não foi possível sincronizar a ficha do lead ligado.",
            ),
          );
        }
      }

      setConfirmCloseModal(false);
      setIsModalOpen(false);
      toast.success(
        editingContact
          ? "Contacto atualizado com sucesso."
          : "Contacto adicionado à tua rede com sucesso.",
      );
    } catch (e) {
      const msg = mensagemDeErro(e, "Erro ao guardar contacto.");
      setFormError(msg);
      toast.error(msg);
    } finally {
      savingContactRef.current = false;
      setSavingContact(false);
    }
  };

  const handleSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    void handleSaveContact();
  };

  const handleRemove = (id: string, name: string) => {
    if (!canDelete) {
      toast.warning("Apenas proprietários ou administradores podem eliminar contactos.");
      return;
    }
    setConfirmDelete({ id, name });
  };

  const handleConfirmRemove = async () => {
    if (!confirmDelete || !ws) return;
    const { id, name } = confirmDelete;
    setConfirmDelete(null);
    try {
      await store.removeContact(id, ws.id);
      setContacts((prev) => prev.filter((c) => c.id !== id));
      toast.info(`Contacto "${name}" removido.`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível remover o contacto."));
    }
  };

  const handleRecordInteraction = async (contact: Contact, type: "comment" | "dm" | "meeting") => {
    if (recordingInteractionIdsRef.current.has(contact.id)) return;
    recordingInteractionIdsRef.current.add(contact.id);
    setBusyContactIds((prev) => new Set(prev).add(contact.id));
    try {
      const now = new Date().toISOString();
      const prevHistory = contact.interactionHistory ?? [];
      const nextHistory = [
        ...prevHistory,
        { id: crypto.randomUUID(), type, at: now },
      ].slice(-100);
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
        interactionHistory: nextHistory,
      });

      setContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      toast.success(`Interação registada com ${contact.name}.`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível registar a interação."));
    } finally {
      recordingInteractionIdsRef.current.delete(contact.id);
      setBusyContactIds((prev) => {
        const next = new Set(prev);
        next.delete(contact.id);
        return next;
      });
    }
  };

  // Promover contacto para Pipeline sem duplicar oportunidades existentes
  const handlePromoteToLead = async (contact: Contact) => {
    if (!ws || promotingLeadIdsRef.current.has(contact.id)) return;
    promotingLeadIdsRef.current.add(contact.id);
    setBusyContactIds((prev) => new Set(prev).add(contact.id));
    try {
      const existingLeads = await store.listLeads(ws.id);
      const normUrl = contact.linkedinUrl?.trim().toLowerCase();
      const normEmail = contact.email?.trim().toLowerCase();
      const duplicate = existingLeads.find((l) => {
        if (l.status === "lost") return false;
        if (l.contactId && l.contactId === contact.id) return true;
        if (normUrl && l.linkedinUrl && l.linkedinUrl.trim().toLowerCase() === normUrl) return true;
        if (normEmail && l.email && l.email.trim().toLowerCase() === normEmail) return true;
        return false;
      });

      if (duplicate) {
        if (!duplicate.contactId) {
          await store.updateLead(duplicate.id, { contactId: contact.id }, ws.id);
        }
        toast.info(`"${contact.name}" já está no Pipeline. A abrir ficha.`);
        if (onConvertToLead) {
          onConvertToLead(contact, duplicate.id);
        } else if (onNavigateToLeads) {
          onNavigateToLeads(duplicate.id);
        }
        return;
      }

      const created = await store.createLead({
        workspaceId: ws.id,
        contactId: contact.id,
        name: contact.name,
        company: contact.company,
        position: contact.role,
        linkedinUrl: contact.linkedinUrl,
        email: contact.email,
        source: "manual",
        tier: CONTACT_TO_LEAD_TIER[contact.tier],
        notes: contact.notes
          ? `Promovido da Rede. Notas: ${contact.notes}`
          : "Promovido da Rede para acompanhamento comercial.",
      });

      setLeadsByContactId((prev) => {
        const next = new Map(prev);
        next.set(contact.id, created);
        return next;
      });

      toast.success(`"${contact.name}" adicionado ao Pipeline.`);

      if (onConvertToLead) {
        onConvertToLead(contact, created.id);
      } else if (onNavigateToLeads) {
        onNavigateToLeads(created.id);
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível promover para o Pipeline."));
    } finally {
      promotingLeadIdsRef.current.delete(contact.id);
      setBusyContactIds((prev) => {
        const next = new Set(prev);
        next.delete(contact.id);
        return next;
      });
    }
  };

  const contactAnalysis = useMemo(() => {
    const nowMs = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    return contacts.map((c) => {
      const suggestion: NetworkingSuggestion = suggestNextAction(c);

      let commentDays = 0;
      if (c.commentActivityStartedAt) {
        const startMs = new Date(c.commentActivityStartedAt).getTime();
        commentDays = Math.max(0, Math.floor((nowMs - startMs) / (24 * 60 * 60 * 1000)));
      }

      let isInactive = false;
      let daysSinceInteraction = 0;
      if (c.lastInteractionAt) {
        const lastMs = new Date(c.lastInteractionAt).getTime();
        const elapsedMs = nowMs - lastMs;
        isInactive = elapsedMs >= sevenDaysMs;
        daysSinceInteraction = Math.floor(elapsedMs / (24 * 60 * 60 * 1000));
      } else {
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

  const stats = useMemo(() => {
    const total = contacts.length;
    const tier1 = contacts.filter((c) => c.tier === 1).length;
    const commenting = contacts.filter((c) => c.connectionPhase === "commenting").length;
    const readyToConnect = contactAnalysis.filter(
      (item) =>
        (item.contact.connectionPhase === "commenting" ||
          item.contact.connectionPhase === "observing") &&
        item.suggestion.allowed === true,
    ).length;
    const inactiveCount = contactAnalysis.filter((item) => item.isInactive).length;

    return { total, tier1, commenting, readyToConnect, inactiveCount };
  }, [contacts, contactAnalysis]);

  const filteredItems = useMemo(() => {
    return contactAnalysis.filter((item) => {
      const c = item.contact;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.company && c.company.toLowerCase().includes(q)) ||
        (c.role && c.role.toLowerCase().includes(q)) ||
        c.tags.some((t) => t.toLowerCase().includes(q));

      const matchesTier = tierFilter === "all" || c.tier.toString() === tierFilter;
      const matchesPhase = phaseFilter === "all" || c.connectionPhase === phaseFilter;
      const matchesInactive = !onlyInactive || item.isInactive;

      return matchesSearch && matchesTier && matchesPhase && matchesInactive;
    });
  }, [contactAnalysis, searchQuery, tierFilter, phaseFilter, onlyInactive]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || tierFilter !== "all" || phaseFilter !== "all" || onlyInactive,
  );

  const clearFilters = () => {
    setSearchQuery("");
    setTierFilter("all");
    setPhaseFilter("all");
    setOnlyInactive(false);
  };

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onClick={() => {
          const csv = exportContactsToCsv(contacts);
          triggerFileDownload(csv, "ghost-profile-contactos.csv", "text/csv;charset=utf-8");
          toast.success("Contactos exportados em CSV.");
        }}
        disabled={contacts.length === 0}
        className="inline-flex min-h-[36px] items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-3.5 py-2 text-xs font-medium text-on-surface hover:border-primary/40 transition-colors disabled:opacity-50"
      >
        <Download className="h-3.5 w-3.5 text-on-surface-variant" aria-hidden="true" />
        <span>Exportar CSV</span>
      </button>
      <button
        type="button"
        onClick={() => void handleReload()}
        disabled={refreshing}
        className="inline-flex min-h-[36px] items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-3.5 py-2 text-xs font-medium text-on-surface hover:border-primary/40 transition-colors disabled:opacity-60"
      >
        <RefreshCw className={`h-3.5 w-3.5 text-on-surface-variant ${refreshing ? "animate-spin" : ""}`} />
        <span>Atualizar</span>
      </button>
      <button
        type="button"
        onClick={handleOpenCreate}
        data-testid="contact-add-btn"
        className="inline-flex min-h-[36px] items-center gap-2 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors"
      >
        <UserPlus className="h-4 w-4" />
        <span>Novo Contacto</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-6 pb-12">
      {!embedded ? (
        <div className="border-b border-outline-variant/40 pb-5">
          <PageHeader
            title="Contactos & Rede"
            subtitle="Aquecimento de relação orientado pelo protocolo de 14 dias de comentários prévios e alertas de cadência."
            action={headerActions}
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-on-surface-variant">
            Protocolo de 14 dias de comentários prévios antes de pedir ligação a contactos Tier 1 e 2.
          </p>
          {headerActions}
        </div>
      )}

      {/* Barra de Indicadores */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-md bg-surface-container border border-outline-variant">
          <span className="text-xs font-medium text-on-surface-variant">Total na rede</span>
          <p className="text-xl font-bold font-mono text-on-surface mt-1 tabular-nums">{stats.total}</p>
        </div>

        <div className="p-3.5 rounded-md bg-surface-container border border-outline-variant">
          <span className="text-xs font-medium text-warning">Tier 1 · Elite</span>
          <p className="text-xl font-bold font-mono text-warning mt-1 tabular-nums">{stats.tier1}</p>
        </div>

        <div className="p-3.5 rounded-md bg-surface-container border border-outline-variant">
          <span className="text-xs font-medium text-primary">Em aquecimento</span>
          <p className="text-xl font-bold font-mono text-primary mt-1 tabular-nums">{stats.commenting}</p>
        </div>

        <div className="p-3.5 rounded-md bg-surface-container border border-outline-variant">
          <span className="text-xs font-medium text-success">Prontos para ligar</span>
          <p className="text-xl font-bold font-mono text-success mt-1 tabular-nums">{stats.readyToConnect}</p>
        </div>

        <div className={`p-3.5 rounded-md border ${stats.inactiveCount > 0 ? "bg-warning/5 border-warning/35" : "bg-surface-container border-outline-variant"}`}>
          <span className={`text-xs font-medium ${stats.inactiveCount > 0 ? "text-warning" : "text-on-surface-variant"}`}>
            Prontos para retomar (&ge;7d)
          </span>
          <p className={`text-xl font-bold font-mono mt-1 tabular-nums ${stats.inactiveCount > 0 ? "text-warning" : "text-on-surface"}`}>
            {stats.inactiveCount}
          </p>
        </div>
      </div>

      {/* Barra de Filtros e Busca */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 p-3 rounded-md bg-surface-container border border-outline-variant">
        <div className="relative flex-1">
          <label htmlFor="contacts-search" className="sr-only">
            Pesquisar contactos
          </label>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-on-surface-variant" aria-hidden="true" />
          <input
            id="contacts-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar por nome, empresa, cargo ou etiqueta..."
            className="w-full min-h-[36px] bg-surface border border-outline-variant rounded-md pl-9 pr-3 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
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
            className="min-h-[36px] bg-surface border border-outline-variant rounded-md px-2.5 py-1.5 text-xs text-on-surface"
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
            className="min-h-[36px] bg-surface border border-outline-variant rounded-md px-2.5 py-1.5 text-xs text-on-surface"
          >
            <option value="all">Todas as fases</option>
            <option value="observing">A observar</option>
            <option value="commenting">Em aquecimento</option>
            <option value="connect_requested">Convite enviado</option>
            <option value="connected">Ligado</option>
            <option value="relationship">Relação ativa</option>
          </select>

          <button
            type="button"
            aria-pressed={onlyInactive}
            onClick={() => setOnlyInactive(!onlyInactive)}
            className={`flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${onlyInactive
              ? "bg-warning/15 border-warning/40 text-warning font-semibold"
              : "bg-surface border-outline-variant text-on-surface-variant hover:text-on-surface"
              }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Prontos para retomar (&gt;7d)</span>
          </button>
        </div>
      </div>

      {/* Estado de erro com retry */}
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-error/40 bg-error/10 p-4 text-xs text-error"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-error/40 bg-surface px-3 py-1.5 font-semibold text-error transition-colors hover:bg-error/10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Tentar novamente</span>
          </button>
        </div>
      )}

      {/* Lista de Contactos */}
      <section aria-labelledby="contacts-list-heading">
        <h2 id="contacts-list-heading" className="sr-only">
          Lista de contactos
        </h2>
        {loading ? (
          <div className="p-12 text-center text-xs text-on-surface-variant" role="status" aria-busy="true">
            A carregar contactos da rede...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-12 text-center rounded-md border border-dashed border-outline-variant bg-surface-container-low">
            <Users className="h-8 w-8 text-on-surface-variant mx-auto mb-2 opacity-60" aria-hidden="true" />
            <h3 className="font-serif text-base font-semibold text-on-surface">
              {hasActiveFilters ? "Nenhum contacto corresponde aos filtros" : "Ainda não tens contactos na rede"}
            </h3>
            <p className="text-xs text-on-surface-variant mt-1 max-w-sm mx-auto">
              {hasActiveFilters
                ? "Limpa os filtros aplicados para voltar a ver todos os contactos."
                : "Começa por adicionar os teus primeiros alvos estratégicos e acompanha os 14 dias de aquecimento."}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 inline-flex min-h-[36px] items-center gap-1.5 px-4 py-2 rounded-md border border-outline-variant bg-surface text-on-surface hover:bg-surface-container-high transition-colors text-xs font-semibold"
              >
                <span>Limpar filtros</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenCreate}
                className="mt-4 inline-flex min-h-[36px] items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-primary-foreground hover:bg-primary-active transition-colors text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Adicionar Primeiro Contacto</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {filteredItems.map(({ contact: c, suggestion, commentDays, isInactive, daysSinceInteraction }) => {
              const tierInfo = TIER_CONFIG[c.tier];
              const phaseInfo = PHASE_CONFIG[c.connectionPhase];
              const PhaseIcon = phaseInfo.icon;
              const safeLinkedinHref = sanitizeHttpUrl(c.linkedinUrl);
              const linkedLead = leadsByContactId.get(c.id);
              const progressPct = Math.min(
                100,
                Math.round((commentDays / APPROACH_MIN_COMMENT_DAYS) * 100),
              );

              return (
                <div
                  key={c.id}
                  className="p-4 rounded-md bg-surface-container border border-outline-variant hover:border-outline transition-colors"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    {/* Informações Principais do Perfil */}
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-serif text-base font-bold text-on-surface truncate">
                          {c.name}
                        </h3>

                        <span className={`px-2 py-0.5 rounded text-xs font-mono border ${tierInfo.badge}`}>
                          {tierInfo.label}
                        </span>

                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs border ${phaseInfo.badgeClass}`}>
                          <PhaseIcon className="h-3 w-3" aria-hidden="true" />
                          <span>{phaseInfo.label}</span>
                        </span>

                        {linkedLead && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-primary/10 text-primary border border-primary/30 font-medium">
                            <span>No Pipeline · {LEAD_STATUS_LABELS_PT[linkedLead.status]}</span>
                          </span>
                        )}

                        {isInactive && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-warning/10 text-warning border border-warning/35 font-medium">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {daysSinceInteraction > 0
                                ? `${daysSinceInteraction}d sem interação`
                                : "Sem interação recente"}
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant">
                        <span>{[c.role, c.company].filter(Boolean).join(" na ") || "Sem cargo definido"}</span>

                        <span className={`px-1.5 py-0.5 text-xs rounded ${PRIORITY_CONFIG[c.priority].color}`}>
                          Prioridade {PRIORITY_CONFIG[c.priority].label}
                        </span>

                        {safeLinkedinHref && (
                          <a
                            href={safeLinkedinHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline text-xs"
                          >
                            <span>Perfil LinkedIn</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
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

                      {/* Barra de Progresso do Aquecimento (14 dias) — sem cartão aninhado */}
                      {c.connectionPhase === "commenting" && (
                        <div className="mt-3 pt-2.5 border-t border-outline-variant/40">
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-mono text-on-surface-variant tabular-nums">
                              Comentários: <strong className="text-primary">{commentDays} de {APPROACH_MIN_COMMENT_DAYS} dias</strong>
                            </span>
                            <span className="text-xs text-on-surface-variant">
                              {suggestion.allowed
                                ? "Ligação autorizada"
                                : `${Math.max(0, APPROACH_MIN_COMMENT_DAYS - commentDays)} dias restantes`}
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={`Progresso de aquecimento de ${c.name}`}
                            aria-valuemin={0}
                            aria-valuemax={APPROACH_MIN_COMMENT_DAYS}
                            aria-valuenow={Math.min(commentDays, APPROACH_MIN_COMMENT_DAYS)}
                            className="w-full h-1.5 rounded-full bg-surface-container-highest overflow-hidden"
                          >
                            <div
                              className={`h-full transition-all duration-300 ${suggestion.allowed ? "bg-success" : "bg-primary"}`}
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="mt-2 flex items-center gap-2 text-xs">
                        <span className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                          Diretriz:
                        </span>
                        <span className={suggestion.allowed ? "text-success font-medium" : "text-on-surface"}>
                          {suggestion.action}
                        </span>
                      </div>

                      {(() => {
                        const history = c.interactionHistory ?? (c.lastInteractionAt ? [{ id: "legacy", type: "comment" as const, at: c.lastInteractionAt }] : []);
                        if (history.length === 0) return null;
                        const labelByType = {
                          comment: "Comentário",
                          dm: "Mensagem direta",
                          meeting: "Reunião",
                          note: "Nota",
                          status_change: "Mudança de fase",
                        };
                        return (
                          <details className="mt-2 text-xs">
                            <summary className="cursor-pointer font-mono text-xs text-primary hover:underline">
                              Histórico de interações ({history.length})
                            </summary>
                            <ul className="mt-1.5 space-y-1 border-l border-outline-variant pl-3 font-mono text-xs text-on-surface-variant">
                              {[...history].reverse().slice(0, 10).map((ev) => (
                                <li key={ev.id}>
                                  {new Date(ev.at).toLocaleDateString("pt-PT")} · {labelByType[ev.type]}
                                  {ev.note ? ` — ${ev.note}` : ""}
                                </li>
                              ))}
                            </ul>
                          </details>
                        );
                      })()}
                    </div>

                    {/* Ações Rápidas à Direita (3 grupos coesos, >= 36px) */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 lg:pt-0 border-t lg:border-t-0 border-outline-variant/40 shrink-0">
                      <div className="inline-flex items-center rounded-md border border-outline-variant bg-surface overflow-hidden divide-x divide-outline-variant">
                        <button
                          type="button"
                          disabled={busyContactIds.has(c.id)}
                          onClick={() => void handleRecordInteraction(c, "comment")}
                          className="inline-flex min-h-[36px] items-center gap-1.5 px-2.5 py-1.5 hover:bg-surface-container-high text-on-surface text-xs transition-colors disabled:opacity-50"
                          title="Registar comentário de valor hoje"
                        >
                          <MessageSquare className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          <span>Comentei hoje</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyContactIds.has(c.id)}
                          onClick={() => void handleRecordInteraction(c, "dm")}
                          className="inline-flex min-h-[36px] items-center gap-1.5 px-2.5 py-1.5 hover:bg-surface-container-high text-on-surface text-xs transition-colors disabled:opacity-50"
                          title="Registar DM enviada hoje"
                        >
                          <Send className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
                          <span>Enviei DM</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyContactIds.has(c.id)}
                          onClick={() => void handleRecordInteraction(c, "meeting")}
                          className="inline-flex min-h-[36px] items-center gap-1.5 px-2.5 py-1.5 hover:bg-surface-container-high text-on-surface text-xs transition-colors disabled:opacity-50"
                          title="Registar reunião realizada"
                        >
                          <Calendar className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                          <span>Reunião</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={busyContactIds.has(c.id)}
                        onClick={() => void handlePromoteToLead(c)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 text-xs font-medium transition-colors disabled:opacity-50"
                        title={
                          linkedLead
                            ? "Abrir oportunidade ligada no Pipeline"
                            : "Converter contacto em oportunidade no Pipeline"
                        }
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{linkedLead ? "Ver no Pipeline" : "Promover a Lead"}</span>
                      </button>

                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(c)}
                          className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
                          title="Editar contacto"
                          aria-label={`Editar ${c.name}`}
                        >
                          <Edit2 className="h-4 w-4" aria-hidden="true" />
                        </button>

                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleRemove(c.id, c.name)}
                            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md p-1.5 text-error hover:bg-error/15 transition-colors"
                            title="Remover contacto"
                            aria-label={`Remover ${c.name}`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal de Criação / Edição de Contacto (Acessível via ModalDialog + <form>) */}
      {(() => {
        const isContactFormDirty = editingContact
          ? formName !== editingContact.name ||
            formCompany !== (editingContact.company ?? "") ||
            formRole !== (editingContact.role ?? "") ||
            formLinkedinUrl !== (editingContact.linkedinUrl ?? "") ||
            formEmail !== (editingContact.email ?? "") ||
            formNotes !== (editingContact.notes ?? "")
          : Boolean(
              formName.trim() ||
                formCompany.trim() ||
                formRole.trim() ||
                formLinkedinUrl.trim() ||
                formEmail.trim() ||
                formTags.trim() ||
                formNotes.trim(),
            );
        const requestCloseContactModal = () => {
          if (savingContact) return;
          if (isContactFormDirty) {
            setConfirmCloseModal(true);
            return;
          }
          setIsModalOpen(false);
        };
        return (
          <ModalDialog
            open={isModalOpen}
            title={editingContact ? "Editar Contacto Estratégico" : "Novo Contacto de Rede"}
            onClose={requestCloseContactModal}
            closeOnBackdrop={!isContactFormDirty}
          >
        <form onSubmit={handleSubmitForm} className="space-y-3 text-xs">
          {formError && (
            <div role="alert" className="rounded-md border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="contact-name" className="block text-on-surface-variant mb-1 font-medium">
              Nome *
            </label>
            <input
              id="contact-name"
              required
              maxLength={200}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="Ex: Dr. António Ferreira"
              data-testid="contact-name"
              className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="contact-company" className="block text-on-surface-variant mb-1 font-medium">
                Empresa
              </label>
              <input
                id="contact-company"
                maxLength={200}
                value={formCompany}
                onChange={(e) => setFormCompany(e.target.value)}
                placeholder="Ex: Banco Nacional"
                data-testid="contact-company"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:border-primary"
              />
            </div>
            <div>
              <label htmlFor="contact-role" className="block text-on-surface-variant mb-1 font-medium">
                Função / Cargo
              </label>
              <input
                id="contact-role"
                maxLength={200}
                value={formRole}
                onChange={(e) => setFormRole(e.target.value)}
                placeholder="Ex: Administrador Executivo"
                data-testid="contact-role"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="contact-linkedin" className="block text-on-surface-variant mb-1 font-medium">
                LinkedIn URL
              </label>
              <input
                id="contact-linkedin"
                type="url"
                maxLength={500}
                value={formLinkedinUrl}
                onChange={(e) => setFormLinkedinUrl(e.target.value)}
                placeholder="https://linkedin.com/in/..."
                data-testid="contact-linkedin"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:border-primary"
              />
            </div>
            <div>
              <label htmlFor="contact-email" className="block text-on-surface-variant mb-1 font-medium">
                Email
              </label>
              <input
                id="contact-email"
                type="email"
                maxLength={320}
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                placeholder="contacto@empresa.pt"
                data-testid="contact-email"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label htmlFor="contact-tier" className="block text-on-surface-variant mb-1 font-medium">
                Tier
              </label>
              <select
                id="contact-tier"
                value={formTier}
                onChange={(e) => setFormTier(Number(e.target.value) as ContactTier)}
                data-testid="contact-tier"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-2 text-on-surface focus:border-primary"
              >
                <option value={1}>Tier 1 (Elite)</option>
                <option value={2}>Tier 2 (Nicho)</option>
                <option value={3}>Tier 3 (Suporte)</option>
              </select>
            </div>

            <div>
              <label htmlFor="contact-phase" className="block text-on-surface-variant mb-1 font-medium">
                Fase de relação
              </label>
              <select
                id="contact-phase"
                value={formPhase}
                onChange={(e) => setFormPhase(e.target.value as ContactConnectionPhase)}
                data-testid="contact-phase"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-2 text-on-surface focus:border-primary"
              >
                <option value="observing">A observar</option>
                <option value="commenting">Em aquecimento</option>
                <option value="connect_requested">Convite enviado</option>
                <option value="connected">Ligado</option>
                <option value="relationship">Relação ativa</option>
              </select>
            </div>

            <div>
              <label htmlFor="contact-priority" className="block text-on-surface-variant mb-1 font-medium">
                Prioridade
              </label>
              <select
                id="contact-priority"
                value={formPriority}
                onChange={(e) => setFormPriority(e.target.value as ContactPriority)}
                data-testid="contact-priority"
                className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-2.5 py-2 text-on-surface focus:border-primary"
              >
                <option value="high">Alta</option>
                <option value="medium">Média</option>
                <option value="low">Baixa</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="contact-tags" className="block text-on-surface-variant mb-1 font-medium">
              Etiquetas (separadas por vírgula)
            </label>
            <input
              id="contact-tags"
              value={formTags}
              onChange={(e) => setFormTags(e.target.value)}
              placeholder="banca, c-level, investidor"
              data-testid="contact-tags"
              className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:border-primary"
            />
          </div>

          <div>
            <label htmlFor="contact-notes" className="block text-on-surface-variant mb-1 font-medium">
              Notas &amp; Contexto da Relação
            </label>
            <textarea
              id="contact-notes"
              maxLength={5000}
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              rows={3}
              placeholder="Pontos de ligação em comum, temas de interesse ou histórico de conversas..."
              className="w-full rounded-md border border-outline-variant bg-surface px-3 py-2 text-on-surface focus:border-primary"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-outline-variant/40">
            <button
              type="button"
              onClick={requestCloseContactModal}
              className="min-h-[36px] px-4 py-2 rounded-md border border-outline-variant text-xs font-medium text-on-surface-variant hover:text-on-surface"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingContact}
              className="min-h-[36px] px-4 py-2 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary-active transition-colors disabled:opacity-60"
            >
              {savingContact ? "A guardar..." : editingContact ? "Atualizar Contacto" : "Guardar Contacto"}
            </button>
          </div>
        </form>
      </ModalDialog>
        );
      })()}

      <ConfirmDialog
        open={confirmCloseModal}
        title="Descartar alterações no contacto?"
        description="Tens alterações não guardadas neste formulário."
        variant="warning"
        confirmLabel="Descartar"
        cancelLabel="Continuar a editar"
        onConfirm={() => {
          setConfirmCloseModal(false);
          setIsModalOpen(false);
        }}
        onCancel={() => setConfirmCloseModal(false)}
      />

      {/* Confirmação de eliminação de contacto */}
      <ConfirmDialog
        open={!!confirmDelete}
        title={`Remover "${confirmDelete?.name}"?`}
        description="Vais remover este contacto da tua rede. O registo e os timestamps de interação serão eliminados de forma permanente."
        variant="danger"
        confirmLabel="Sim, remover"
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
