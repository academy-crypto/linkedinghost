import type { OutboxSource, PendingOperation } from "@ghost/sync";
import type {
  BillingRequest,
  CalendarEntry,
  Contact,
  ContentItem,
  CreditTransaction,
  ContentGateResult,
  ContentStatus,
  KeywordProfile,
  Lead,
  PaymentMethod,
  PaymentStatus,
  PlanTier,
  Profile,
  ProfileAudit,
  RedactionRule,
  ReferenceDocument,
  AiRun,
  StoryBankItem,
  VoiceConfig,
  Workspace,
  PersonaType,
  MaturityResult,
  MaturitySnapshot,
  IntegrationConnection,
  PostEngagement,
  BillingCycle,
  MediaItem,
  MediaKind,
  WorkspaceMember,
  WorkspaceRole,
} from "@ghost/domain";
import { getPersonaPreset, computeMaturity, MATURITY_VERSION, DEFAULT_AI_QUOTA_MONTHLY_TOKENS, DEFAULT_VOICE_CONFIG, type MaturityInput } from "@ghost/domain";
import { auditProfile, type GeneratedDraft } from "@ghost/content-engine";
import { computeWorkspaceAnalytics, type WorkspaceAnalytics } from "@ghost/analytics";

/**
 * Interface do armazenamento usada pela UI.
 * No browser (dev/E2E) usa MemoryStore; na app Tauri real o mesmo contrato é
 * servido pelo lado Rust (SQLite local cifrado — schema do @ghost/local-store),
 * via comandos IPC (a implementar quando houver Rust na build).
 */
export interface AppStore {
  // Workspaces
  createWorkspace(input: { name: string; persona: PersonaType; voice?: Partial<VoiceConfig>; selfReportedSSI?: number | null; ownerId?: string }): Promise<Workspace>;
  getWorkspace(id: string): Promise<Workspace | null>;
  /** Atualiza nome, persona e voz da conta (ecrã Definições — T6.2.1). */
  updateWorkspace(id: string, patch: { name?: string; persona?: PersonaType; voice?: Partial<VoiceConfig> }): Promise<Workspace>;

  // Stories
  createStory(input: { workspaceId: string; title: string; context: string; fact: string; number?: string; categories: StoryBankItem["categories"]; sensitive?: boolean }): Promise<StoryBankItem>;
  listStories(workspaceId: string): Promise<StoryBankItem[]>;
  updateStory(id: string, patch: Partial<Pick<StoryBankItem, "title" | "context" | "fact" | "number" | "categories" | "sensitive">>): Promise<StoryBankItem>;
  removeStory(id: string): Promise<void>;
  registerStoryUse(storyId: string): Promise<void>;
  suggestLeastUsedStory(workspaceId: string, idempotencyKey: string): Promise<StoryBankItem | null>;

  // Redaction
  createRedactionRule(input: { workspaceId: string; forbiddenTerm: string; substituteTerm: string }): Promise<RedactionRule>;
  listRedactionRules(workspaceId: string): Promise<RedactionRule[]>;
  /** Atualiza/desativa uma regra de redação (gestão contínua — T6.2.2). */
  updateRedactionRule(id: string, patch: { forbiddenTerm?: string; substituteTerm?: string; isActive?: boolean }): Promise<RedactionRule>;
  /** Remove uma regra de redação (T6.2.2). */
  removeRedactionRule(id: string): Promise<void>;

  // Keywords
  getKeywordProfile(workspaceId: string): Promise<KeywordProfile | null>;
  /** Atualiza o KeywordProfile de forma explícita (campo próprio — T6.2.3). */
  updateKeywordProfile(workspaceId: string, patch: { priorityKeywords?: string[]; differentiationKeywords?: string[]; isActive?: boolean }): Promise<KeywordProfile>;

  // Reference documents
  createReferenceDocument(input: { workspaceId: string; title: string; description?: string; contentType: ReferenceDocument["contentType"]; fileUrl: string; sizeBytes?: number }): Promise<ReferenceDocument>;
  listReferenceDocuments(workspaceId: string): Promise<ReferenceDocument[]>;
  removeReferenceDocument(id: string): Promise<void>;

  // AiGateway (T6.4.1) — AiRunStore + QuotaLoader
  createRun(run: AiRun): Promise<AiRun>;
  findByKey(workspaceId: string, idempotencyKey: string): Promise<AiRun | null>;
  updateStatus(id: string, status: AiRun["status"], completedAt: string | null, error?: string | null): Promise<void>;
  load(workspaceId: string): Promise<{ monthlyTokens: number; usedTokens: number }>;
  save(workspaceId: string, quota: { monthlyTokens: number; usedTokens: number }): Promise<void>;

  // Profile + audit
  saveProfile(profile: Profile): Promise<void>;
  getProfile(workspaceId: string): Promise<Profile | null>;
  auditProfile(profile: Profile): Promise<ProfileAudit>;

  // Content
  saveDraft(draft: GeneratedDraft): Promise<{ item: ContentItem; gate: ContentGateResult }>;
  listContent(workspaceId: string, status?: ContentStatus): Promise<ContentItem[]>;
  /** Atualiza o estado de um conteúdo (ex: draft → published via T6.4.2). */
  updateContentStatus(id: string, status: ContentStatus): Promise<ContentItem>;

  // Calendar
  upsertCalendarEntry(entry: Omit<CalendarEntry, "createdAt" | "updatedAt">): Promise<CalendarEntry>;
  listCalendarWeek(workspaceId: string, weekKey: string): Promise<CalendarEntry[]>;
  /** Entradas agendadas cuja data alvo já passou (ciclo automático de publicação). */
  entriesDue(workspaceId: string, now: string): Promise<CalendarEntry[]>;
  /** Regista o resultado de uma tentativa de publicação (published ou erro/retry). */
  markCalendarPublished(id: string, publishedAt: string | null, publishError?: string | null): Promise<CalendarEntry | null>;

  // Contacts (CRM)
  upsertContact(
    contact: Omit<
      Contact,
      | "createdAt"
      | "updatedAt"
      | "priority"
      | "tier"
      | "connectionPhase"
      | "lastDMAt"
      | "commentActivityStartedAt"
    > & {
      priority?: Contact["priority"];
      tier?: Contact["tier"];
      connectionPhase?: Contact["connectionPhase"];
      lastDMAt?: Contact["lastDMAt"];
      commentActivityStartedAt?: Contact["commentActivityStartedAt"];
    },
  ): Promise<Contact>;
  listContacts(workspaceId: string): Promise<Contact[]>;
  removeContact(id: string): Promise<void>;

  // Leads (Lead Magnet — funil de captação)
  createLead(input: {
    workspaceId: string;
    name: string;
    email?: string;
    linkedinUrl?: string;
    company?: string;
    position?: string;
    source?: Lead["source"];
    tier?: Lead["tier"];
    notes?: string;
  }): Promise<Lead>;
  listLeads(workspaceId: string, status?: Lead["status"]): Promise<Lead[]>;
  updateLead(id: string, patch: { status?: Lead["status"]; tier?: Lead["tier"]; notes?: string }): Promise<Lead | null>;
  removeLead(id: string): Promise<void>;
  leadStats(workspaceId: string): { total: number; byStatus: Record<Lead["status"], number>; conversionRate: number };

  // Analytics (offline, local-first) — agregações determinísticas dos dados locais
  getAnalytics(workspaceId: string, days?: number): Promise<WorkspaceAnalytics>;

  // Billing/upgrade — pedidos de subscrição (planos KZ + painel admin)
  createBillingRequest(input: {
    workspaceId: string;
    plan: PlanTier;
    billingCycle?: BillingCycle;
    paymentMethod: PaymentMethod;
    paymentRef: string;
    amountKz: number;
    receiptUrl?: string;
    receiptStoragePath?: string;
    notes?: string;
  }): Promise<BillingRequest>;
  listBillingRequests(workspaceId?: string, status?: PaymentStatus): Promise<BillingRequest[]>;
  updateBillingRequestStatus(id: string, status: PaymentStatus, decidedBy: string | null): Promise<BillingRequest | null>;

  // Ledger de créditos (auditoria transacional de consumo)
  deductCredits(workspaceId: string, amount: number, reason: string, userId?: string): Promise<CreditTransaction>;
  listCreditTransactions(workspaceId: string): Promise<CreditTransaction[]>;
  getCreditBalance(workspaceId: string): Promise<number>;

  // Membros e RBAC de workspace (Painel Admin)
  listWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]>;
  updateWorkspaceMemberRole(
    workspaceId: string,
    memberId: string,
    role: WorkspaceRole,
    updatedByUserId?: string,
  ): Promise<WorkspaceMember>;

  // Media upload (avatar, imagens, comprovativos)
  createMediaItem(input: {
    workspaceId: string;
    kind: MediaKind;
    mime: string;
    originalName: string;
    size: number;
    localPath: string;
  }): Promise<MediaItem>;
  listMediaItems(workspaceId: string): Promise<MediaItem[]>;
  removeMediaItem(id: string): void;

  // Engagement (v0.3 — input manual de interações em posts publicados)
  /** Regista uma leitura de interações de um post publicado (manual). */
  recordEngagement(
    input: Omit<PostEngagement, "createdAt" | "updatedAt" | "saves" | "longComments" | "repliedWithin90min"> &
      Partial<Pick<PostEngagement, "saves" | "longComments" | "repliedWithin90min">>,
  ): Promise<PostEngagement>;
  /** Lista as leituras de interações da workspace (mais recentes primeiro). */
  listEngagements(workspaceId: string): Promise<PostEngagement[]>;

  // Maturity (Escala Ghost)
  /** Calcula o nível de maturidade atual a partir dos dados da conta. */
  computeMaturity(
    workspaceId: string,
    opts?: { selfReportedSSI?: number | null; selfNominationSubmitted?: boolean; now?: string },
  ): Promise<MaturityResult>;
  /** Histórico de snapshots (ordenado do mais recente para o mais antigo). */
  listMaturitySnapshots(workspaceId: string): Promise<MaturitySnapshot[]>;
  /** Estado atual das preferências de maturidade (SSI/nomeação autorreportados) — para pré-fill (SSI-01). */
  getMaturityPrefs(workspaceId: string): Promise<{ selfReportedSSI: number | null; selfNominationSubmitted: boolean }>;
  /** Estado da ligação a uma API autorizada (LinkedIn — informação à parte no Progresso, não bloqueia níveis). */
  getLinkedInConnection(workspaceId: string): Promise<IntegrationConnection | null>;
  /** Regista ou atualiza a ligação ao LinkedIn (ex: pós LinkedIn Auth). */
  upsertLinkedInConnection(workspaceId: string, details?: { scopes?: string[]; tokenRef?: string }): Promise<IntegrationConnection>;

  /** Adaptador para o motor de sync (@ghost/sync). */
  asOutboxSource(): OutboxSource;
}

/**
 * MemoryStore — implementação em memória para o browser (dev + E2E).
 * Reusa as regras puras do domínio e do content-engine (gate, auditoria,
 * geração). NÃO persiste entre recarregamentos: a persistência real (SQLite
 * cifrado) é feita pelo lado Rust/Tauri com o schema do @ghost/local-store.
 */
export class MemoryStore implements AppStore {
  private workspaces = new Map<string, Workspace>();
  private stories = new Map<string, StoryBankItem>();
  private storySuggestions = new Map<string, string>(); // `${ws}:${idemKey}` -> storyId
  private redactionRules = new Map<string, RedactionRule>();
  private keywordProfiles = new Map<string, KeywordProfile>();
  private profiles = new Map<string, Profile>();
  private audits = new Map<string, ProfileAudit>();
  private contents = new Map<string, ContentItem>();
  private gates = new Map<string, ContentGateResult>();
  private calendar = new Map<string, CalendarEntry>();
  private contacts = new Map<string, Contact>();
  private leads = new Map<string, Lead>();
  private engagements = new Map<string, PostEngagement>();
  private referenceDocuments = new Map<string, ReferenceDocument>();
  private aiRuns = new Map<string, AiRun>();
  private quotas = new Map<string, { monthlyTokens: number; usedTokens: number }>();
  private maturitySnapshots = new Map<string, MaturitySnapshot>();
  private maturityPrefs = new Map<string, { selfReportedSSI: number | null; selfNominationSubmitted: boolean }>();
  private integrations = new Map<string, IntegrationConnection>();
  private billingRequests = new Map<string, BillingRequest>();
  private creditTransactions: CreditTransaction[] = [];
  private members = new Map<string, WorkspaceMember>();
  private mediaItems = new Map<string, MediaItem>();
  private outbox: PendingOperation[] = [];
  private outboxSent = new Map<string, string>(); // id -> error | "" (sent)
  private outboxAttempts = new Map<string, number>();

  /** A fila de outbox em memória (demo) — persistência real no SQLite. */
  get pendingOutbox(): ReadonlyArray<PendingOperation> {
    return this.outbox;
  }

  /** Adapta o MemoryStore à interface OutboxSource usada pelo @ghost/sync. */
  asOutboxSource(): OutboxSource {
    return {
      pending: async (limit = 100) => this.outbox.slice(0, limit),
      markSent: async (id: string) => {
        this.outboxSent.set(id, "");
      },
      markFailed: async (id: string, error: string) => {
        this.outboxSent.set(id, error);
        this.outboxAttempts.set(id, (this.outboxAttempts.get(id) ?? 0) + 1);
      },
    };
  }

  /** Número de entradas ainda não sincronizadas. */
  get outboxCount(): number {
    return this.outbox.filter((o) => !this.outboxSent.has(o.id)).length;
  }

  /**
   * Enfileira uma operação de sincronização no outbox (SYNC-02). Centraliza o
   * `id`/shape para que cada mutação só declare operação, entidade, id e payload.
   */
  private enqueue(
    operation: PendingOperation["operation"],
    entity: string,
    entityId: string,
    payload: Record<string, unknown>,
  ): void {
    this.outbox.push({ id: crypto.randomUUID(), operation, entity, entityId, payload });
  }

  async createWorkspace(input: { name: string; persona: PersonaType; voice?: Partial<VoiceConfig>; selfReportedSSI?: number | null; ownerId?: string }): Promise<Workspace> {
    const voice: VoiceConfig = { ...DEFAULT_VOICE_CONFIG, ...input.voice };
    const ws: Workspace = {
      id: crypto.randomUUID(),
      name: input.name,
      persona: input.persona,
      voice,
      // Quota mensal padrão por conta (Plano Free). O quotaLoader devolve o
      // mesmo valor (DEFAULT_AI_QUOTA_MONTHLY_TOKENS) em load().
      aiQuotaMonthlyTokens: DEFAULT_AI_QUOTA_MONTHLY_TOKENS,
      aiQuotaUsedTokens: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.workspaces.set(ws.id, ws);
    // SYNC-01: registar no outbox para o workspace sincronizar na cloud.
    // Payload projetado nas colunas reais de `workspaces`. DATA-02: a quota
    // passa a ser incluída (as colunas existem desde 20260908000000); voice
    // continua local (sem coluna). toDbRow faz camelCase→snake_case
    // (aiQuotaMonthlyTokens → ai_quota_monthly_tokens).
    this.outbox.push({
      id: crypto.randomUUID(),
      operation: "upsert",
      entity: "workspace",
      entityId: ws.id,
      payload: {
        id: ws.id,
        name: ws.name,
        persona: ws.persona,
        ownerId: input.ownerId,
        aiQuotaMonthlyTokens: ws.aiQuotaMonthlyTokens,
        aiQuotaUsedTokens: ws.aiQuotaUsedTokens,
        createdAt: ws.createdAt,
        updatedAt: ws.updatedAt,
      },
    });
    // SSI autorreportado pedido logo no início (decisão v0.2): persiste nas
    // preferências de maturidade para o computeMaturity o reutilizar.
    if (input.selfReportedSSI !== undefined) {
      this.maturityPrefs.set(ws.id, {
        selfReportedSSI: input.selfReportedSSI,
        selfNominationSubmitted: false,
      });
    }
    // Keywords iniciais vêm do preset da persona (RF-07: configuração por
    // conta, nunca derivada do texto livre de objetivos — bug T6.1.2).
    // O utilizador pode editá-las explicitamente via T6.2.3.
    const preset = getPersonaPreset(input.persona);
    this.keywordProfiles.set(ws.id, {
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      priorityKeywords: [...preset.priorityKeywords],
      differentiationKeywords: [...preset.differentiationKeywords],
      preset: input.persona,
      isActive: true,
      createdAt: ws.createdAt,
      updatedAt: ws.updatedAt,
    });
    return ws;
  }

  async getWorkspace(id: string): Promise<Workspace | null> {
    return this.workspaces.get(id) ?? null;
  }

  async updateWorkspace(
    id: string,
    patch: { name?: string; persona?: PersonaType; voice?: Partial<VoiceConfig> },
  ): Promise<Workspace> {
    const ws = this.workspaces.get(id);
    if (!ws) throw new Error("workspace não encontrado");
    const updated: Workspace = {
      ...ws,
      name: patch.name ?? ws.name,
      persona: patch.persona ?? ws.persona,
      voice: patch.voice ? { ...ws.voice, ...patch.voice } : ws.voice,
      updatedAt: new Date().toISOString(),
    };
    this.workspaces.set(id, updated);
    // SYNC-02: sincronizar alterações de nome/persona (payload projetado nas
    // colunas reais de `workspaces`; owner_id não muda, voice/quota são locais).
    this.enqueue("update", "workspace", id, {
      id,
      name: updated.name,
      persona: updated.persona,
      updatedAt: updated.updatedAt,
    });
    return updated;
  }

  async createStory(input: { workspaceId: string; title: string; context: string; fact: string; number?: string; categories: StoryBankItem["categories"]; sensitive?: boolean }): Promise<StoryBankItem> {
    const now = new Date().toISOString();
    const story: StoryBankItem = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      title: input.title,
      context: input.context,
      fact: input.fact,
      number: input.number,
      categories: input.categories,
      reuseCount: 0,
      lastUsedAt: null,
      sensitive: input.sensitive ?? false,
      createdAt: now,
      updatedAt: now,
    };
    this.stories.set(story.id, story);
    this.outbox.push({ id: crypto.randomUUID(), operation: "insert", entity: "story_bank_item", entityId: story.id, payload: story as unknown as Record<string, unknown> });
    return story;
  }

  async listStories(workspaceId: string): Promise<StoryBankItem[]> {
    return [...this.stories.values()].filter((s) => s.workspaceId === workspaceId);
  }

  async updateStory(
    id: string,
    patch: Partial<Pick<StoryBankItem, "title" | "context" | "fact" | "number" | "categories" | "sensitive">>,
  ): Promise<StoryBankItem> {
    const existing = this.stories.get(id);
    if (!existing) throw new Error("história não encontrada");
    const updated: StoryBankItem = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.stories.set(id, updated);
    this.outbox.push({
      id: crypto.randomUUID(),
      operation: "update",
      entity: "story_bank_item",
      entityId: id,
      payload: updated as unknown as Record<string, unknown>,
    });
    return updated;
  }

  async removeStory(id: string): Promise<void> {
    this.stories.delete(id);
    this.outbox.push({
      id: crypto.randomUUID(),
      operation: "delete",
      entity: "story_bank_item",
      entityId: id,
      payload: { id },
    });
  }

  async registerStoryUse(storyId: string): Promise<void> {
    const story = this.stories.get(storyId);
    if (!story) throw new Error("história não encontrada");
    story.reuseCount += 1;
    story.lastUsedAt = new Date().toISOString();
    story.updatedAt = story.lastUsedAt;
    this.outbox.push({ id: crypto.randomUUID(), operation: "update", entity: "story_bank_item", entityId: storyId, payload: story as unknown as Record<string, unknown> });
  }

  async suggestLeastUsedStory(workspaceId: string, idempotencyKey: string): Promise<StoryBankItem | null> {
    const key = `${workspaceId}:${idempotencyKey}`;
    if (this.storySuggestions.has(key)) return null;
    const available = [...this.stories.values()]
      .filter((s) => s.workspaceId === workspaceId)
      .sort((a, b) => a.reuseCount - b.reuseCount || a.createdAt.localeCompare(b.createdAt));
    const first = available[0];
    if (!first) return null;
    this.storySuggestions.set(key, first.id);
    return first;
  }

  async createRedactionRule(input: { workspaceId: string; forbiddenTerm: string; substituteTerm: string }): Promise<RedactionRule> {
    const now = new Date().toISOString();
    const rule: RedactionRule = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      forbiddenTerm: input.forbiddenTerm,
      substituteTerm: input.substituteTerm,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.redactionRules.set(rule.id, rule);
    return rule;
  }

  async listRedactionRules(workspaceId: string): Promise<RedactionRule[]> {
    return [...this.redactionRules.values()].filter((r) => r.workspaceId === workspaceId);
  }

  async updateRedactionRule(
    id: string,
    patch: { forbiddenTerm?: string; substituteTerm?: string; isActive?: boolean },
  ): Promise<RedactionRule> {
    const rule = this.redactionRules.get(id);
    if (!rule) throw new Error("regra de redação não encontrada");
    const updated: RedactionRule = {
      ...rule,
      forbiddenTerm: patch.forbiddenTerm ?? rule.forbiddenTerm,
      substituteTerm: patch.substituteTerm ?? rule.substituteTerm,
      isActive: patch.isActive ?? rule.isActive,
      updatedAt: new Date().toISOString(),
    };
    this.redactionRules.set(id, updated);
    return updated;
  }

  async removeRedactionRule(id: string): Promise<void> {
    this.redactionRules.delete(id);
  }

  async getKeywordProfile(workspaceId: string): Promise<KeywordProfile | null> {
    return this.keywordProfiles.get(workspaceId) ?? null;
  }

  async updateKeywordProfile(
    workspaceId: string,
    patch: { priorityKeywords?: string[]; differentiationKeywords?: string[]; isActive?: boolean },
  ): Promise<KeywordProfile> {
    const existing = this.keywordProfiles.get(workspaceId);
    if (!existing) throw new Error("KeywordProfile não encontrado");
    const updated: KeywordProfile = {
      ...existing,
      priorityKeywords: patch.priorityKeywords ?? existing.priorityKeywords,
      differentiationKeywords: patch.differentiationKeywords ?? existing.differentiationKeywords,
      isActive: patch.isActive ?? existing.isActive,
      updatedAt: new Date().toISOString(),
    };
    this.keywordProfiles.set(workspaceId, updated);
    return updated;
  }

  async saveProfile(profile: Profile): Promise<void> {
    this.profiles.set(profile.workspaceId, profile);
  }

  async getProfile(workspaceId: string): Promise<Profile | null> {
    return this.profiles.get(workspaceId) ?? null;
  }

  async auditProfile(profile: Profile): Promise<ProfileAudit> {
    const audit = auditProfile(profile);
    this.audits.set(audit.id, audit);
    return audit;
  }

  async saveDraft(draft: GeneratedDraft): Promise<{ item: ContentItem; gate: ContentGateResult }> {
    // RF-03: guarda o gate primeiro e associa o item.
    this.gates.set(draft.gateResult.id, draft.gateResult);
    const item: ContentItem = {
      ...draft.item,
      lastGateResultId: draft.gateResult.status === "approved" ? draft.gateResult.id : null,
    };
    this.contents.set(item.id, item);
    this.outbox.push({ id: crypto.randomUUID(), operation: "upsert", entity: "content_item", entityId: item.id, payload: item as unknown as Record<string, unknown> });
    return { item, gate: draft.gateResult };
  }

  async listContent(workspaceId: string, status?: ContentStatus): Promise<ContentItem[]> {
    return [...this.contents.values()]
      .filter((c) => c.workspaceId === workspaceId && (!status || c.status === status))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async updateContentStatus(id: string, status: ContentStatus): Promise<ContentItem> {
    const item = this.contents.get(id);
    if (!item) throw new Error(`conteúdo não encontrado: ${id}`);
    const now = new Date().toISOString();
    const updated: ContentItem = {
      ...item,
      status,
      // Ao publicar, regista publishedAt (a cadência da maturidade usa este campo).
      publishedAt: status === "published" ? (item.publishedAt ?? now) : item.publishedAt,
      updatedAt: now,
    };
    this.contents.set(id, updated);
    return updated;
  }

  async upsertCalendarEntry(entry: Omit<CalendarEntry, "createdAt" | "updatedAt">): Promise<CalendarEntry> {
    const now = new Date().toISOString();
    const full: CalendarEntry = { ...entry, createdAt: now, updatedAt: now };
    this.calendar.set(full.id, full);
    // SYNC-02: calendar_entry sincroniza (domínio ↔ colunas verificados, enums alinhados).
    this.enqueue("upsert", "calendar_entry", full.id, full as unknown as Record<string, unknown>);
    return full;
  }

  async listCalendarWeek(workspaceId: string, weekKey: string): Promise<CalendarEntry[]> {
    return [...this.calendar.values()]
      .filter((c) => c.workspaceId === workspaceId && c.weekKey === weekKey)
      .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
  }

  async entriesDue(workspaceId: string, now: string): Promise<CalendarEntry[]> {
    return [...this.calendar.values()]
      .filter((c) => c.workspaceId === workspaceId && c.status === "scheduled" && c.scheduledFor <= now)
      .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
  }

  async markCalendarPublished(id: string, publishedAt: string | null, publishError?: string | null): Promise<CalendarEntry | null> {
    const existing = this.calendar.get(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const status: CalendarEntry["status"] = publishError ? "scheduled" : "published";
    const updated: CalendarEntry = {
      ...existing,
      status,
      publishedAt,
      publishError: publishError ?? null,
      updatedAt: now,
    };
    this.calendar.set(id, updated);
    // SYNC-02: propaga estado de publicação da entrada.
    this.enqueue("update", "calendar_entry", id, updated as unknown as Record<string, unknown>);
    return updated;
  }

  async upsertContact(
    contact: Omit<
      Contact,
      | "createdAt"
      | "updatedAt"
      | "priority"
      | "tier"
      | "connectionPhase"
      | "lastDMAt"
      | "commentActivityStartedAt"
    > & {
      priority?: Contact["priority"];
      tier?: Contact["tier"];
      connectionPhase?: Contact["connectionPhase"];
      lastDMAt?: Contact["lastDMAt"];
      commentActivityStartedAt?: Contact["commentActivityStartedAt"];
    },
  ): Promise<Contact> {
    const now = new Date().toISOString();
    const full: Contact = {
      priority: "medium",
      tier: 2,
      connectionPhase: "observing",
      lastDMAt: null,
      commentActivityStartedAt: null,
      ...contact,
      createdAt: now,
      updatedAt: now,
    };
    this.contacts.set(full.id, full);
    return full;
  }

  async listContacts(workspaceId: string): Promise<Contact[]> {
    return [...this.contacts.values()]
      .filter((c) => c.workspaceId === workspaceId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async removeContact(id: string): Promise<void> {
    this.contacts.delete(id);
  }

  // ── Leads (Lead Magnet — funil de captação) ────────────────────────────
  async createLead(input: {
    workspaceId: string;
    name: string;
    email?: string;
    linkedinUrl?: string;
    company?: string;
    position?: string;
    source?: Lead["source"];
    tier?: Lead["tier"];
    notes?: string;
  }): Promise<Lead> {
    const now = new Date().toISOString();
    const full: Lead = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      name: input.name,
      email: input.email,
      linkedinUrl: input.linkedinUrl,
      company: input.company,
      position: input.position,
      status: "new",
      tier: input.tier ?? 2,
      source: input.source ?? "manual",
      notes: input.notes,
      lastContactAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.leads.set(full.id, full);
    // SYNC-02: lead sincroniza (domínio ↔ colunas verificados, enums alinhados).
    this.enqueue("insert", "lead", full.id, full as unknown as Record<string, unknown>);
    return full;
  }

  async listLeads(workspaceId: string, status?: Lead["status"]): Promise<Lead[]> {
    return [...this.leads.values()]
      .filter((l) => l.workspaceId === workspaceId && (!status || l.status === status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async updateLead(id: string, patch: { status?: Lead["status"]; tier?: Lead["tier"]; notes?: string }): Promise<Lead | null> {
    const existing = this.leads.get(id);
    if (!existing) return null;
    const updated: Lead = {
      ...existing,
      status: patch.status ?? existing.status,
      tier: patch.tier ?? existing.tier,
      notes: patch.notes !== undefined ? patch.notes : existing.notes,
      updatedAt: new Date().toISOString(),
    };
    this.leads.set(id, updated);
    // SYNC-02: propaga alterações de estado/tier/notas do lead.
    this.enqueue("update", "lead", id, updated as unknown as Record<string, unknown>);
    return updated;
  }

  async removeLead(id: string): Promise<void> {
    this.leads.delete(id);
    // SYNC-02: remoção propaga delete à cloud (payload não é usado no delete).
    this.enqueue("delete", "lead", id, {});
  }

  leadStats(workspaceId: string): { total: number; byStatus: Record<Lead["status"], number>; conversionRate: number } {
    const all = [...this.leads.values()].filter((l) => l.workspaceId === workspaceId);
    const byStatus: Record<Lead["status"], number> = { new: 0, contacted: 0, qualified: 0, nurturing: 0, converted: 0, lost: 0 };
    for (const l of all) byStatus[l.status] = (byStatus[l.status] ?? 0) + 1;
    const total = all.length;
    return {
      total,
      byStatus,
      conversionRate: total > 0 ? Math.round(((byStatus.converted ?? 0) / total) * 100) : 0,
    };
  }

  async getAnalytics(workspaceId: string, days = 30): Promise<WorkspaceAnalytics> {
    const wsContents = [...this.contents.values()].filter((c) => c.workspaceId === workspaceId);
    const wsEngagements = [...this.engagements.values()].filter((e) => e.workspaceId === workspaceId);
    const wsContacts = [...this.contacts.values()].filter((c) => c.workspaceId === workspaceId);
    const wsLeads = [...this.leads.values()].filter((l) => l.workspaceId === workspaceId);
    const wsAiRuns = [...this.aiRuns.values()].filter((r) => r.workspaceId === workspaceId);
    return computeWorkspaceAnalytics(
      { contents: wsContents, engagements: wsEngagements, contacts: wsContacts, leads: wsLeads, aiRuns: wsAiRuns },
      days,
    );
  }

  // ── Billing/upgrade — pedidos de subscrição (planos KZ + admin) ────────
  async createBillingRequest(input: {
    workspaceId: string;
    plan: PlanTier;
    billingCycle?: BillingCycle;
    paymentMethod: PaymentMethod;
    paymentRef: string;
    amountKz: number;
    receiptUrl?: string;
    receiptStoragePath?: string;
    notes?: string;
  }): Promise<BillingRequest> {
    const now = new Date().toISOString();
    const req: BillingRequest = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      plan: input.plan,
      billingCycle: input.billingCycle ?? "monthly",
      paymentMethod: input.paymentMethod,
      paymentRef: input.paymentRef,
      amountKz: input.amountKz,
      status: "pending",
      receiptUrl: input.receiptUrl,
      receiptStoragePath: input.receiptStoragePath,
      notes: input.notes,
      decidedBy: null,
      decidedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.billingRequests.set(req.id, req);
    return req;
  }

  async listBillingRequests(workspaceId?: string, status?: PaymentStatus): Promise<BillingRequest[]> {
    return [...this.billingRequests.values()]
      .filter((r) => (!workspaceId || r.workspaceId === workspaceId) && (!status || r.status === status))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async updateBillingRequestStatus(id: string, status: PaymentStatus, decidedBy: string | null): Promise<BillingRequest | null> {
    const existing = this.billingRequests.get(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: BillingRequest = {
      ...existing,
      status,
      decidedBy,
      decidedAt: status === "pending" ? null : now,
      updatedAt: now,
    };
    this.billingRequests.set(id, updated);
    return updated;
  }

  // ── Ledger de créditos (auditoria transacional de consumo) ────────────────
  async deductCredits(workspaceId: string, amount: number, reason: string, userId?: string): Promise<CreditTransaction> {
    const balance = await this.getCreditBalance(workspaceId);
    const balanceAfter = balance - amount;
    if (balanceAfter < 0) throw new Error("Créditos insuficientes");
    const tx: CreditTransaction = {
      id: crypto.randomUUID(),
      workspaceId,
      userId: userId ?? null,
      amount: -amount,
      balanceAfter,
      reason,
      createdAt: new Date().toISOString(),
    };
    this.creditTransactions.push(tx);
    return tx;
  }

  async listCreditTransactions(workspaceId: string): Promise<CreditTransaction[]> {
    return this.creditTransactions
      .filter((t) => t.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getCreditBalance(workspaceId: string): Promise<number> {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) return 0;
    const plan = ws.persona; // simplificado; os limites reais virão do plano ativo
    const totalDeducted = this.creditTransactions
      .filter((t) => t.workspaceId === workspaceId)
      .reduce((sum, t) => sum + t.amount, 0);
    // Para o MemoryStore, base de 10 créditos (free) + totalDeducted (negativo)
    return 10 + totalDeducted;
  }

  // ── Membros e RBAC de workspace (Painel Admin) ───────────────────────────
  async listWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const existing = [...this.members.values()].filter((m) => m.workspaceId === workspaceId);
    if (existing.length > 0) return existing;

    // Seed inicial para o workspace se ainda não tiver membros registados
    const now = new Date().toISOString();
    const owner: WorkspaceMember = {
      id: crypto.randomUUID(),
      workspaceId,
      userId: "user-owner-default",
      name: "Administrador do Workspace",
      email: "owner@ghostprofile.ao",
      role: "owner",
      createdAt: now,
      updatedAt: now,
    };
    const approver: WorkspaceMember = {
      id: crypto.randomUUID(),
      workspaceId,
      userId: "user-approver-default",
      name: "Gestor Editorial",
      email: "editorial@ghostprofile.ao",
      role: "approver",
      createdAt: now,
      updatedAt: now,
    };
    const member: WorkspaceMember = {
      id: crypto.randomUUID(),
      workspaceId,
      userId: "user-member-default",
      name: "Redator Convidado",
      email: "redator@ghostprofile.ao",
      role: "member",
      createdAt: now,
      updatedAt: now,
    };

    this.members.set(owner.id, owner);
    this.members.set(approver.id, approver);
    this.members.set(member.id, member);

    return [owner, approver, member];
  }

  async updateWorkspaceMemberRole(
    workspaceId: string,
    memberId: string,
    role: WorkspaceRole,
    updatedByUserId?: string,
  ): Promise<WorkspaceMember> {
    const member = this.members.get(memberId);
    if (!member || member.workspaceId !== workspaceId) {
      throw new Error("Membro não encontrado neste workspace.");
    }

    // TASK: Bloqueio de auto-rebaixamento de papel (self-role lock)
    if (updatedByUserId && member.userId === updatedByUserId && role !== "owner") {
      throw new Error("Não podes alterar ou rebaixar o teu próprio papel de owner (self-role lock).");
    }

    const updated: WorkspaceMember = {
      ...member,
      role,
      updatedAt: new Date().toISOString(),
    };
    this.members.set(memberId, updated);
    return updated;
  }

  // ── Media upload (avatar, imagens, comprovativos) ──────────────────────
  async createMediaItem(input: {
    workspaceId: string;
    kind: MediaKind;
    mime: string;
    originalName: string;
    size: number;
    localPath: string;
  }): Promise<MediaItem> {
    const now = new Date().toISOString();
    const item: MediaItem = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      kind: input.kind,
      mime: input.mime,
      originalName: input.originalName,
      size: input.size,
      localPath: input.localPath,
      remoteUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    this.mediaItems.set(item.id, item);
    return item;
  }

  async listMediaItems(workspaceId: string): Promise<MediaItem[]> {
    return [...this.mediaItems.values()]
      .filter((m) => m.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  removeMediaItem(id: string): void {
    this.mediaItems.delete(id);
  }

  async recordEngagement(
    input: Omit<PostEngagement, "createdAt" | "updatedAt" | "saves" | "longComments" | "repliedWithin90min"> &
      Partial<Pick<PostEngagement, "saves" | "longComments" | "repliedWithin90min">>,
  ): Promise<PostEngagement> {
    const now = new Date().toISOString();
    // RF-3.1 — defaults do score ponderado quando omissos (espelha o schema).
    const full: PostEngagement = {
      ...input,
      saves: input.saves ?? 0,
      longComments: input.longComments ?? 0,
      repliedWithin90min: input.repliedWithin90min ?? false,
      createdAt: now,
      updatedAt: now,
    };
    this.engagements.set(full.id, full);
    return full;
  }

  async listEngagements(workspaceId: string): Promise<PostEngagement[]> {
    return [...this.engagements.values()]
      .filter((e) => e.workspaceId === workspaceId)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }

  async createReferenceDocument(input: {
    workspaceId: string;
    title: string;
    description?: string;
    contentType: ReferenceDocument["contentType"];
    fileUrl: string;
    sizeBytes?: number;
  }): Promise<ReferenceDocument> {
    const now = new Date().toISOString();
    const doc: ReferenceDocument = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      title: input.title,
      description: input.description,
      contentType: input.contentType,
      fileUrl: input.fileUrl,
      sizeBytes: input.sizeBytes ?? 0,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.referenceDocuments.set(doc.id, doc);
    return doc;
  }

  async listReferenceDocuments(workspaceId: string): Promise<ReferenceDocument[]> {
    return [...this.referenceDocuments.values()]
      .filter((d) => d.workspaceId === workspaceId)
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  async removeReferenceDocument(id: string): Promise<void> {
    this.referenceDocuments.delete(id);
  }

  // ─── AiGateway (T6.4.1): AiRunStore ────────────────────────────────────
  async createRun(run: AiRun): Promise<AiRun> {
    if (run.idempotencyKey) {
      const existing = await this.findByKey(run.workspaceId, run.idempotencyKey);
      if (existing) return existing;
    }
    this.aiRuns.set(run.id, run);
    return run;
  }

  async findByKey(workspaceId: string, idempotencyKey: string): Promise<AiRun | null> {
    for (const run of this.aiRuns.values()) {
      if (run.workspaceId === workspaceId && run.idempotencyKey === idempotencyKey) return run;
    }
    return null;
  }

  async updateStatus(id: string, status: AiRun["status"], completedAt: string | null, error: string | null = null): Promise<void> {
    const run = this.aiRuns.get(id);
    if (!run) throw new Error(`AiRun não encontrado: ${id}`);
    this.aiRuns.set(id, { ...run, status, completedAt, error });
  }

  // ─── AiGateway (T6.4.1): QuotaLoader ───────────────────────────────────
  async load(workspaceId: string): Promise<{ monthlyTokens: number; usedTokens: number }> {
    return (
      this.quotas.get(workspaceId) ?? {
        monthlyTokens: DEFAULT_AI_QUOTA_MONTHLY_TOKENS, // quota demo padrão por conta
        usedTokens: 0,
      }
    );
  }

  async save(workspaceId: string, quota: { monthlyTokens: number; usedTokens: number }): Promise<void> {
    this.quotas.set(workspaceId, quota);
  }

  // ─── Escala Ghost: maturidade (computeMaturity + snapshot) ─────────────
  private lastMaturitySnapshot(workspaceId: string): MaturitySnapshot | null {
    let last: MaturitySnapshot | null = null;
    for (const s of this.maturitySnapshots.values()) {
      if (s.workspaceId !== workspaceId) continue;
      if (!last || s.computedAt > last.computedAt) last = s;
    }
    return last;
  }

  async computeMaturity(
    workspaceId: string,
    opts?: { selfReportedSSI?: number | null; selfNominationSubmitted?: boolean; now?: string },
  ): Promise<MaturityResult> {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) throw new Error(`workspace não encontrado: ${workspaceId}`);

    const now = opts?.now ?? new Date().toISOString();

    // Auditorias: mais recente + últimas 90 dias (reauditoria ≥85).
    const audits = [...this.audits.values()]
      .filter((a) => a.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const latestAudit = audits[0] ?? null;
    const recentAudits = audits
      .filter((a) => withinDays(a.createdAt, 90, now))
      .map((a) => ({ completenessScore: a.completenessScore, createdAt: a.createdAt }));

    // Conteúdo publicado nos últimos 90 dias (cadência, hooks, formatos).
    const recentPublishedContent = [...this.contents.values()]
      .filter(
        (c) =>
          c.workspaceId === workspaceId &&
          c.status === "published" &&
          c.publishedAt !== null &&
          withinDays(c.publishedAt, 90, now),
      )
      .map((c) => ({ type: c.type, body: c.body, publishedAt: c.publishedAt as string }));

    // Histórias com uso registado nos últimos 90 dias.
    const recentlyUsedStories = [...this.stories.values()]
      .filter(
        (s) =>
          s.workspaceId === workspaceId &&
          s.lastUsedAt !== null &&
          withinDays(s.lastUsedAt, 90, now),
      )
      .map((s) => ({ id: s.id, lastUsedAt: s.lastUsedAt as string }));

    // Contactos de prioridade "high" (a interação nos últimos 60 dias é
    // avaliada dentro do computeMaturity). Enum do domínio: high|medium|low.
    const activeHighPriorityContacts = [...this.contacts.values()]
      .filter(
        (c) =>
          c.workspaceId === workspaceId &&
          (c.priority === "high"),
      )
      .map((c) => ({ priority: c.priority, lastInteractionAt: c.lastInteractionAt }));

    const prefs = this.maturityPrefs.get(workspaceId) ?? {
      selfReportedSSI: null,
      selfNominationSubmitted: false,
    };
    const selfReportedSSI = opts?.selfReportedSSI ?? prefs.selfReportedSSI;
    const selfNominationSubmitted = opts?.selfNominationSubmitted ?? prefs.selfNominationSubmitted;

    const input: MaturityInput = {
      workspace: { persona: ws.persona, voice: ws.voice },
      latestAudit: latestAudit
        ? { completenessScore: latestAudit.completenessScore, createdAt: latestAudit.createdAt }
        : null,
      recentAudits,
      recentPublishedContent,
      recentlyUsedStories,
      activeHighPriorityContacts,
      selfReportedSSI,
      selfNominationSubmitted,
      now,
    };

    const result = computeMaturity(input);
    this.maturityPrefs.set(workspaceId, { selfReportedSSI, selfNominationSubmitted });

    // Política de snapshot: grava só quando o nível muda ou passam 30 dias
    // desde o último snapshot (spec v0.2, não a cada view).
    const lastSnap = this.lastMaturitySnapshot(workspaceId);
    const stale = !lastSnap || !withinDays(lastSnap.computedAt, 30, now);
    if (stale || (lastSnap && lastSnap.level !== result.level)) {
      const snap: MaturitySnapshot = {
        id: crypto.randomUUID(),
        workspaceId,
        level: result.level,
        checks: result.checks,
        maturityVersion: MATURITY_VERSION,
        selfReportedSSI,
        selfNominationSubmitted,
        computedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      this.maturitySnapshots.set(snap.id, snap);
      // SSI-01: sincronizar o snapshot (histórico de SSI). Payload em snake_case
      // EXPLÍCITO porque o camelToSnake genérico não trata o acrónimo:
      // `selfReportedSSI`→"self_reported_s_s_i" (coluna é `self_reported_ssi`) e
      // `checks`→"checks" (coluna é `checks_json`). Chaves já snake passam intactas.
      this.enqueue("insert", "maturity_snapshot", snap.id, {
        id: snap.id,
        workspace_id: snap.workspaceId,
        level: snap.level,
        checks_json: snap.checks,
        maturity_version: snap.maturityVersion,
        self_reported_ssi: snap.selfReportedSSI,
        self_nomination_submitted: snap.selfNominationSubmitted,
        computed_at: snap.computedAt,
        created_at: snap.createdAt,
        updated_at: snap.updatedAt,
      });
    }
    return result;
  }

  async getMaturityPrefs(workspaceId: string): Promise<{ selfReportedSSI: number | null; selfNominationSubmitted: boolean }> {
    return this.maturityPrefs.get(workspaceId) ?? { selfReportedSSI: null, selfNominationSubmitted: false };
  }

  async getLinkedInConnection(workspaceId: string): Promise<IntegrationConnection | null> {
    for (const c of this.integrations.values()) {
      if (c.workspaceId === workspaceId && c.provider === "linkedin") return c;
    }
    return null;
  }

  async upsertLinkedInConnection(
    workspaceId: string,
    details?: { scopes?: string[]; tokenRef?: string },
  ): Promise<IntegrationConnection> {
    const existing = await this.getLinkedInConnection(workspaceId);
    const now = new Date().toISOString();
    if (existing) {
      const updated: IntegrationConnection = {
        ...existing,
        status: "connected",
        scopes: details?.scopes ?? existing.scopes,
        tokenRef: details?.tokenRef ?? existing.tokenRef,
        connectedAt: now,
        updatedAt: now,
      };
      this.integrations.set(existing.id, updated);
      return updated;
    }
    const connection: IntegrationConnection = {
      id: crypto.randomUUID(),
      workspaceId,
      provider: "linkedin",
      status: "connected",
      scopes: details?.scopes ?? ["w_member_social", "openid", "profile", "email"],
      tokenRef: details?.tokenRef ?? "oauth_token_ref",
      connectedAt: now,
      expiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString(),
      createdAt: now,
      updatedAt: now,
    };
    this.integrations.set(connection.id, connection);
    return connection;
  }

  async listMaturitySnapshots(workspaceId: string): Promise<MaturitySnapshot[]> {
    return [...this.maturitySnapshots.values()]
      .filter((s) => s.workspaceId === workspaceId)
      .sort((a, b) => b.computedAt.localeCompare(a.computedAt));
  }
}

/** Verdadeiro se `iso` está dentro dos últimos `days` dias antes de `nowIso`. */
function withinDays(iso: string, days: number, nowIso: string): boolean {
  const t = new Date(iso).getTime();
  const now = new Date(nowIso).getTime();
  return t >= now - days * 24 * 60 * 60 * 1000 && t <= now;
}

/** Factory: devolve a instância de store usada pela UI. */
export function createAppStore(): AppStore {
  return new MemoryStore();
}
