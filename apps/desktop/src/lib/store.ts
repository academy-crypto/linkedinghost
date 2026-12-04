import type { OutboxSource, PendingOperation } from "@ghost/sync";
import { ENTITY_TABLES } from "@ghost/sync";
import { LinkedInProfileSnapshotSchema } from "@ghost/domain";
import type {
  BillingRequest,
  BillingRequestType,
  BoosterId,
  CalendarEntry,
  CalendarEntryCreateInput,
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
  IntegrationStatus,
  PostEngagement,
  BillingCycle,
  MediaItem,
  MediaKind,
  PostMedia,
  WorkspaceMember,
  WorkspaceRole,
  InviteMemberResult,
  WorkspaceInvitation,
  Subscription,
  AuditEvent,
  ProfileSnapshot,
  WorkspaceEvidence,
} from "@ghost/domain";
import {
  getPersonaPreset,
  computeMaturity,
  MATURITY_VERSION,
  DEFAULT_AI_QUOTA_MONTHLY_TOKENS,
  DEFAULT_VOICE_CONFIG,
  DEFAULT_PROFILE_SNAPSHOT,
  PLANS,
  getBoosterConfig,
  ProfileSnapshotSchema,
  VoiceConfigSchema,
  type MaturityInput,
} from "@ghost/domain";
import { auditProfile, type GeneratedDraft } from "@ghost/content-engine";
import { computeWorkspaceAnalytics, type WorkspaceAnalytics } from "@ghost/analytics";
import { getSupabaseClient, mapWorkspaceRowToDomain } from "./authService";
import {
  getStoredWorkspace,
  saveStoredWorkspace,
  purgeWorkspaceLocalStorage,
} from "./workspaceStorage";
export { purgeWorkspaceLocalStorage };
import { readOutboxJournal, writeOutboxJournal, purgeOutboxJournal } from "./secureOutboxStorage";
import type { SupportRequestType } from "./appState";

const sessionResetHooks = new Set<() => void>();

/**
 * Regista um callback síncrono a executar em logout (`purgeOnLogout`) e troca
 * de utilizador (`bindUser`), evitando dependência circular com serviços que
 * importam `appState` (que por sua vez instancia `MemoryStore` no carregamento).
 */
export function registerSessionResetHook(hook: () => void): void {
  sessionResetHooks.add(hook);
}

/** Mensagem legível de um erro devolvido pela RPC de créditos. */
function creditErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Falha ao debitar créditos no servidor";
}

/**
 * Distingue indisponibilidade de transporte (rede em baixo, função RPC ausente
 * da cache do PostgREST) de um erro de negócio/permissão (saldo insuficiente,
 * acesso negado). Só o primeiro grupo autoriza o modo local; o segundo é uma
 * decisão do servidor e tem de chegar ao utilizador.
 */
function isTransportCreditError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code === "string" && ["PGRST202", "PGRST301", "42883"].includes(code)) return true;
  if (typeof message === "string") {
    return /failed to fetch|fetch failed|networkerror|network request failed|load failed|timeout|timed out|econn|enotfound|offline/i.test(
      message,
    );
  }
  return false;
}

export interface AdminWorkspaceOverview {
  id: string;
  name: string;
  persona: PersonaType;
  ownerId: string | null;
  aiQuotaMonthlyTokens: number;
  aiQuotaUsedTokens: number;
  createdAt: string;
  activePlan: PlanTier;
  memberCount: number;
  pendingBillingCount: number;
  creditBalance: number;
}

export interface SupportRequestItem {
  id: string;
  userId: string;
  workspaceId?: string | null;
  workspaceName?: string | null;
  email: string;
  name: string;
  type: SupportRequestType;
  message: string;
  status: "pending" | "sent" | "archived";
  notified?: boolean;
  notificationSentAt?: string | null;
  userNotifiedAt?: string | null;
  publicReply?: string | null;
  adminNotes?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
}

export interface AuditEventItem {
  id: string;
  workspaceId: string | null;
  actorUserId: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface PlatformSettings {
  defaultMonthlyTokens: number;
  enabledPaymentMethods: PaymentMethod[];
  annualDiscountPct: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  publishBatchSize: number;
  publishMaxAttempts: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PlatformAdminUser {
  userId: string;
  email: string;
  fullName: string | null;
  createdAt: string;
}

export interface PublicBillingConfig {
  annualDiscountPct: number;
  enabledPaymentMethods: PaymentMethod[];
  defaultMonthlyTokens: number;
}

export interface WorkspaceBillingSummary {
  workspaceId: string;
  activePlan: PlanTier;
  planCredits: number;
  creditBalance: number;
  monthlyTokens: number;
  usedTokens: number;
  currentPeriodEnd: string | null;
  canManageBilling: boolean;
}

/**
 * Interface do armazenamento usada pela UI.
 * A persistência do produto é cloud-first (ADR-001): o Postgres/Supabase é a fonte
 * de verdade. O MemoryStore no cliente mantém estado em memória para a sessão; a
 * sobrevivência a recarregamentos (F5) e sincronização entre dispositivos é garantida
 * via outbox (push) e hydrateFromCloud (pull).
 */
export interface AppStore {
  // Workspaces
  createWorkspace(input: { name: string; persona: PersonaType; voice?: Partial<VoiceConfig>; profile?: Partial<ProfileSnapshot>; selfReportedSSI?: number | null; ownerId?: string }): Promise<Workspace>;
  getWorkspace(id: string): Promise<Workspace | null>;
  /**
   * Atualiza nome, persona, voz e perfil editorial da conta (ecrã Definições —
   * T6.2.1). Fase 2: `profile` (nicho, público prioritário, frases banidas)
   * passa a ser editável aqui pela mesma razão que a voz — é dado do workspace,
   * não configuração local do browser.
   */
  updateWorkspace(id: string, patch: { name?: string; persona?: PersonaType; voice?: Partial<VoiceConfig>; profile?: Partial<ProfileSnapshot> }): Promise<Workspace>;
  /**
   * Re-hidrata o workspace na memória a partir do localStorage.
   * Necessário porque o MemoryStore perde dados ao recarregar a página,
   * mas o appState restaura o workspace do localStorage para routing.
   */
  hydrateWorkspace(ws: Workspace): void;
  /**
   * PLANO E (Fase 1) — todos os workspaces da plataforma, para a consola de
   * Administração. A RLS `workspaces_select_platform_admin`
   * (20260920420000_platform_admins.sql) só devolve linhas ao super-admin; um
   * cliente continua a receber só o seu próprio workspace. Serve para resolver
   * `workspace_id → nome` na lista de pedidos de billing cross-workspace.
   */
  listAllWorkspaces(): Promise<Workspace[]>;
  /** Lista workspaces hidratados no store local (para troca rápida offline/demo ou multi-conta). */
  listLocalWorkspaces(): Workspace[];

  // Banco de evidências (Fase 2)
  /**
   * Regista uma evidência citável (claim + número + fonte + data). É a fonte de
   * verdade contra a qual o gate recusa números sem fonte registada — sem isto,
   * "usa um número real" é um convite a métrica inventada.
   */
  createEvidence(input: {
    workspaceId: string;
    claim: string;
    number?: string | null;
    source: string;
    date: string;
  }): Promise<WorkspaceEvidence>;
  listEvidence(workspaceId: string): Promise<WorkspaceEvidence[]>;
  updateEvidence(
    id: string,
    patch: { claim?: string; number?: string | null; source?: string; date?: string },
  ): Promise<WorkspaceEvidence>;
  removeEvidence(id: string): Promise<void>;

  // Stories
  createStory(input: { workspaceId: string; title: string; context: string; fact: string; number?: string; categories: StoryBankItem["categories"]; sensitive?: boolean }): Promise<StoryBankItem>;
  listStories(workspaceId: string): Promise<StoryBankItem[]>;
  updateStory(id: string, patch: Partial<Pick<StoryBankItem, "title" | "context" | "fact" | "number" | "categories" | "sensitive">>): Promise<StoryBankItem>;
  removeStory(id: string): Promise<void>;
  registerStoryUse(storyId: string): Promise<void>;
  suggestLeastUsedStory(
    workspaceId: string,
    idempotencyKey: string,
    options?: { returnExisting?: boolean },
  ): Promise<StoryBankItem | null>;

  // RPC calls to Supabase
  rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }>;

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
  getLatestAudit(workspaceId: string): Promise<ProfileAudit | null>;
  listAudits(workspaceId: string): Promise<ProfileAudit[]>;

  // Content
  saveDraft(draft: GeneratedDraft): Promise<{ item: ContentItem; gate: ContentGateResult }>;
  listContent(workspaceId: string, status?: ContentStatus): Promise<ContentItem[]>;
  /** Atualiza o estado de um conteúdo (ex: draft → published via T6.4.2). */
  updateContentStatus(id: string, status: ContentStatus): Promise<ContentItem>;

  // Calendar
  upsertCalendarEntry(entry: CalendarEntryCreateInput): Promise<CalendarEntry>;
  listCalendarWeek(workspaceId: string, weekKey: string): Promise<CalendarEntry[]>;
  listAllCalendarEntries(workspaceId: string): Promise<CalendarEntry[]>;
  /** Entradas agendadas cuja data alvo já passou (ciclo automático de publicação). */
  entriesDue(workspaceId: string, now: string): Promise<CalendarEntry[]>;
  /** Regista o resultado de uma tentativa de publicação (published ou erro/retry). */
  markCalendarPublished(id: string, publishedAt: string | null, publishError?: string | null): Promise<CalendarEntry | null>;
  /**
   * Fase 1 — reabre uma entrada em estado INCERTO para o ciclo a voltar a tentar.
   *
   * Existe separado de `markCalendarPublished` porque aquele método deriva o
   * estado do erro: `publishError` preenchido = "falhou, mostra isto"; sem erro =
   * "publicado". Não há forma de lhe pedir "não está publicado E não há erro a
   * mostrar" — e é exactamente esse o estado que a resposta do utilizador "não
   * saiu, tentar de novo" produz. Passar uma string vazia para contornar isto
   * seria depender de `""` ser falsy em JavaScript e de continuar a ser aceite
   * pela coluna; um método explícito diz o que quer, e não depende de coerção.
   */
  reopenCalendarEntry(id: string): Promise<CalendarEntry | null>;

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
      | "company"
      | "role"
      | "linkedinUrl"
      | "email"
      | "notes"
    > & {
      priority?: Contact["priority"];
      tier?: Contact["tier"];
      connectionPhase?: Contact["connectionPhase"];
      lastDMAt?: Contact["lastDMAt"];
      commentActivityStartedAt?: Contact["commentActivityStartedAt"];
      company?: string | null;
      role?: string | null;
      linkedinUrl?: string | null;
      email?: string | null;
      notes?: string | null;
    },
  ): Promise<Contact>;
  listContacts(workspaceId: string): Promise<Contact[]>;
  removeContact(id: string, workspaceId?: string): Promise<void>;

  // Leads (Lead Magnet — funil de captação)
  createLead(input: {
    workspaceId: string;
    contactId?: string | null;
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
  updateLead(
    id: string,
    patch: {
      contactId?: string | null;
      name?: string;
      email?: string | null;
      linkedinUrl?: string | null;
      company?: string | null;
      position?: string | null;
      source?: Lead["source"];
      status?: Lead["status"];
      tier?: Lead["tier"];
      notes?: string | null;
      lastContactAt?: string | null;
      interactionHistory?: Lead["interactionHistory"];
    },
    workspaceId?: string,
  ): Promise<Lead | null>;
  removeLead(id: string, workspaceId?: string): Promise<void>;
  leadStats(workspaceId: string): { total: number; byStatus: Record<Lead["status"], number>; conversionRate: number };

  // Analytics (offline, local-first) — agregações determinísticas dos dados locais
  getAnalytics(workspaceId: string, days?: number): Promise<WorkspaceAnalytics>;

  // Billing/upgrade — pedidos de subscrição (planos KZ + admin)
  createBillingRequest(input: {
    workspaceId: string;
    requestType?: BillingRequestType;
    plan?: PlanTier;
    billingCycle?: BillingCycle;
    boosterId?: BoosterId | null;
    paymentMethod: PaymentMethod;
    paymentRef: string;
    amountKz: number;
    receiptUrl?: string;
    receiptStoragePath?: string;
    notes?: string;
  }): Promise<BillingRequest>;
  cancelBillingRequest(id: string): Promise<BillingRequest | null>;
  uploadBillingReceipt(workspaceId: string, requestId: string, file: File): Promise<string>;
  getPublicBillingConfig(): Promise<PublicBillingConfig>;
  getWorkspaceBillingSummary(workspaceId: string): Promise<WorkspaceBillingSummary>;
  listBillingRequests(workspaceId?: string, status?: PaymentStatus): Promise<BillingRequest[]>;
  /**
   * PLANO E (Fase 1) — todos os pedidos de billing da plataforma, de TODOS os
   * workspaces, para a consola de Administração do platform admin.
   *
   * Diferença crucial face a `listBillingRequests`: NÃO filtra por
   * `workspace_id`. A RLS de `billing_requests` já resolve quem vê o quê
   * (is_platform_admin() devolve todas as linhas; um owner comum só recebe as
   * do seu próprio workspace). Aqui é precisamente o sítio onde a cache em
   * memória não serve: ela foi hidratada por `hydrateFromCloud` só com o
   * workspace corrente do utilizador logado — por isso a lista do Admin
   * aparecia vazia ("0 de 0") para pedidos de outros clientes mesmo com a RLS
   * a permitir o acesso.
   *
   * O resultado é hidratado na cache para que `updateBillingRequestStatus`
   * (aprovar/rejeitar na UI) encontre pedidos fora do workspace corrente.
   */
  listAllBillingRequests(): Promise<BillingRequest[]>;
  updateBillingRequestStatus(
    id: string,
    status: PaymentStatus,
    decidedBy: string | null,
    rejectionReason?: string | null,
  ): Promise<BillingRequest | null>;
  getReceiptSignedUrl(storagePath: string, expectedWorkspaceId?: string): Promise<string | null>;

  // Ledger de créditos (auditoria transacional de consumo)
  deductCredits(workspaceId: string, amount: number, reason: string, userId?: string, clientOperationId?: string): Promise<CreditTransaction>;
  listCreditTransactions(workspaceId: string, opts?: { forceRefresh?: boolean }): Promise<CreditTransaction[]>;
  getCreditBalance(workspaceId: string): Promise<number>;
  getActivePlan(workspaceId: string): Promise<PlanTier>;

  // Membros e RBAC de workspace (Painel Admin)
  listWorkspaceMembers(workspaceId: string, opts?: { forceRefresh?: boolean }): Promise<WorkspaceMember[]>;
  /**
   * AUDITORIA 2026-09-20 — OUTBOX-02. Chama `invite_workspace_member` via RPC
   * (resolve a identidade server-side); nunca enfileira no outbox genérico.
   * Ver `packages/sync/src/map.ts` para a razão desta exclusão deliberada.
   */
  inviteMember(input: { workspaceId: string; email: string; role?: "admin" | "member" }): Promise<InviteMemberResult>;
  /** Convites ainda por aceitar deste workspace — infraestrutura pronta; wiring na UI é passo seguinte. */
  listPendingInvitations(workspaceId: string): Promise<WorkspaceInvitation[]>;
  revokeInvitation(invitationId: string): Promise<void>;
  removeMember(memberId: string): Promise<void>;
  updateWorkspaceMemberRole(
    workspaceId: string,
    memberId: string,
    role: WorkspaceRole,
    updatedByUserId?: string,
  ): Promise<WorkspaceMember>;

  // Governança de Plataforma (Consola Admin)
  listWorkspacesOverview(): Promise<AdminWorkspaceOverview[]>;
  adjustWorkspaceQuota(
    workspaceId: string,
    input: { monthlyTokens?: number; creditDelta?: number; reason: string },
  ): Promise<void>;
  listSupportRequests(): Promise<SupportRequestItem[]>;
  listMySupportRequests(): Promise<SupportRequestItem[]>;
  createSupportRequest(input: {
    userId: string;
    email: string;
    name: string;
    type: SupportRequestType;
    message: string;
    workspaceId?: string | null;
    workspaceName?: string | null;
  }): Promise<SupportRequestItem>;
  updateSupportRequestStatus(
    id: string,
    status: SupportRequestItem["status"],
    adminNotes?: string,
    publicReply?: string,
  ): Promise<SupportRequestItem | null>;
  getPlatformSettings(): Promise<PlatformSettings>;
  updatePlatformSettings(
    patch: Partial<Omit<PlatformSettings, "updatedBy" | "updatedAt">>,
  ): Promise<PlatformSettings>;
  listPlatformAdmins(): Promise<PlatformAdminUser[]>;
  addPlatformAdmin(email: string): Promise<PlatformAdminUser>;
  removePlatformAdmin(userId: string): Promise<void>;

  // Media upload (avatar, imagens, comprovativos)
  /**
   * MEDIA-02: o input já não aceita `localPath` com conteúdo. A store guarda um
   * placeholder opaco local (`pending:<id>`), e o payload sincronizado OMITE o
   * campo — bytes de ficheiro nunca entram no journal localStorage nem no
   * Postgres. O destino real é `remoteUrl` via Supabase Storage (MEDIA-01,
   * decidido 15/09: repositório de assets).
   */
  createMediaItem(input: {
    workspaceId: string;
    kind: MediaKind;
    mime: string;
    originalName: string;
    size: number;
  }): Promise<MediaItem>;
  listMediaItems(workspaceId: string): Promise<MediaItem[]>;
  removeMediaItem(id: string): void;
  /** Bloco 2 (MEDIA-01): liga o media_item ao objeto no Storage (caminho do objeto). */
  setMediaRemoteUrl(id: string, objectPath: string): void;
  /**
   * Galeria (junção post↔media, decisão 15/09): reescreve o conjunto de
   * media_ids ordenados de um post. Enfileira delete das linhas antigas +
   * upsert das novas com position 0..n. Duplicados são descartados (o DB tem
   * unique (post_id, media_id)).
   */
  setPostMedia(workspaceId: string, postId: string, mediaIds: string[]): Promise<PostMedia[]>;
  listPostMedia(postId: string): Promise<PostMedia[]>;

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
    opts?: { selfReportedSSI?: number | null; selfNominationSubmitted?: boolean; pausedUntil?: string | null; now?: string; persistSnapshot?: boolean },
  ): Promise<MaturityResult>;
  /** Histórico de snapshots (ordenado do mais recente para o mais antigo). */
  listMaturitySnapshots(workspaceId: string): Promise<MaturitySnapshot[]>;
  /** Estado atual das preferências de maturidade (SSI/nomeação autorreportados) — para pré-fill (SSI-01). */
  getMaturityPrefs(workspaceId: string): Promise<{ selfReportedSSI: number | null; selfNominationSubmitted: boolean }>;
  /** Estado da ligação a uma API autorizada (LinkedIn — informação à parte no Progresso, não bloqueia níveis). */
  getLinkedInConnection(workspaceId: string): Promise<IntegrationConnection | null>;
  /** Regista ou atualiza a ligação ao LinkedIn (ex: pós LinkedIn Auth). */
  upsertLinkedInConnection(workspaceId: string, details?: { scopes?: string[]; tokenRef?: string; status?: IntegrationStatus }): Promise<IntegrationConnection>;
  /** Grava uma ligação pendente com oauth_state e code_verifier antes do redirect PKCE. */
  savePendingOAuthConnection(workspaceId: string, state: string, verifier: string, scopes?: string[]): Promise<IntegrationConnection>;

  // Hidratação a partir da cloud (Fase 3 & Fase 5 — fechar o loop cloud↔front)
  hydrateStories(items: StoryBankItem[]): void;
  hydrateContents(items: ContentItem[]): void;
  hydrateCalendar(items: CalendarEntry[]): void;
  hydrateLeads(items: Lead[]): void;
  hydrateMaturitySnapshots(items: MaturitySnapshot[]): void;
  hydrateContacts(items: Contact[]): void;
  hydrateRedactionRules(items: RedactionRule[]): void;
  hydrateKeywordProfiles(items: KeywordProfile[]): void;
  hydrateBillingRequests(items: BillingRequest[]): void;
  hydrateMediaItems(items: MediaItem[]): void;
  hydratePostMedia(items: PostMedia[]): void;
  hydrateReferenceDocuments(items: ReferenceDocument[]): void;
  /** Fase 2: banco de evidências vindo da cloud (pull no arranque/login). */
  hydrateEvidence(items: WorkspaceEvidence[]): void;
  hydratePostEngagements(items: PostEngagement[]): void;
  hydrateCreditTransactions(items: CreditTransaction[]): void;
  hydrateSubscriptions(items: Subscription[]): void;
  hydrateAuditEvents(items: AuditEvent[]): void;
  hydrateProfileAudits(items: ProfileAudit[]): void;
  /**
   * AUDITORIA 2026-09-20 — DATA-LOSS-01. Até aqui `profiles` nunca fazia parte
   * do pull da cloud, porque nunca fazia parte do push (ver `saveProfile`).
   */
  hydrateProfiles(items: Profile[]): void;

  // Subscrições & Auditoria (WP-02 / Fase 4)
  getSubscription(workspaceId: string): Promise<Subscription | null>;
  listAuditEvents(workspaceId: string): Promise<AuditEvent[]>;
  listAuditEvents(opts?: { workspaceId?: string; action?: string; limit?: number; offset?: number }): Promise<AuditEventItem[]>;
  recordAuditEvent(event: AuditEvent): Promise<AuditEvent>;

  /** Regista um listener que é notificado sempre que uma operação é enfileirada no outbox (auto-sync). */
  subscribeOutbox(listener: () => void): () => void;

  /** Número de operações pendentes no outbox (Fase 5 — auto-sync). */
  readonly outboxCount: number;
  /** MEDIA-04: entradas que esgotaram as tentativas de flush (visíveis na UI). */
  readonly deadOutbox: ReadonlyArray<OutboxDeadLetter>;

  /** Adaptador para o motor de sync (@ghost/sync). */
  asOutboxSource(): OutboxSource;

  /**
   * LEAK-01: liga o store ao dono da sessão. Chamado com dono DIFERENTE,
   * limpa toda a memória do tenant anterior e re-soca o journal ligado a
   * esse dono. O store é um singleton que sobrevive à troca de conta sem
   * reload — a chave do journal tem de pertencer a QUEM ENFILEIRÁ as ops,
   * nunca à sessão existente à hora de escrever.
   */
  bindUser(ownerId: string | null): void;

  /**
   * LEAK-01: logout = apagar o journal do browser e a memória. Dados
   * pessoais em payload (names, stories) não ficam em repouso num browser
   * partilhado; ops nunca sincronizadas perdem-se — escolha deliberada:
   * privacidade entre contas pesa mais do que re-hidratação pós-logout
   * (a cloud continua a ser a única fonte de verdade, ADR-001).
   */
  purgeOnLogout(): void;
}

function getStoredSessionUser(): { id: string; email?: string; name?: string } | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem("ghost.session");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === "string") {
      return {
        id: parsed.id,
        email: typeof parsed.email === "string" ? parsed.email : undefined,
        name: typeof parsed.name === "string" ? parsed.name : undefined,
      };
    }
  } catch {
    // ignorar storage inacessível
  }
  return null;
}

/**
 * OUTBOX-01 — journal de transporte do outbox.
 *
 * O outbox é a fila de escrita cloud-first; sem este journal, qualquer F5 ou
 * queda da janela nos 2s de debounce do auto-sync destruía mutações que a
 * cloud ainda não tinha visto (perda de dados, regressão provada por
 * outboxJournal.test.ts). **Isto não é uma segunda fonte de verdade**
 * (ADR-001 continua de pé): é um buffer transitório de operações ainda não
 * aplicadas no Postgres — entra e sai à medida que o SyncEngine confirma.
 *
/**
 * OUTBOX-01 / LEAK-01: journal transitório em `sessionStorage` com TTL de 30 min.
 * Chaves por utilizador (`ghost.outbox.v2:<user-id>`) para não vazar entre
 * contas no mesmo browser, e limpeza proativa de chaves legadas em `localStorage`.
 */
/** MEDIA-04: tentativas máximas de flush por entrada antes de sair para a lista morta. */
const OUTBOX_MAX_ATTEMPTS = 8;
/** Cap da lista morta mantida em memória para superfície de erro na UI. */
const OUTBOX_DEAD_CAP = 50;

export interface OutboxDeadLetter extends PendingOperation {
  error: string;
}

/**
 * AUDITORIA 2026-09-20 — OUTBOX-02, o lado da reconciliação.
 *
 * Para `publish_attempts` (uma tabela Postgres) escrevemos uma função SQL de
 * leitura primeiro, para revisão humana antes de qualquer escrita. Aqui o
 * equivalente correcto NÃO é uma migração: o outbox nunca foi uma tabela, é
 * o journal transitório no `sessionStorage` de cada browser. Não há nada em
 * Postgres para eu consultar — `tableFor("workspace_member")` lançava antes
 * de qualquer pedido de rede sair, portanto nada disto chegou alguma vez ao
 * servidor.
 *
 * `listUnrecoverableOutboxEntries` é só leitura, e a classificação aqui é
 * determinística, não uma inferência a partir de texto de erro como no caso
 * do LinkedIn: uma entidade que não está em `ENTITY_TABLES` NUNCA pode
 * sincronizar, por definição — não há incerteza para revisão humana decidir,
 * mas mesmo assim a purga é uma função à parte, nunca automática, porque isto
 * é a fila local do próprio utilizador, não um recurso do servidor.
 */
export function listUnrecoverableOutboxEntries(owner: string | null): PendingOperation[] {
  return readOutboxJournal(owner).filter((entry) => !(entry.entity in ENTITY_TABLES));
}

/**
 * Remove do journal local apenas as entradas confirmadas irrecuperáveis
 * (mesmo critério de `listUnrecoverableOutboxEntries`). Entradas válidas,
 * mesmo que a falhar por outro motivo, nunca são tocadas por esta função.
 *
 * Não é chamada automaticamente em lado nenhum deste ficheiro — quem a
 * invoca decide-se explicitamente a fazê-lo, tal como a reconciliação de
 * `publish_attempts` exige `p_apply => true` explícito.
 */
export function purgeUnrecoverableOutboxEntries(owner: string | null): PendingOperation[] {
  const all = readOutboxJournal(owner);
  const removed = all.filter((entry) => !(entry.entity in ENTITY_TABLES));
  if (removed.length === 0) return [];

  const kept = all.filter((entry) => entry.entity in ENTITY_TABLES);
  writeOutboxJournal(owner, kept);
  return removed;
}

function isMissingRpcError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code === "string" && ["PGRST202", "42883"].includes(code)) return true;
  if (typeof message === "string") {
    return /could not find the function|function .* does not exist|schema cache/i.test(message);
  }
  return false;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapBillingRequestRow(row: any): BillingRequest {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    requestType: row.request_type ?? (row.booster_id && row.plan === "free" ? "booster" : "plan"),
    plan: row.plan,
    billingCycle: row.billing_cycle ?? "monthly",
    boosterId: row.booster_id ?? null,
    paymentMethod: row.payment_method,
    paymentRef: row.payment_ref,
    amountKz: Number(row.amount_kz ?? 0),
    status: row.status ?? "pending",
    receiptUrl: row.receipt_url ?? undefined,
    receiptStoragePath: row.receipt_storage_path ?? undefined,
    notes: row.notes ?? undefined,
    rejectionReason: row.rejection_reason ?? null,
    requestedBy: row.requested_by ?? null,
    decidedBy: row.decided_by ?? null,
    decidedAt: row.decided_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  defaultMonthlyTokens: DEFAULT_AI_QUOTA_MONTHLY_TOKENS,
  enabledPaymentMethods: ["transferencia", "multicaixa_express", "unitel_money", "referencia"],
  annualDiscountPct: 20,
  maintenanceMode: false,
  maintenanceMessage: "",
  publishBatchSize: 25,
  publishMaxAttempts: 5,
  updatedBy: null,
  updatedAt: "1970-01-01T00:00:00.000Z",
};

/**
 * MemoryStore — implementação em memória usada pela UI desktop/web.
 * Reusa as regras puras do domínio e do content-engine (gate, auditoria,
 * geração). Por desenho de arquitetura cloud-first (ADR-001), o estado em memória
 * é efêmero por si só: a persistência real é remota (Supabase), orquestrada
 * via outbox (com journal transitório OUTBOX-01) e hydrateFromCloud.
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
  /** AUDITORIA 2026-09-20 — OUTBOX-02: convites ainda sem conta associada. */
  private pendingInvitations = new Map<string, WorkspaceInvitation>();
  private mediaItems = new Map<string, MediaItem>();
  private postMedia = new Map<string, PostMedia>();
  private subscriptions = new Map<string, Subscription>();
  /** Fase 2: banco de evidências por workspace (claim + número + fonte + data). */
  private evidence = new Map<string, WorkspaceEvidence>();
  private auditEvents: AuditEvent[] = [];
  private supportRequests = new Map<string, SupportRequestItem>();
  private platformSettings: PlatformSettings = { ...DEFAULT_PLATFORM_SETTINGS };
  private platformAdmins = new Map<string, PlatformAdminUser>();
  private outbox: PendingOperation[] = [];
  /** MEDIA-04: entradas que falharam OUTBOX_MAX_ATTEMPTS vezes (fora da fila). */
  private outboxDead: OutboxDeadLetter[] = [];
  private outboxSent = new Map<string, string>(); // id -> error | "" (sent)
  private outboxAttempts = new Map<string, number>();
  /**
   * LEAK-01: dono a que o journal desta instância pertence. Definido na
   * construção (sessão persistida no boot) e trocado APENAS via bindUser /
   * purgeOnLogout. Todas as escritas do journal usam esta chave.
   */
  private journalOwner: string | null = null;

  constructor() {
    // OUTBOX-01: recuperar operações nunca-sincronizadas de boot anterior (sessionStorage com TTL).
    // LEAK-01: o dono fica LIGADO aqui — trocar de conta sem recriar o store
    // (singleton) não pode re-key a fila em memória para a nova sessão.
    this.journalOwner = getStoredSessionUser()?.id ?? null;
    this.outbox = readOutboxJournal(this.journalOwner);
  }

  /**
   * LEAK-01: troca de dono. Mesmo dono → no-op (não pode descartar a fila
   * em memória, que pode já ter operações deste boot ainda não escritas).
   * Dono diferente → memória do tenant anterior vai toda embora e o journal
   * do novo dono é socado para dentro.
   */
  bindUser(ownerId: string | null): void {
    if (ownerId === this.journalOwner) return;
    this.journalOwner = ownerId;
    this.clearMemory();
    for (const hook of sessionResetHooks) hook();
    this.outbox = readOutboxJournal(ownerId);
  }

  /** LEAK-01: logout → apagar rasto no browser (sessionStorage + legado localStorage + memória). */
  purgeOnLogout(): void {
    purgeOutboxJournal(this.journalOwner);
    this.journalOwner = null;
    this.clearMemory();
    for (const hook of sessionResetHooks) hook();
    try {
      if (typeof localStorage !== "undefined") {
        const toRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const k = localStorage.key(i);
          if (
            k &&
            (k.startsWith("ghost_ssi_history_") ||
              k.startsWith("ghost_ssi_pillars_") ||
              k.startsWith("ghost.mediaAlt.") ||
              k.startsWith("ghost.billingNif.") ||
              k.startsWith("ghost_concierge_chat_") ||
              k.startsWith("ghost.liExpiryNotified.") ||
              k.startsWith("ghost.checklist.dismissed:") ||
              k.startsWith("ghost:r2-upload:") ||
              k.startsWith("ghost.onboarding.v1:"))
          ) {
            toRemove.push(k);
          }
        }
        for (const k of toRemove) localStorage.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
  }

  async rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> {
    // PLANO-A / item 10: antes era um stub ("RPC not implemented") e o
    // mark_welcomed nunca gravava — o modal de boas-vindas reaparecia a cada
    // login. Delega para o cliente singleton, como o resto da store.
    const c = getSupabaseClient();
    if (!c) return { data: null, error: { message: "cliente Supabase indisponível" } };

    try {
      return await c.rpc(name, args);
    } catch (err) {
      return { data: null, error: err };
    }
  }

  /** Devolve a instância a estado virgem (todas as coleções). */
  private clearMemory(): void {
    this.workspaces.clear();
    this.stories.clear();
    this.storySuggestions.clear();
    this.redactionRules.clear();
    this.keywordProfiles.clear();
    this.profiles.clear();
    this.audits.clear();
    this.contents.clear();
    this.gates.clear();
    this.calendar.clear();
    this.contacts.clear();
    this.leads.clear();
    this.engagements.clear();
    this.referenceDocuments.clear();
    this.aiRuns.clear();
    this.quotas.clear();
    this.maturitySnapshots.clear();
    this.maturityPrefs.clear();
    this.integrations.clear();
    this.billingRequests.clear();
    this.creditTransactions = [];
    this.members.clear();
    this.pendingInvitations.clear();
    this.mediaItems.clear();
    this.postMedia.clear();
    this.subscriptions.clear();
    this.evidence.clear();
    this.auditEvents = [];
    this.supportRequests.clear();
    this.platformSettings = { ...DEFAULT_PLATFORM_SETTINGS };
    this.platformAdmins.clear();
    this.outbox = [];
    this.outboxDead = [];
    this.outboxSent.clear();
    this.outboxAttempts.clear();
  }

  /** Reescreve o journal transitório em sessionStorage com TTL de 30 min. */
  private persistOutboxJournal(): void {
    writeOutboxJournal(this.journalOwner, this.outbox);
  }

  /**
   * Fila de outbox em memória, com journal transitório em sessionStorage
   * (OUTBOX-01 / LEAK-01). A persistência de verdade é o Postgres via SyncEngine.
   */
  get pendingOutbox(): ReadonlyArray<PendingOperation> {
    return this.outbox;
  }

  /** Adapta o MemoryStore à interface OutboxSource usada pelo @ghost/sync. */
  asOutboxSource(): OutboxSource {
    return {
      pending: async (limit = 100) => this.outbox.slice(0, limit),
      markSent: async (id: string) => {
        this.outboxSent.set(id, "");
        // OUTBOX-01: confirmar envio = remover da fila. Manter entradas
        // enviadas fazia `pending()` re-envia-las para sempre e, com >100
        // entradas, as pendentes genuínas passavam a nunca ser lidas
        // (starvation do slice(0,100)).
        this.outbox = this.outbox.filter((o) => o.id !== id);
        this.outboxAttempts.delete(id);
        this.persistOutboxJournal();
      },
      markFailed: async (id: string, error: string) => {
        this.outboxSent.set(id, error);
        const attempts = (this.outboxAttempts.get(id) ?? 0) + 1;
        this.outboxAttempts.set(id, attempts);
        // MEDIA-04: cap de retries. Sem cap, uma entrada rejeitada pelo DB
        // (ex.: original_name > CHECK 300) era re-tentada para sempre e, com
        // >100 entradas, faminta o resto da fila (pending().slice(0,100)).
        // Ao atingir o cap sai da fila para a lista morta, visível na UI.
        if (attempts >= OUTBOX_MAX_ATTEMPTS) {
          const dead = this.outbox.find((o) => o.id === id);
          this.outbox = this.outbox.filter((o) => o.id !== id);
          this.outboxAttempts.delete(id);
          if (dead) {
            this.outboxDead = [...this.outboxDead, { ...dead, error }].slice(-OUTBOX_DEAD_CAP);
          }
          this.persistOutboxJournal();
        }
      },
    };
  }

  /** Número de entradas ainda não sincronizadas. */
  get outboxCount(): number {
    return this.outbox.filter((o) => !this.outboxSent.has(o.id)).length;
  }

  /** MEDIA-04: lista morta — entradas rejeitadas após OUTBOX_MAX_ATTEMPTS. */
  get deadOutbox(): ReadonlyArray<OutboxDeadLetter> {
    return this.outboxDead;
  }

  private outboxListeners = new Set<() => void>();

  /** Regista um listener notificado quando algo é enfileirado no outbox. */
  subscribeOutbox(listener: () => void): () => void {
    this.outboxListeners.add(listener);
    return () => {
      this.outboxListeners.delete(listener);
    };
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
    this.persistOutboxJournal(); // OUTBOX-01: sobreviver a F5/queda de janela
    for (const listener of this.outboxListeners) {
      try {
        listener();
      } catch {
        // Ignora erros no listener do auto-sync
      }
    }
  }

  async createWorkspace(input: { name: string; persona: PersonaType; voice?: Partial<VoiceConfig>; profile?: Partial<ProfileSnapshot>; selfReportedSSI?: number | null; ownerId?: string }): Promise<Workspace> {
    const voice: VoiceConfig = { ...DEFAULT_VOICE_CONFIG, ...input.voice };
    const profile: ProfileSnapshot = { ...DEFAULT_PROFILE_SNAPSHOT, ...input.profile };
    const ws: Workspace = {
      id: crypto.randomUUID(),
      name: input.name,
      persona: input.persona,
      voice,
      profile,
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
    // passa a ser incluída (as colunas existem desde 20260908000000).
    //
    // FASE 2: `voice` e `profile` passam a ser ENVIADOS. Antes, `voice` era
    // deliberadamente omitido deste payload ("voice continua local (sem
    // coluna)") e vivia só no localStorage — perdia-se fora desse browser e o
    // ai-gateway, que corre no servidor, não tinha de onde a ler. As colunas
    // existem desde 20260919100000. toDbRow faz camelCase→snake_case.
    this.enqueue("upsert", "workspace", ws.id, {
      id: ws.id,
      name: ws.name,
      persona: ws.persona,
      voice: ws.voice,
      profile: ws.profile,
      ownerId: input.ownerId,
      aiQuotaMonthlyTokens: ws.aiQuotaMonthlyTokens,
      aiQuotaUsedTokens: ws.aiQuotaUsedTokens,
      createdAt: ws.createdAt,
      updatedAt: ws.updatedAt,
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
    const initialKw: KeywordProfile = {
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      priorityKeywords: [...preset.priorityKeywords],
      differentiationKeywords: [...preset.differentiationKeywords],
      preset: input.persona,
      isActive: true,
      createdAt: ws.createdAt,
      updatedAt: ws.updatedAt,
    };
    this.keywordProfiles.set(ws.id, initialKw);
    this.enqueue("upsert", "keyword_profile", initialKw.id, initialKw as unknown as Record<string, unknown>);
    return ws;
  }

  async getWorkspace(id: string): Promise<Workspace | null> {
    const ws = this.workspaces.get(id);
    if (!ws) {
      const stored = getStoredWorkspace();
      if (stored && stored.id === id) {
        this.hydrateWorkspace(stored);
        return this.workspaces.get(id) ?? null;
      }
    }
    return ws ?? null;
  }

  async listAllWorkspaces(): Promise<Workspace[]> {
    const c = getSupabaseClient();
    if (!c) return [];
    // RLS: workspaces_select_platform_admin (20260920420000_platform_admins.sql)
    // — só um super-admin recebe linhas; um cliente continua a ver só o seu
    // próprio workspace (pela policy owner). Não há cache local aqui: a cache
    // só conhece o workspace corrente, e o ponto deste método é exatamente o
    // contrário.
    const { data, error } = await c
      .from("workspaces")
      .select(
        "id, name, persona, voice, profile, created_at, updated_at, ai_quota_monthly_tokens, ai_quota_used_tokens",
      )
      .order("name");
    if (error || !data) return [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return data.map((row: any) => mapWorkspaceRowToDomain(row));
  }

  listLocalWorkspaces(): Workspace[] {
    return [...this.workspaces.values()];
  }

  hydrateWorkspace(ws: Workspace): void {
    if (!this.workspaces.has(ws.id)) {
      // FASE 2: normalizar voz e perfil na entrada. Um workspace que vem do
      // localStorage (gravado por uma versão anterior a esta fase) pode não ter
      // `profile` nenhum, e um que venha da cloud pode ter JSONB escrito por
      // fora. Sem esta normalização, o prompt do ai-gateway seria montado a
      // partir de um objeto a meio — e a UI leria `ws.profile.niche` sobre
      // `undefined`.
      const voiceParsed = VoiceConfigSchema.safeParse(ws.voice);
      const profileParsed = ProfileSnapshotSchema.safeParse(ws.profile);
      const normalized: Workspace = {
        ...ws,
        voice: voiceParsed.success ? voiceParsed.data : { ...DEFAULT_VOICE_CONFIG },
        profile: profileParsed.success ? profileParsed.data : { ...DEFAULT_PROFILE_SNAPSHOT },
      };
      this.workspaces.set(ws.id, normalized);
      // Re-criar keyword profile da persona se não existir
      if (!this.keywordProfiles.has(ws.id)) {
        const preset = getPersonaPreset(ws.persona);
        this.keywordProfiles.set(ws.id, {
          id: crypto.randomUUID(),
          workspaceId: ws.id,
          priorityKeywords: [...preset.priorityKeywords],
          differentiationKeywords: [...preset.differentiationKeywords],
          preset: ws.persona,
          isActive: true,
          createdAt: ws.createdAt,
          updatedAt: ws.updatedAt,
        });
      }
    }
  }

  async updateWorkspace(
    id: string,
    patch: { name?: string; persona?: PersonaType; voice?: Partial<VoiceConfig>; profile?: Partial<ProfileSnapshot> },
  ): Promise<Workspace> {
    let ws = this.workspaces.get(id);
    if (!ws) {
      const stored = getStoredWorkspace();
      if (stored && stored.id === id) {
        this.hydrateWorkspace(stored);
        ws = this.workspaces.get(id);
      }
    }
    if (!ws) throw new Error("workspace não encontrado");
    const updated: Workspace = {
      ...ws,
      name: patch.name ?? ws.name,
      persona: patch.persona ?? ws.persona,
      voice: patch.voice ? { ...ws.voice, ...patch.voice } : ws.voice,
      profile: patch.profile
        ? { ...(ws.profile ?? DEFAULT_PROFILE_SNAPSHOT), ...patch.profile }
        : ws.profile,
      updatedAt: new Date().toISOString(),
    };
    this.workspaces.set(id, updated);
    const stored = getStoredWorkspace();
    if (stored && stored.id === id) {
      saveStoredWorkspace(updated);
    }
    // SYNC-02 + RBAC: `update` de `workspace` é enviado pelo SyncEngine como
    // SQL `UPDATE` direto (sem passar pela policy `workspace_owner_insert` nem
    // enviar `owner_id`), permitindo que tanto `owner` como `admin` guardem
    // alterações de voz/perfil sem disparar `trg_protect_workspace_sensitive_columns`.
    this.enqueue("update", "workspace", id, {
      id,
      name: updated.name,
      persona: updated.persona,
      voice: updated.voice,
      profile: updated.profile,
      updatedAt: updated.updatedAt,
    });
    return updated;
  }

  // ---- Banco de evidências (Fase 2) ----

  async createEvidence(input: {
    workspaceId: string;
    claim: string;
    number?: string | null;
    source: string;
    date: string;
  }): Promise<WorkspaceEvidence> {
    const now = new Date().toISOString();
    const evidence: WorkspaceEvidence = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      claim: input.claim,
      number: input.number ?? null,
      source: input.source,
      date: input.date,
      createdAt: now,
      updatedAt: now,
    };
    this.evidence.set(evidence.id, evidence);
    // O payload vai em snake_case EXPLÍCITO: o campo do domínio chama-se `date`
    // (é uma data) e a coluna chama-se `occurred_on` (porque `date` é um tipo
    // reservado em SQL e uma coluna com esse nome é uma armadilha em qualquer
    // query futura). O `camelToSnake` genérico não sabe disto, portanto a
    // tradução é feita aqui e não por adivinhação.
    this.enqueue("upsert", "workspace_evidence", evidence.id, {
      id: evidence.id,
      workspace_id: evidence.workspaceId,
      claim: evidence.claim,
      number: evidence.number,
      source: evidence.source,
      occurred_on: evidence.date,
      created_at: evidence.createdAt,
      updated_at: evidence.updatedAt,
    });
    return evidence;
  }

  async listEvidence(workspaceId: string): Promise<WorkspaceEvidence[]> {
    return [...this.evidence.values()]
      .filter((e) => e.workspaceId === workspaceId)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  async updateEvidence(
    id: string,
    patch: { claim?: string; number?: string | null; source?: string; date?: string },
  ): Promise<WorkspaceEvidence> {
    const existing = this.evidence.get(id);
    if (!existing) throw new Error("evidência não encontrada");
    const updated: WorkspaceEvidence = {
      ...existing,
      claim: patch.claim ?? existing.claim,
      number: patch.number === undefined ? existing.number : patch.number,
      source: patch.source ?? existing.source,
      date: patch.date ?? existing.date,
      updatedAt: new Date().toISOString(),
    };
    this.evidence.set(id, updated);
    this.enqueue("update", "workspace_evidence", id, {
      id: updated.id,
      workspace_id: updated.workspaceId,
      claim: updated.claim,
      number: updated.number,
      source: updated.source,
      occurred_on: updated.date,
      updated_at: updated.updatedAt,
    });
    return updated;
  }

  async removeEvidence(id: string): Promise<void> {
    this.evidence.delete(id);
    this.enqueue("delete", "workspace_evidence", id, { id });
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
    this.enqueue("insert", "story_bank_item", story.id, story as unknown as Record<string, unknown>);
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
    this.enqueue("update", "story_bank_item", id, updated as unknown as Record<string, unknown>);
    return updated;
  }

  async removeStory(id: string): Promise<void> {
    this.stories.delete(id);
    this.enqueue("delete", "story_bank_item", id, { id });
  }

  async registerStoryUse(storyId: string): Promise<void> {
    const story = this.stories.get(storyId);
    if (!story) throw new Error("história não encontrada");
    story.reuseCount += 1;
    story.lastUsedAt = new Date().toISOString();
    story.updatedAt = story.lastUsedAt;
    this.enqueue("update", "story_bank_item", storyId, story as unknown as Record<string, unknown>);
  }

  async suggestLeastUsedStory(
    workspaceId: string,
    idempotencyKey: string,
    options?: { returnExisting?: boolean },
  ): Promise<StoryBankItem | null> {
    const key = `${workspaceId}:${idempotencyKey}`;
    const existingId = this.storySuggestions.get(key);
    if (existingId) {
      if (options?.returnExisting) {
        const existing = this.stories.get(existingId);
        if (existing && existing.workspaceId === workspaceId) return existing;
      }
      return null;
    }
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
    this.enqueue("insert", "redaction_rule", rule.id, rule as unknown as Record<string, unknown>);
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
    this.enqueue("update", "redaction_rule", id, updated as unknown as Record<string, unknown>);
    return updated;
  }

  async removeRedactionRule(id: string): Promise<void> {
    this.redactionRules.delete(id);
    this.enqueue("delete", "redaction_rule", id, {});
  }

  async getKeywordProfile(workspaceId: string): Promise<KeywordProfile | null> {
    return this.keywordProfiles.get(workspaceId) ?? null;
  }

  async updateKeywordProfile(
    workspaceId: string,
    patch: { priorityKeywords?: string[]; differentiationKeywords?: string[]; isActive?: boolean },
  ): Promise<KeywordProfile> {
    const existing = this.keywordProfiles.get(workspaceId);
    const now = new Date().toISOString();
    const updated: KeywordProfile = existing
      ? {
          ...existing,
          priorityKeywords: patch.priorityKeywords ?? existing.priorityKeywords,
          differentiationKeywords: patch.differentiationKeywords ?? existing.differentiationKeywords,
          isActive: patch.isActive ?? existing.isActive,
          updatedAt: now,
        }
      : {
          id: crypto.randomUUID(),
          workspaceId,
          priorityKeywords: patch.priorityKeywords ?? [],
          differentiationKeywords: patch.differentiationKeywords ?? [],
          preset: null,
          isActive: patch.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        };
    this.keywordProfiles.set(workspaceId, updated);
    this.enqueue("upsert", "keyword_profile", updated.id, updated as unknown as Record<string, unknown>);
    return updated;
  }

  async saveProfile(profile: Profile): Promise<void> {
    this.profiles.set(profile.workspaceId, profile);
    // AUDITORIA 2026-09-20 — DATA-LOSS-01. Esta função só fazia o `.set()`
    // acima. O perfil inteiro — Headline, About, e a proveniência do import
    // do Profile.csv que a auditoria de 2026-09-19 acabou de proteger com
    // redação de dados confidenciais — morria no primeiro F5, porque nunca
    // havia sido enfileirado para a cloud. Não existia tabela `profiles`, não
    // existia entrada em `ENTITY_TABLES`, e o `ArchitectPage` mostrava
    // "Dados importados em [data]" a partir de um objeto que não sobrevivia a
    // um reload.
    //
    // O payload é projetado nas colunas reais de `profiles`
    // (20260920200000_profiles.sql). `SyncEngine` sabe que a entidade
    // "profile" usa onConflict "workspace_id", não "id" — o `id` do domínio é
    // regenerado a cada chamada (o onboarding cria um `crypto.randomUUID()`
    // novo de cada vez), e um onConflict em "id" criaria uma linha nova por
    // gravação em vez de actualizar a existente.
    this.enqueue("upsert", "profile", profile.id, {
      id: profile.id,
      workspaceId: profile.workspaceId,
      linkedinProfileUrl: profile.linkedinProfileUrl,
      fullName: profile.fullName,
      headline: profile.headline,
      summary: profile.summary,
      industry: profile.industry,
      location: profile.location,
      experience: profile.experience,
      skills: profile.skills,
      languages: profile.languages,
      photoUrl: profile.photoUrl,
      profileDataSource: profile.profileDataSource,
      profileImportedAt: profile.profileImportedAt,
      rawImportedAt: profile.rawImportedAt,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    });
  }

  async getProfile(workspaceId: string): Promise<Profile | null> {
    return this.profiles.get(workspaceId) ?? null;
  }

  hydrateProfiles(items: Profile[]): void {
    for (const item of items) this.profiles.set(item.workspaceId, item);
  }

  async auditProfile(profile: Profile): Promise<ProfileAudit> {
    const audit = auditProfile(profile);
    this.audits.set(audit.id, audit);
    this.enqueue(
      "insert",
      "profile_audit",
      audit.id,
      audit as unknown as Record<string, unknown>,
    );
    return audit;
  }

  async getLatestAudit(workspaceId: string): Promise<ProfileAudit | null> {
    const audits = [...this.audits.values()]
      .filter((a) => a.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return audits[0] ?? null;
  }

  async listAudits(workspaceId: string): Promise<ProfileAudit[]> {
    return [...this.audits.values()]
      .filter((a) => a.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async saveDraft(draft: GeneratedDraft): Promise<{ item: ContentItem; gate: ContentGateResult }> {
    // RF-03: guarda o gate primeiro e associa o item.
    this.gates.set(draft.gateResult.id, draft.gateResult);
    // Fase 0.2 — o gate TEM de chegar à cloud. Sem isto, o trigger
    // `content_gate_guard` (supabase/migrations/20260106000000_content_and_gate.sql:72-100)
    // rejeita qualquer transição de `content_items.status` para
    // ready/approved/scheduled/published, porque exige um
    // `content_gate_results` com status='approved' para o item. O gate vivia
    // apenas no Map em memória (`this.gates`), logo o trigger nunca encontrava
    // a linha que legitimava a publicação — o servidor não tinha como validar
    // o gate, e a própria sincronização do estado falhava.
    // Os nomes das chaves do domínio batem com as colunas da tabela via
    // toDbRow (contentItemId→content_item_id, failedReasons→failed_reasons,
    // gateVersion→gate_version), ver packages/sync/src/map.ts:52-59.
    this.enqueue(
      "insert",
      "content_gate_result",
      draft.gateResult.id,
      draft.gateResult as unknown as Record<string, unknown>,
    );
    const item: ContentItem = {
      ...draft.item,
      lastGateResultId: draft.gateResult.status === "approved" ? draft.gateResult.id : null,
    };
    this.contents.set(item.id, item);
    this.enqueue("upsert", "content_item", item.id, item as unknown as Record<string, unknown>);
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
    // O flip de status (ex.: aprovação RF-05 no Concierge) tem de chegar ao
    // outbox — sem este enqueue a mudança vivia só em memória e a hidratação
    // cloud devolvia o estado antigo (code-review auditoria 09/15, spec c3).
    this.enqueue("upsert", "content_item", id, updated as unknown as Record<string, unknown>);
    return updated;
  }

  async upsertCalendarEntry(entry: CalendarEntryCreateInput): Promise<CalendarEntry> {
    const now = new Date().toISOString();
    const full: CalendarEntry = {
      publishClaimId: null,
      publishClaimedAt: null,
      publishAttemptCount: 0,
      ...entry,
      createdAt: now,
      updatedAt: now,
    };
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

  async listAllCalendarEntries(workspaceId: string): Promise<CalendarEntry[]> {
    return [...this.calendar.values()]
      .filter((c) => c.workspaceId === workspaceId)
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

  /**
   * Fase 1 — devolve uma entrada em estado incerto ao conjunto das retentáveis.
   *
   * O utilizador foi verificar o LinkedIn, viu que o post NÃO saiu, e diz-o. A
   * partir daqui a entrada é indistinguível de uma que nunca foi tentada: sem
   * erro, sem vencimento de publicação, pronta para o ciclo. O que impede que
   * esta reabertura publique um post duplicado é a chave de idempotência da
   * tentativa anterior, registada em `publish_attempts` — não este estado.
   */
  async reopenCalendarEntry(id: string): Promise<CalendarEntry | null> {
    const existing = this.calendar.get(id);
    if (!existing) return null;
    const updated: CalendarEntry = {
      ...existing,
      status: "scheduled",
      publishedAt: null,
      publishError: null,
      publishClaimId: null,
      publishClaimedAt: null,
      publishAttemptCount: 0,
      updatedAt: new Date().toISOString(),
    };
    this.calendar.set(id, updated);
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
      | "company"
      | "role"
      | "linkedinUrl"
      | "email"
      | "notes"
    > & {
      priority?: Contact["priority"];
      tier?: Contact["tier"];
      connectionPhase?: Contact["connectionPhase"];
      lastDMAt?: Contact["lastDMAt"];
      commentActivityStartedAt?: Contact["commentActivityStartedAt"];
      company?: string | null;
      role?: string | null;
      linkedinUrl?: string | null;
      email?: string | null;
      notes?: string | null;
    },
  ): Promise<Contact> {
    const now = new Date().toISOString();
    const existing = this.contacts.get(contact.id);
    const cleanOptional = (
      next: string | null | undefined,
      prev: string | undefined,
    ): string | undefined => {
      if (next === null) return undefined;
      if (next === undefined) return prev;
      const trimmed = next.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    };
    const company = cleanOptional(contact.company, existing?.company);
    const role = cleanOptional(contact.role, existing?.role);
    const linkedinUrl = cleanOptional(contact.linkedinUrl, existing?.linkedinUrl);
    const email = cleanOptional(contact.email, existing?.email);
    const notes = cleanOptional(contact.notes, existing?.notes);
    const full: Contact = {
      priority: "medium",
      tier: 2,
      connectionPhase: "observing",
      lastDMAt: null,
      commentActivityStartedAt: null,
      ...existing,
      ...contact,
      company,
      role,
      linkedinUrl,
      email,
      notes,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.contacts.set(full.id, full);
    const syncPayload: Record<string, unknown> = {
      ...full,
      company: full.company ?? null,
      role: full.role ?? null,
      linkedinUrl: full.linkedinUrl ?? null,
      email: full.email ?? null,
      notes: full.notes ?? null,
    };
    delete syncPayload.interactionHistory;
    this.enqueue("upsert", "contact", full.id, syncPayload);
    return full;
  }

  async listContacts(workspaceId: string): Promise<Contact[]> {
    return [...this.contacts.values()]
      .filter((c) => c.workspaceId === workspaceId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async removeContact(id: string, workspaceId?: string): Promise<void> {
    const existing = this.contacts.get(id);
    if (workspaceId && existing && existing.workspaceId !== workspaceId) {
      throw new Error("Contacto não pertence ao workspace ativo.");
    }
    this.contacts.delete(id);
    for (const [leadId, lead] of this.leads.entries()) {
      if (lead.contactId === id) {
        this.leads.set(leadId, { ...lead, contactId: null });
      }
    }
    this.enqueue("delete", "contact", id, {});
  }

  // ── Leads (Lead Magnet — funil de captação) ────────────────────────────
  async createLead(input: {
    workspaceId: string;
    contactId?: string | null;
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
      contactId: input.contactId ?? null,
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

  async updateLead(
    id: string,
    patch: {
      contactId?: string | null;
      name?: string;
      email?: string | null;
      linkedinUrl?: string | null;
      company?: string | null;
      position?: string | null;
      source?: Lead["source"];
      status?: Lead["status"];
      tier?: Lead["tier"];
      notes?: string | null;
      lastContactAt?: string | null;
      interactionHistory?: Lead["interactionHistory"];
    },
    workspaceId?: string,
  ): Promise<Lead | null> {
    const existing = this.leads.get(id);
    if (!existing) return null;
    if (workspaceId && existing.workspaceId !== workspaceId) {
      throw new Error("Lead não pertence ao workspace ativo.");
    }
    const now = new Date().toISOString();
    const cleanOpt = (
      next: string | null | undefined,
      prev: string | undefined,
    ): string | undefined => {
      if (next === null) return undefined;
      if (next === undefined) return prev;
      const trimmed = next.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    };
    // CRM-03: `lastContactAt` era um campo fantasma — lido no hydrate mas
    // nunca escrito por nenhuma rota. Ao avançar para "contacted" sem um
    // timestamp explícito, regista a abordagem agora ("Marcar Enviada" e
    // qualquer avanço manual cobrem-se por aqui).
    const lastContactAt =
      patch.lastContactAt !== undefined
        ? patch.lastContactAt
        : patch.status === "contacted" && existing.status !== "contacted"
          ? now
          : existing.lastContactAt;
    const updated: Lead = {
      ...existing,
      contactId: patch.contactId !== undefined ? patch.contactId : existing.contactId,
      name: patch.name !== undefined && patch.name.trim() ? patch.name.trim() : existing.name,
      email: cleanOpt(patch.email, existing.email),
      linkedinUrl: cleanOpt(patch.linkedinUrl, existing.linkedinUrl),
      company: cleanOpt(patch.company, existing.company),
      position: cleanOpt(patch.position, existing.position),
      source: patch.source ?? existing.source,
      status: patch.status ?? existing.status,
      tier: patch.tier ?? existing.tier,
      notes: cleanOpt(patch.notes, existing.notes),
      lastContactAt,
      interactionHistory: patch.interactionHistory !== undefined ? patch.interactionHistory : existing.interactionHistory,
      updatedAt: now,
    };
    this.leads.set(id, updated);
    const syncPayload: Record<string, unknown> = {
      ...updated,
      email: updated.email ?? null,
      linkedinUrl: updated.linkedinUrl ?? null,
      company: updated.company ?? null,
      position: updated.position ?? null,
      notes: updated.notes ?? null,
      contactId: updated.contactId ?? null,
    };
    delete syncPayload.interactionHistory;
    // SYNC-02: propaga alterações de estado/tier/notas/identidade do lead.
    this.enqueue("update", "lead", id, syncPayload);
    return updated;
  }

  async removeLead(id: string, workspaceId?: string): Promise<void> {
    const existing = this.leads.get(id);
    if (workspaceId && existing && existing.workspaceId !== workspaceId) {
      throw new Error("Lead não pertence ao workspace ativo.");
    }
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
    requestType?: BillingRequestType;
    plan?: PlanTier;
    billingCycle?: BillingCycle;
    boosterId?: BoosterId | null;
    paymentMethod: PaymentMethod;
    paymentRef: string;
    amountKz: number;
    receiptUrl?: string;
    receiptStoragePath?: string;
    notes?: string;
  }): Promise<BillingRequest> {
    const inferredBoosterId: BoosterId | null =
      input.boosterId ??
      (input.notes && /pack\s*master|\+200[.,]?000/i.test(input.notes)
        ? "master"
        : input.notes && /pack\s*pro|\+75[.,]?000/i.test(input.notes)
          ? "pro"
          : input.notes && /pack\s*mini|\+25[.,]?000/i.test(input.notes)
            ? "mini"
            : null);
    const hasLegacyBoosterNotes = Boolean(
      inferredBoosterId || (input.notes && /booster/i.test(input.notes)),
    );
    const requestType: BillingRequestType =
      input.requestType ??
      (hasLegacyBoosterNotes
        ? !input.plan || input.plan === "free"
          ? "booster"
          : "plan_and_booster"
        : "plan");
    const plan: PlanTier =
      input.plan ?? (requestType === "booster" ? await this.getActivePlan(input.workspaceId) : "free");
    const billingCycle: BillingCycle = input.billingCycle ?? "monthly";
    const boosterId: BoosterId | null = requestType === "plan" ? null : inferredBoosterId;

    const c = getSupabaseClient();
    if (c) {
      const { data, error } = await c.rpc("submit_billing_request", {
        p_workspace_id: input.workspaceId,
        p_request_type: requestType,
        p_plan: plan,
        p_billing_cycle: billingCycle,
        p_booster_id: boosterId,
        p_payment_method: input.paymentMethod,
        p_payment_ref: input.paymentRef,
        p_receipt_url: input.receiptUrl?.trim() || null,
        p_receipt_storage_path: input.receiptStoragePath?.trim() || null,
        p_notes: input.notes?.trim() || null,
      });
      if (error) {
        throw new Error(error.message || "Não foi possível submeter o pedido de pagamento.");
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        throw new Error("Resposta inválida ao registar pedido de pagamento.");
      }
      const mapped = mapBillingRequestRow(row);
      this.billingRequests.set(mapped.id, mapped);
      return mapped;
    }

    const now = new Date().toISOString();
    const req: BillingRequest = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      requestType,
      plan,
      billingCycle,
      boosterId,
      paymentMethod: input.paymentMethod,
      paymentRef: input.paymentRef,
      amountKz: input.amountKz,
      status: "pending",
      receiptUrl: input.receiptUrl?.trim() || undefined,
      receiptStoragePath: input.receiptStoragePath?.trim() || undefined,
      notes: input.notes,
      rejectionReason: null,
      requestedBy: getStoredSessionUser()?.id ?? null,
      decidedBy: null,
      decidedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.billingRequests.set(req.id, req);
    this.enqueue("upsert", "billing_request", req.id, req as unknown as Record<string, unknown>);
    return req;
  }

  async cancelBillingRequest(id: string): Promise<BillingRequest | null> {
    const c = getSupabaseClient();
    if (c) {
      const { data, error } = await c.rpc("cancel_billing_request", {
        p_request_id: id,
      });
      if (error) {
        throw new Error(error.message || "Não foi possível cancelar o pedido.");
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) return null;
      const mapped = mapBillingRequestRow(row);
      this.billingRequests.set(mapped.id, mapped);
      return mapped;
    }

    const existing = this.billingRequests.get(id);
    if (!existing) return null;
    if (existing.status !== "pending") {
      throw new Error("Apenas pedidos pendentes podem ser cancelados.");
    }
    const now = new Date().toISOString();
    const updated: BillingRequest = {
      ...existing,
      status: "canceled",
      updatedAt: now,
    };
    this.billingRequests.set(id, updated);
    this.auditEvents.push({
      id: crypto.randomUUID(),
      workspaceId: updated.workspaceId,
      actorId: getStoredSessionUser()?.id ?? null,
      action: "billing_request.canceled",
      resourceType: "billing_request",
      resourceId: updated.id,
      metadata: {
        requestType: updated.requestType,
        plan: updated.plan,
        boosterId: updated.boosterId ?? null,
        paymentRef: updated.paymentRef,
      },
      createdAt: now,
    });
    return updated;
  }

  async uploadBillingReceipt(workspaceId: string, requestId: string, file: File): Promise<string> {
    const allowedMimes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
    if (!allowedMimes.includes(file.type)) {
      throw new Error("Formato inválido. Carrega PDF, PNG, JPG ou WebP.");
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error("O ficheiro excede o limite máximo de 10 MB.");
    }
    const ext =
      file.type === "application/pdf"
        ? "pdf"
        : file.type === "image/png"
          ? "png"
          : file.type === "image/webp"
            ? "webp"
            : "jpg";
    const path = `${workspaceId}/${requestId}.${ext}`;

    const c = getSupabaseClient();
    if (c && c.storage) {
      const { error } = await c.storage.from("receipts").upload(path, file, {
        upsert: true,
        contentType: file.type,
      });
      if (error) {
        throw new Error(error.message || "Falha ao carregar comprovativo para o servidor.");
      }
    }
    return path;
  }

  async getPublicBillingConfig(): Promise<PublicBillingConfig> {
    const fallback: PublicBillingConfig = {
      annualDiscountPct: DEFAULT_PLATFORM_SETTINGS.annualDiscountPct,
      enabledPaymentMethods: [...DEFAULT_PLATFORM_SETTINGS.enabledPaymentMethods],
      defaultMonthlyTokens: DEFAULT_PLATFORM_SETTINGS.defaultMonthlyTokens,
    };
    const c = getSupabaseClient();
    if (!c) {
      return {
        annualDiscountPct: this.platformSettings.annualDiscountPct,
        enabledPaymentMethods: [...this.platformSettings.enabledPaymentMethods],
        defaultMonthlyTokens: this.platformSettings.defaultMonthlyTokens,
      };
    }
    try {
      const { data, error } = await c.rpc("get_public_billing_config");
      if (error || !data || typeof data !== "object") return fallback;
      const row = data as {
        annual_discount_pct?: number;
        enabled_payment_methods?: unknown;
        default_monthly_tokens?: number;
      };
      const methods = Array.isArray(row.enabled_payment_methods)
        ? (row.enabled_payment_methods.filter((m): m is PaymentMethod =>
            ["transferencia", "multicaixa_express", "unitel_money", "referencia"].includes(String(m)),
          ) as PaymentMethod[])
        : fallback.enabledPaymentMethods;
      return {
        annualDiscountPct: Number(row.annual_discount_pct ?? fallback.annualDiscountPct),
        enabledPaymentMethods: methods.length > 0 ? methods : fallback.enabledPaymentMethods,
        defaultMonthlyTokens: Number(row.default_monthly_tokens ?? fallback.defaultMonthlyTokens),
      };
    } catch {
      return fallback;
    }
  }

  async getWorkspaceBillingSummary(workspaceId: string): Promise<WorkspaceBillingSummary> {
    const c = getSupabaseClient();
    if (c) {
      try {
        const { data, error } = await c.rpc("get_workspace_billing_summary", {
          p_workspace_id: workspaceId,
        });
        if (!error && data && typeof data === "object") {
          const row = data as {
            workspace_id?: string;
            active_plan?: PlanTier;
            plan_credits?: number;
            credit_balance?: number;
            monthly_tokens?: number;
            used_tokens?: number;
            current_period_end?: string | null;
            can_manage_billing?: boolean;
          };
          return {
            workspaceId: row.workspace_id ?? workspaceId,
            activePlan: row.active_plan ?? "free",
            planCredits: Number(row.plan_credits ?? PLANS.free.limits.aiCredits),
            creditBalance: Number(row.credit_balance ?? 0),
            monthlyTokens: Number(row.monthly_tokens ?? DEFAULT_AI_QUOTA_MONTHLY_TOKENS),
            usedTokens: Number(row.used_tokens ?? 0),
            currentPeriodEnd: row.current_period_end ?? null,
            canManageBilling: Boolean(row.can_manage_billing),
          };
        }
      } catch {
        // Fallback local abaixo
      }
    }

    const ws = this.workspaces.get(workspaceId);
    const activePlan = await this.getActivePlan(workspaceId);
    const rawCredits = PLANS[activePlan]?.limits.aiCredits ?? PLANS.free.limits.aiCredits;
    const planCredits = rawCredits < 0 ? 999_999 : rawCredits;
    const creditBalance = await this.getCreditBalance(workspaceId);
    const sub = this.subscriptions.get(workspaceId);
    const uid = getStoredSessionUser()?.id;
    const ownerMembers = [...this.members.values()].filter(
      (m) => m.workspaceId === workspaceId && m.role === "owner",
    );
    const isLocalOwner =
      !uid || ownerMembers.length === 0 || ownerMembers.some((m) => m.userId === uid);
    return {
      workspaceId,
      activePlan,
      planCredits,
      creditBalance,
      monthlyTokens: ws?.aiQuotaMonthlyTokens ?? DEFAULT_AI_QUOTA_MONTHLY_TOKENS,
      usedTokens: ws?.aiQuotaUsedTokens ?? 0,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      canManageBilling: Boolean(ws && isLocalOwner),
    };
  }

  async listBillingRequests(workspaceId?: string, status?: PaymentStatus): Promise<BillingRequest[]> {
    const localList = () =>
      [...this.billingRequests.values()]
        .filter((r) => (!workspaceId || r.workspaceId === workspaceId) && (!status || r.status === status))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const c = getSupabaseClient();
    if (!c || typeof c.from !== "function") return localList();

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let query: any = c.from("billing_requests").select("*");
      if (workspaceId && typeof query?.eq === "function") {
        query = query.eq("workspace_id", workspaceId);
      }
      if (status && typeof query?.eq === "function") {
        query = query.eq("status", status);
      }
      const res =
        typeof query?.order === "function"
          ? await query.order("created_at", { ascending: true })
          : await query;
      if (res && !res.error && Array.isArray(res.data)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const items: BillingRequest[] = res.data.map((row: any) => mapBillingRequestRow(row));
        for (const item of items) this.billingRequests.set(item.id, item);
      }
    } catch {
      // Mantém cache em memória caso a leitura cloud falhe em modo offline/teste
    }
    return localList();
  }

  async listAllBillingRequests(): Promise<BillingRequest[]> {
    const c = getSupabaseClient();
    const localFallback = (): BillingRequest[] =>
      [...this.billingRequests.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!c) return localFallback();

    // Sem .eq("workspace_id", ...) de propósito — a RLS de billing_requests
    // resolve quem pode ver o quê; erros reais na cloud são propagados para a UI
    // apresentar loadError em vez de falsos "0 pedidos".
    const { data, error } = await c
      .from("billing_requests")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message || "Falha ao carregar pedidos de faturação.");
    if (!data) return [];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: BillingRequest[] = data.map((row: any) => mapBillingRequestRow(row));
    for (const item of items) this.billingRequests.set(item.id, item);
    return items;
  }

  async updateBillingRequestStatus(
    id: string,
    status: PaymentStatus,
    decidedBy: string | null,
    rejectionReason?: string | null,
  ): Promise<BillingRequest | null> {
    const c = getSupabaseClient();
    if (c) {
      const { data, error } = await c.rpc("decide_billing_request", {
        p_request_id: id,
        p_status: status,
        p_rejection_reason: rejectionReason ?? null,
      });
      if (error) {
        const msg = String(error.message ?? "");
        if (/rejection_reason is required/i.test(msg)) {
          throw new Error("Indica o motivo da rejeição antes de confirmar.");
        }
        if (/billing_request is already approved/i.test(msg)) {
          throw new Error("Este pedido já foi aprovado anteriormente.");
        }
        if (/billing_request is already rejected/i.test(msg)) {
          throw new Error("Este pedido já foi rejeitado anteriormente.");
        }
        if (/billing_request not found/i.test(msg)) {
          throw new Error("Pedido de faturação não encontrado.");
        }
        if (/forbidden: platform admin/i.test(msg)) {
          throw new Error(
            /mfa|aal2/i.test(msg)
              ? "Autenticação 2FA (MFA) exigida para platform admin decidir pedidos de faturação."
              : "Acesso restrito a platform admin para decidir pedidos de faturação.",
          );
        }
        throw new Error(msg || "Falha ao registar decisão do pedido.");
      }

      const row = Array.isArray(data) ? data[0] : data;
      if (row) {
        const mapped = mapBillingRequestRow(row);
        this.billingRequests.set(mapped.id, mapped);
        return mapped;
      }
      return null;
    }

    const existing = this.billingRequests.get(id);
    if (!existing) return null;
    if (existing.status !== "pending") {
      throw new Error("Apenas pedidos pendentes podem ser decididos.");
    }
    const trimmedReason = rejectionReason?.trim() ?? "";
    if (status === "rejected" && !trimmedReason) {
      throw new Error("Indica o motivo da rejeição do pedido.");
    }

    const now = new Date().toISOString();
    const updated: BillingRequest = {
      ...existing,
      status,
      decidedBy,
      decidedAt: status === "pending" ? null : now,
      rejectionReason: status === "rejected" ? trimmedReason : null,
      updatedAt: now,
    };
    this.billingRequests.set(id, updated);
    this.enqueue("upsert", "billing_request", updated.id, updated as unknown as Record<string, unknown>);

    if (status === "approved" || status === "rejected") {
      if (status === "approved") {
        const boosterCfg =
          updated.requestType === "plan"
            ? null
            : getBoosterConfig(updated.boosterId) ??
              (/pack\s*master|\+200[.,]?000/i.test(updated.notes ?? "")
                ? getBoosterConfig("master")
                : /pack\s*pro|\+75[.,]?000/i.test(updated.notes ?? "")
                  ? getBoosterConfig("pro")
                  : /pack\s*mini|\+25[.,]?000|booster/i.test(updated.notes ?? "")
                    ? getBoosterConfig("mini")
                    : null);
        const isBoosterOnly =
          updated.requestType === "booster" ||
          (updated.plan === "free" && boosterCfg !== null);

        const ws = this.workspaces.get(updated.workspaceId);
        if (!isBoosterOnly) {
          const periodEnd = new Date(
            Date.now() + (updated.billingCycle === "annual" ? 365 : 30) * 86_400_000,
          ).toISOString();
          const prevSub = this.subscriptions.get(updated.workspaceId);
          this.subscriptions.set(updated.workspaceId, {
            id: prevSub?.id ?? crypto.randomUUID(),
            workspaceId: updated.workspaceId,
            plan: updated.plan,
            status: "active",
            providerRef: updated.paymentRef,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            createdAt: prevSub?.createdAt ?? now,
            updatedAt: now,
          });
          if (ws) {
            const planTokens = PLANS[updated.plan]?.limits.monthlyTokens ?? DEFAULT_AI_QUOTA_MONTHLY_TOKENS;
            const nextWs: Workspace = {
              ...ws,
              aiQuotaMonthlyTokens: Math.max(ws.aiQuotaMonthlyTokens, planTokens),
              aiQuotaUsedTokens: 0,
              updatedAt: now,
            };
            this.workspaces.set(ws.id, nextWs);
            const stored = getStoredWorkspace();
            if (stored && stored.id === ws.id) saveStoredWorkspace(nextWs);
          }
        }

        if (boosterCfg) {
          const alreadyCredited = this.creditTransactions.some(
            (t) => t.workspaceId === updated.workspaceId && t.clientOperationId === updated.id,
          );
          if (!alreadyCredited) {
            const currentBal = await this.getCreditBalance(updated.workspaceId);
            this.creditTransactions.push({
              id: crypto.randomUUID(),
              workspaceId: updated.workspaceId,
              userId: decidedBy,
              amount: boosterCfg.credits,
              balanceAfter: currentBal + boosterCfg.credits,
              reason: `Recarga ${boosterCfg.name} (Ref. ${updated.paymentRef})`,
              clientOperationId: updated.id,
              createdAt: now,
            });
            const wsCurr = this.workspaces.get(updated.workspaceId);
            if (wsCurr) {
              const nextWs: Workspace = {
                ...wsCurr,
                aiQuotaMonthlyTokens: wsCurr.aiQuotaMonthlyTokens + boosterCfg.tokens,
                updatedAt: now,
              };
              this.workspaces.set(wsCurr.id, nextWs);
              const stored = getStoredWorkspace();
              if (stored && stored.id === wsCurr.id) saveStoredWorkspace(nextWs);
            }
          }
        }
      }

      this.auditEvents.push({
        id: crypto.randomUUID(),
        workspaceId: updated.workspaceId,
        actorId: decidedBy,
        action: status === "approved" ? "billing_request.approved" : "billing_request.rejected",
        resourceType: "billing_request",
        resourceId: updated.id,
        metadata: {
          requestType: updated.requestType,
          plan: updated.plan,
          boosterId: updated.boosterId ?? null,
          billingCycle: updated.billingCycle,
          amountKz: updated.amountKz,
          paymentRef: updated.paymentRef,
          ...(trimmedReason ? { rejectionReason: trimmedReason } : {}),
        },
        createdAt: now,
      });
    }

    return updated;
  }

  async getReceiptSignedUrl(storagePath: string, expectedWorkspaceId?: string): Promise<string | null> {
    const trimmed = storagePath.trim();
    if (!trimmed) return null;
    if (expectedWorkspaceId && !trimmed.startsWith(`${expectedWorkspaceId}/`)) {
      return null;
    }
    const c = getSupabaseClient();
    if (!c || !c.storage) return null;
    try {
      for (const bucket of ["receipts", "media"] as const) {
        const { data, error } = await c.storage.from(bucket).createSignedUrl(trimmed, 120);
        if (!error && data?.signedUrl) {
          return data.signedUrl;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  // ── Ledger de créditos (auditoria transacional de consumo) ────────────────
  async deductCredits(workspaceId: string, amount: number, reason: string, userId?: string, clientOperationId?: string): Promise<CreditTransaction> {
    const opId = clientOperationId ?? crypto.randomUUID();

    // B-003: Idempotência — se este clientOperationId já foi deduzido em memória, retornar a tx existente
    const existing = this.creditTransactions.find(
      (t) => t.workspaceId === workspaceId && t.clientOperationId === opId
    );
    if (existing) return existing;

    // 1. Tentar dedução server-side via RPC deduct_workspace_credits (B-001)
    //
    // P1-5: com cliente Supabase, o servidor é a única fonte de verdade do
    // saldo. Um erro DE NEGÓCIO ou de PERMISSÃO da RPC (créditos insuficientes,
    // acesso negado, parâmetros inválidos) NÃO pode cair no ledger local — era
    // assim que um workspace sem saldo continuava a "gastar" créditos
    // inexistentes e a UI divergia do servidor. Só uma indisponibilidade de
    // transporte (rede, função ausente) degrada para o modo local/offline.
    const c = getSupabaseClient();
    if (c) {
      let rpcResult: { data: unknown; error: unknown } | null = null;
      try {
        rpcResult = await c.rpc("deduct_workspace_credits", {
          p_workspace_id: workspaceId,
          p_amount: amount,
          p_reason: reason,
          p_client_operation_id: opId,
          p_user_id: userId ?? undefined,
        });
      } catch {
        // Falha de transporte (rede/offline): modo local abaixo.
        rpcResult = null;
      }
      if (rpcResult) {
        const { data, error } = rpcResult;
        if (error) {
          if (!isTransportCreditError(error)) {
            throw new Error(creditErrorMessage(error));
          }
          // Indisponibilidade da RPC: cai no ledger local.
        } else if (data) {
          const serverTx = data as {
            id: string;
            workspace_id: string;
            user_id?: string | null;
            amount: number | string;
            balance_after: number | string;
            reason: string;
            client_operation_id?: string | null;
            created_at: string;
          };
          const mappedTx: CreditTransaction = {
            id: serverTx.id,
            workspaceId: serverTx.workspace_id,
            userId: serverTx.user_id ?? null,
            amount: Number(serverTx.amount),
            balanceAfter: Number(serverTx.balance_after),
            reason: serverTx.reason,
            clientOperationId: serverTx.client_operation_id ?? opId,
            createdAt: serverTx.created_at,
          };
          this.creditTransactions.push(mappedTx);
          return mappedTx;
        }
      }
    }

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
      clientOperationId: opId,
      createdAt: new Date().toISOString(),
    };
    this.creditTransactions.push(tx);
    // WP-02: em modo offline/demo enfileira para compatibilidade de testes;
    // com cliente online, `credit_transactions` exige RPC `deduct_workspace_credits`.
    if (!c) {
      this.enqueue("upsert", "credit_transaction", tx.id, tx as unknown as Record<string, unknown>);
    }
    return tx;
  }

  async listCreditTransactions(
    workspaceId: string,
    opts?: { forceRefresh?: boolean },
  ): Promise<CreditTransaction[]> {
    const existing = this.creditTransactions.filter((t) => t.workspaceId === workspaceId);
    if (!opts?.forceRefresh && existing.length > 0) {
      return existing.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    const c = getSupabaseClient();
    if (c) {
      try {
        const { data: cloudTxs, error } = await c
          .from("credit_transactions")
          .select("*")
          .eq("workspace_id", workspaceId)
          .order("created_at", { ascending: false });

        if (!error && Array.isArray(cloudTxs)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const mapped: CreditTransaction[] = cloudTxs.map((row: any) => ({
            id: row.id,
            workspaceId: row.workspace_id,
            userId: row.user_id ?? null,
            amount: Number(row.amount ?? 0),
            balanceAfter: Number(row.balance_after ?? 0),
            reason: row.reason,
            clientOperationId: row.client_operation_id ?? undefined,
            createdAt: row.created_at,
          }));
          this.creditTransactions = this.creditTransactions
            .filter((t) => t.workspaceId !== workspaceId)
            .concat(mapped);
          return mapped;
        }
      } catch {
        // Fallback silencioso
      }
    }

    return existing.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getCreditBalance(workspaceId: string): Promise<number> {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) return 0;

    // B-004: Se não houver transações em memória, verificar cloud
    let transactions = this.creditTransactions.filter((t) => t.workspaceId === workspaceId);
    if (transactions.length === 0) {
      transactions = await this.listCreditTransactions(workspaceId);
    }

    // Use getActivePlan to determine active plan
    const activePlan = await this.getActivePlan(workspaceId);
    const rawPlanCredits = PLANS[activePlan]?.limits.aiCredits ?? PLANS.free.limits.aiCredits;
    const planCredits = rawPlanCredits < 0 ? 999_999 : rawPlanCredits;

    const totalTransactions = transactions.reduce((sum, t) => sum + t.amount, 0);

    return Math.max(0, planCredits + totalTransactions);
  }

  async getActivePlan(workspaceId: string): Promise<PlanTier> {
    const isBoosterOnlyRow = (r: BillingRequest): boolean => {
      if (r.requestType === "booster") return true;
      if (r.requestType === "plan") return false;
      return (
        r.plan === "free" &&
        (Boolean(r.boosterId) ||
          Boolean(r.notes && /booster|pack\s*(mini|pro|master)|\+(25|75|200)[.,]?000/i.test(r.notes)))
      );
    };

    const approvedRequests = [...this.billingRequests.values()]
      .filter((r) => r.workspaceId === workspaceId && r.status === "approved" && !isBoosterOnlyRow(r))
      .sort((a, b) => (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt));
    if (approvedRequests.length > 0) {
      return approvedRequests[0]!.plan;
    }
    const sub = this.subscriptions.get(workspaceId);
    if (sub && sub.status === "active") {
      const subPlan = sub.plan as string;
      if (["free", "bronze", "silver", "gold", "platinum"].includes(subPlan)) {
        return subPlan as PlanTier;
      }
    }
    return "free";
  }

  // ── Membros e RBAC de workspace (Painel Admin) ───────────────────────────
  async listWorkspaceMembers(
    workspaceId: string,
    opts?: { forceRefresh?: boolean },
  ): Promise<WorkspaceMember[]> {
    if (!opts?.forceRefresh) {
      const existing = [...this.members.values()].filter((m) => m.workspaceId === workspaceId);
      if (existing.length > 0) return existing;
    }

    const replaceWorkspaceMembersCache = (mapped: WorkspaceMember[]) => {
      for (const [key, m] of this.members.entries()) {
        if (m.workspaceId === workspaceId) this.members.delete(key);
      }
      for (const m of mapped) {
        this.members.set(m.id, m);
      }
    };

    // 1. Em modo cloud, consultar o servidor (RPC admin_list_workspace_members ou fallback tabela)
    const c = getSupabaseClient();
    if (c) {
      if (typeof c.rpc === "function") {
        const { data: rpcData, error: rpcError } = await c.rpc("admin_list_workspace_members", {
          p_workspace_id: workspaceId,
        });
        if (!rpcError && Array.isArray(rpcData)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const mapped: WorkspaceMember[] = rpcData.map((cm: any) => ({
            id: crypto.randomUUID(),
            workspaceId: cm.workspace_id ?? workspaceId,
            userId: cm.user_id,
            role: cm.role as WorkspaceRole,
            name: cm.full_name ?? (typeof cm.email === "string" ? cm.email.split("@")[0] : undefined),
            email: typeof cm.email === "string" ? cm.email : undefined,
            createdAt: cm.created_at,
            updatedAt: cm.created_at,
          }));
          replaceWorkspaceMembersCache(mapped);
          return mapped;
        }
        if (rpcError && !isMissingRpcError(rpcError)) {
          throw new Error(
            (rpcError as { message?: string }).message || "Falha ao listar membros do workspace.",
          );
        }
      }

      const { data: cloudMembers, error } = await c
        .from("workspace_members")
        .select("workspace_id, user_id, role, created_at")
        .eq("workspace_id", workspaceId);

      if (error) {
        throw new Error(error.message || "Falha ao carregar membros do workspace.");
      }

      const sessionUser = getStoredSessionUser();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mapped: WorkspaceMember[] = (cloudMembers ?? []).map((cm: any) => {
        const isCurrent = sessionUser && sessionUser.id === cm.user_id;
        return {
          id: crypto.randomUUID(),
          workspaceId: cm.workspace_id,
          userId: cm.user_id,
          role: cm.role as WorkspaceRole,
          name: isCurrent
            ? (sessionUser.name ?? sessionUser.email?.split("@")[0] ?? "Proprietário")
            : "Membro da Equipa",
          email: isCurrent ? sessionUser.email : undefined,
          createdAt: cm.created_at,
          updatedAt: cm.created_at,
        };
      });
      replaceWorkspaceMembersCache(mapped);
      return mapped;
    }

    // 2. Em modo local / demo / offline (!c): derivar APENAS o membro proprietário (Owner) real.
    // NUNCA inventar membros fictícios adicionais ("Gestor Editorial", "Redator Convidado" - F5).
    const existingLocal = [...this.members.values()].filter((m) => m.workspaceId === workspaceId);
    if (existingLocal.length > 0) return existingLocal;

    const now = new Date().toISOString();
    const sessionUser = getStoredSessionUser();
    const ownerUserId = sessionUser?.id ?? "user-owner-default";
    const ownerEmail = sessionUser?.email ?? (ownerUserId === "user-owner-default" ? "owner@ghostprofile.app" : undefined);
    const ownerName = sessionUser?.name ?? (sessionUser?.email ? sessionUser.email.split("@")[0] : "Proprietário do Workspace");

    const owner: WorkspaceMember = {
      id: crypto.randomUUID(),
      workspaceId,
      userId: ownerUserId,
      name: ownerName,
      email: ownerEmail,
      role: "owner",
      createdAt: now,
      updatedAt: now,
    };

    this.members.set(owner.id, owner);
    return [owner];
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

    // Bloqueio de rebaixamento do último owner do workspace
    if (member.role === "owner" && role !== "owner") {
      const ownersCount = [...this.members.values()].filter(
        (m) => m.workspaceId === workspaceId && m.role === "owner",
      ).length;
      if (ownersCount <= 1) {
        throw new Error("Não é possível rebaixar o último proprietário (owner) do workspace.");
      }
    }

    const c = getSupabaseClient();
    if (c) {
      const { error } = await c
        .from("workspace_members")
        .update({ role })
        .eq("workspace_id", member.workspaceId)
        .eq("user_id", member.userId);
      if (error) throw new Error(error.message);
    }

    const updated: WorkspaceMember = {
      ...member,
      role,
      updatedAt: new Date().toISOString(),
    };
    this.members.set(memberId, updated);
    return updated;
  }

  async inviteMember(input: { workspaceId: string; email: string; role?: "admin" | "member" }): Promise<InviteMemberResult> {
    // Check if member already exists localmente (evita um round-trip óbvio;
    // a verificação que importa de verdade é sempre a do lado do servidor).
    const email = input.email.toLowerCase().trim();
    const existing = [...this.members.values()].find(
      (m) => m.workspaceId === input.workspaceId && m.email === email
    );
    if (existing) {
      throw new Error("Este utilizador já é membro deste workspace.");
    }

    const now = new Date().toISOString();

    // AUDITORIA 2026-09-20 — OUTBOX-02, fecho definitivo. Ver o comentário em
    // packages/sync/src/map.ts para a razão estrutural: resolver "existe
    // conta com este email, e qual é o seu user_id" nunca pode ser uma
    // decisão do cliente. `invite_workspace_member` faz essa resolução
    // server-side, sob privilégio elevado, e devolve o resultado já decidido
    // — nunca um id inventado no seu lugar.
    const c = getSupabaseClient();
    if (c) {
      const { data, error } = await c.rpc("invite_workspace_member", {
        p_workspace_id: input.workspaceId,
        p_email: email,
        p_role: input.role ?? "member",
      });
      if (error) throw new Error(error.message);

      interface RpcMemberRow {
        workspace_id: string;
        user_id: string;
        role: WorkspaceRole;
        created_at: string;
      }
      interface RpcInvitationRow {
        id: string;
        workspace_id: string;
        email: string;
        role: WorkspaceInvitation["role"];
        status: WorkspaceInvitation["status"];
        invited_by: string;
        created_at: string;
        updated_at: string;
      }
      const payload = data as {
        status: "added" | "pending";
        member?: RpcMemberRow;
        invitation?: RpcInvitationRow;
      };
      if (payload.status === "added") {
        if (!payload.member) throw new Error("Resposta inválida do servidor: membro ausente");
        // `workspace_members` não tem coluna `id` própria (PK composta
        // workspace_id+user_id) — mesmo padrão já usado em
        // `listWorkspaceMembers` para o mesmo motivo. Este id é só a chave do
        // Map local/React; nunca é reenviado ao servidor.
        const member: WorkspaceMember = {
          id: crypto.randomUUID(),
          workspaceId: payload.member.workspace_id,
          userId: payload.member.user_id,
          email,
          role: payload.member.role,
          createdAt: payload.member.created_at,
          updatedAt: payload.member.created_at,
        };
        this.members.set(member.id, member);
        return { status: "added", member };
      }

      if (!payload.invitation) throw new Error("Resposta inválida do servidor: convite ausente");
      const invitation: WorkspaceInvitation = {
        id: payload.invitation.id,
        workspaceId: payload.invitation.workspace_id,
        email: payload.invitation.email,
        role: payload.invitation.role,
        status: payload.invitation.status,
        invitedBy: payload.invitation.invited_by,
        createdAt: payload.invitation.created_at,
        updatedAt: payload.invitation.updated_at,
      };
      this.pendingInvitations.set(invitation.id, invitation);
      return { status: "pending", invitation };
    }

    // Sem cliente (demo/offline): não há servidor para resolver a identidade
    // contra `auth.users`, e não há rede para inventar. O convite fica
    // exclusivamente local, marcado como tal — nunca chega a parecer um
    // membro real com um id que não existe em lado nenhum.
    const invitation: WorkspaceInvitation = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      email,
      role: input.role ?? "member",
      status: "pending",
      invitedBy: getStoredSessionUser()?.id ?? "demo-owner",
      createdAt: now,
      updatedAt: now,
    };
    this.pendingInvitations.set(invitation.id, invitation);
    return { status: "pending", invitation };
  }

  /** Convites ainda por aceitar deste workspace (não inclui membros já activos). */
  async listPendingInvitations(workspaceId: string): Promise<WorkspaceInvitation[]> {
    const c = getSupabaseClient();
    if (c && typeof c.from === "function") {
      try {
        const q1 = c.from("workspace_invitations").select("*");
        if (q1 && typeof q1.eq === "function") {
          const q2 = q1.eq("workspace_id", workspaceId);
          const q3 = q2 && typeof q2.eq === "function" ? q2.eq("status", "pending") : q2;
          const { data, error } =
            q3 && typeof q3.order === "function"
              ? await q3.order("created_at", { ascending: false })
              : await q3;
          if (error) throw new Error(error.message);

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const mapped: WorkspaceInvitation[] = (data ?? []).map((row: any) => ({
            id: String(row.id),
            workspaceId: String(row.workspace_id),
            email: String(row.email),
            role: (row.role as WorkspaceInvitation["role"]) ?? "member",
            status: (row.status as WorkspaceInvitation["status"]) ?? "pending",
            invitedBy: String(row.invited_by ?? ""),
            createdAt: String(row.created_at),
            updatedAt: String(row.updated_at ?? row.created_at),
          }));

          for (const [id, inv] of this.pendingInvitations.entries()) {
            if (inv.workspaceId === workspaceId) this.pendingInvitations.delete(id);
          }
          for (const inv of mapped) {
            this.pendingInvitations.set(inv.id, inv);
          }
          return mapped;
        }
      } catch (err) {
        // Fallback para cache apenas quando o mock não suporta encadeamento .eq()
        if (err instanceof Error && !/is not a function/i.test(err.message)) {
          throw err;
        }
      }
    }

    return [...this.pendingInvitations.values()].filter(
      (i) => i.workspaceId === workspaceId && i.status === "pending",
    );
  }

  async revokeInvitation(invitationId: string): Promise<void> {
    const c = getSupabaseClient();
    if (c) {
      const { error } = await c.rpc("revoke_workspace_invitation", { p_invitation_id: invitationId });
      if (error) throw new Error(error.message);
    }
    this.pendingInvitations.delete(invitationId);
  }

  async removeMember(memberId: string): Promise<void> {
    const member = this.members.get(memberId);
    if (member) {
      if (member.role === "owner") {
        const ownersCount = [...this.members.values()].filter(
          (m) => m.workspaceId === member.workspaceId && m.role === "owner",
        ).length;
        if (ownersCount <= 1) {
          throw new Error("Não é possível remover o último proprietário (owner) do workspace.");
        }
      }

      // OUTBOX-02: a remoção de um membro REAL não tem o problema de
      // identidade dos convites — é uma linha que já existe, e a policy
      // `owner_or_self_delete_member` já decide correctamente quem pode
      // apagá-la. Não precisa de RPC, só do delete directo sob RLS.
      const c = getSupabaseClient();
      if (c) {
        const { error } = await c
          .from("workspace_members")
          .delete()
          .eq("workspace_id", member.workspaceId)
          .eq("user_id", member.userId);
        if (error) throw new Error(error.message);
      }
      this.members.delete(memberId);
      return;
    }

    const invitation = this.pendingInvitations.get(memberId);
    if (invitation) {
      await this.revokeInvitation(memberId);
      return;
    }

    throw new Error("Membro não encontrado.");
  }

  // ── Governança de Plataforma (Consola Admin) ─────────────────────────────

  async listWorkspacesOverview(): Promise<AdminWorkspaceOverview[]> {
    const c = getSupabaseClient();
    if (c) {
      if (typeof c.rpc === "function") {
        const { data, error } = await c.rpc("admin_list_workspaces_overview");
        if (!error && Array.isArray(data)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return data.map((row: any): AdminWorkspaceOverview => ({
            id: String(row.id),
            name: String(row.name),
            persona: (row.persona as PersonaType) ?? "P2",
            ownerId: row.owner_id ? String(row.owner_id) : null,
            aiQuotaMonthlyTokens: Number(row.ai_quota_monthly_tokens ?? DEFAULT_AI_QUOTA_MONTHLY_TOKENS),
            aiQuotaUsedTokens: Number(row.ai_quota_used_tokens ?? 0),
            createdAt: String(row.created_at),
            activePlan: (row.active_plan as PlanTier) ?? "free",
            memberCount: Number(row.member_count ?? 0),
            pendingBillingCount: Number(row.pending_billing_count ?? 0),
            creditBalance: Number(row.credit_balance ?? 0),
          }));
        }
        if (error && !isMissingRpcError(error)) {
          throw new Error((error as { message?: string }).message || "Falha ao carregar visão geral de workspaces.");
        }
      }

      // Fallback para mocks legados sem RPC admin_list_workspaces_overview
      const [wss, reqs] = await Promise.all([
        this.listAllWorkspaces(),
        this.listAllBillingRequests(),
      ]);
      const overviews: AdminWorkspaceOverview[] = [];
      for (const ws of wss) {
        const wsReqs = reqs.filter((r) => r.workspaceId === ws.id);
        const approved = wsReqs
          .filter((r) => r.status === "approved")
          .sort((a, b) => (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt));
        const activePlan: PlanTier = approved[0]?.plan ?? "free";
        const rawCredits = PLANS[activePlan]?.limits.aiCredits ?? PLANS.free.limits.aiCredits;
        overviews.push({
          id: ws.id,
          name: ws.name,
          persona: ws.persona,
          ownerId: null,
          aiQuotaMonthlyTokens: ws.aiQuotaMonthlyTokens,
          aiQuotaUsedTokens: ws.aiQuotaUsedTokens,
          createdAt: ws.createdAt,
          activePlan,
          memberCount: [...this.members.values()].filter((m) => m.workspaceId === ws.id).length,
          pendingBillingCount: wsReqs.filter((r) => r.status === "pending").length,
          creditBalance: rawCredits < 0 ? 999_999 : rawCredits,
        });
      }
      return overviews;
    }

    const sessionUser = getStoredSessionUser();
    const localWss = [...this.workspaces.values()];
    if (localWss.length === 0) {
      const stored = getStoredWorkspace();
      if (stored) {
        this.hydrateWorkspace(stored);
        localWss.push(stored);
      }
    }

    const result: AdminWorkspaceOverview[] = [];
    for (const ws of localWss) {
      const [activePlan, creditBalance, members] = await Promise.all([
        this.getActivePlan(ws.id),
        this.getCreditBalance(ws.id),
        this.listWorkspaceMembers(ws.id),
      ]);
      const pendingBillingCount = [...this.billingRequests.values()].filter(
        (r) => r.workspaceId === ws.id && r.status === "pending",
      ).length;
      result.push({
        id: ws.id,
        name: ws.name,
        persona: ws.persona,
        ownerId: sessionUser?.id ?? null,
        aiQuotaMonthlyTokens: ws.aiQuotaMonthlyTokens,
        aiQuotaUsedTokens: ws.aiQuotaUsedTokens,
        createdAt: ws.createdAt,
        activePlan,
        memberCount: members.length,
        pendingBillingCount,
        creditBalance,
      });
    }
    return result.sort((a, b) => a.name.localeCompare(b.name));
  }

  async adjustWorkspaceQuota(
    workspaceId: string,
    input: { monthlyTokens?: number; creditDelta?: number; reason: string },
  ): Promise<void> {
    const reason = input.reason.trim();
    if (!reason) {
      throw new Error("Indica o motivo do ajuste de quota ou créditos.");
    }
    const creditDelta = input.creditDelta ?? 0;
    if (input.monthlyTokens === undefined && creditDelta === 0) {
      throw new Error("Indica uma nova quota mensal de tokens ou uma variação de créditos.");
    }

    const c = getSupabaseClient();
    if (c) {
      const { error } = await c.rpc("admin_adjust_workspace_quota", {
        p_workspace_id: workspaceId,
        p_monthly_tokens: input.monthlyTokens ?? null,
        p_credit_delta: creditDelta,
        p_reason: reason,
        p_client_operation_id: crypto.randomUUID(),
      });
      if (error) throw new Error(error.message || "Falha ao ajustar quota do workspace.");

      const cached = this.workspaces.get(workspaceId);
      if (cached && input.monthlyTokens !== undefined) {
        this.workspaces.set(workspaceId, {
          ...cached,
          aiQuotaMonthlyTokens: input.monthlyTokens,
          updatedAt: new Date().toISOString(),
        });
      }
      return;
    }

    const now = new Date().toISOString();
    const ws = this.workspaces.get(workspaceId);
    if (!ws) throw new Error("Workspace não encontrado.");

    if (input.monthlyTokens !== undefined) {
      const updated: Workspace = {
        ...ws,
        aiQuotaMonthlyTokens: Math.max(0, input.monthlyTokens),
        updatedAt: now,
      };
      this.workspaces.set(workspaceId, updated);
      const stored = getStoredWorkspace();
      if (stored && stored.id === workspaceId) {
        saveStoredWorkspace(updated);
      }
    }

    if (creditDelta !== 0) {
      const currentBalance = await this.getCreditBalance(workspaceId);
      const balanceAfter = Math.max(0, currentBalance + creditDelta);
      this.creditTransactions.push({
        id: crypto.randomUUID(),
        workspaceId,
        userId: getStoredSessionUser()?.id ?? null,
        amount: creditDelta,
        balanceAfter,
        reason,
        clientOperationId: crypto.randomUUID(),
        createdAt: now,
      });
    }

    this.auditEvents.push({
      id: crypto.randomUUID(),
      workspaceId,
      actorId: getStoredSessionUser()?.id ?? null,
      action: "workspace.quota_adjusted",
      resourceType: "workspace",
      resourceId: workspaceId,
      metadata: {
        monthlyTokens: input.monthlyTokens ?? null,
        creditDelta,
        reason,
      },
      createdAt: now,
    });
  }

  private mapSupportRequestRow(row: Record<string, unknown>): SupportRequestItem {
    const rawType = String(row.type ?? "suporte");
    const type: SupportRequestType =
      rawType === "demo" || rawType === "suporte" || rawType === "faturacao" || rawType === "privacidade"
        ? rawType
        : "suporte";
    return {
      id: String(row.id),
      userId: String(row.user_id),
      workspaceId: (row.workspace_id as string | null) ?? null,
      workspaceName: (row.workspace_name as string | null) ?? null,
      email: String(row.email),
      name: String(row.name),
      type,
      message: String(row.message),
      status: (row.status as SupportRequestItem["status"]) ?? "pending",
      notified: Boolean(row.notified),
      notificationSentAt: (row.notification_sent_at as string | null) ?? null,
      userNotifiedAt: (row.user_notified_at as string | null) ?? null,
      publicReply: (row.public_reply as string | null) ?? null,
      adminNotes: (row.admin_notes as string | null) ?? null,
      resolvedBy: (row.resolved_by as string | null) ?? null,
      resolvedAt: (row.resolved_at as string | null) ?? null,
      createdAt: String(row.created_at),
    };
  }

  async createSupportRequest(input: {
    userId: string;
    email: string;
    name: string;
    type: SupportRequestType;
    message: string;
    workspaceId?: string | null;
    workspaceName?: string | null;
  }): Promise<SupportRequestItem> {
    const item: SupportRequestItem = {
      id: crypto.randomUUID(),
      userId: input.userId,
      workspaceId: input.workspaceId ?? null,
      workspaceName: input.workspaceName ?? null,
      email: input.email.trim(),
      name: input.name.trim(),
      type: input.type,
      message: input.message.trim(),
      status: "pending",
      notified: true,
      notificationSentAt: new Date().toISOString(),
      userNotifiedAt: null,
      publicReply: null,
      adminNotes: null,
      resolvedBy: null,
      resolvedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.supportRequests.set(item.id, item);
    return item;
  }

  async listMySupportRequests(): Promise<SupportRequestItem[]> {
    const uid = getStoredSessionUser()?.id ?? null;
    const c = getSupabaseClient();
    if (c && uid) {
      const { data, error } = await c
        .from("support_requests")
        .select(
          "id, user_id, workspace_id, email, name, type, message, status, notified, notification_sent_at, user_notified_at, public_reply, resolved_at, created_at",
        )
        .eq("user_id", uid)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw new Error(error.message || "Falha ao carregar os teus pedidos.");
      return (data ?? []).map((row) => this.mapSupportRequestRow(row as Record<string, unknown>));
    }

    return [...this.supportRequests.values()]
      .filter((r) => !uid || r.userId === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listSupportRequests(): Promise<SupportRequestItem[]> {
    const c = getSupabaseClient();
    if (c) {
      const rpcRes = typeof c.rpc === "function" ? await c.rpc("admin_list_support_requests") : null;
      if (rpcRes && !rpcRes.error && Array.isArray(rpcRes.data)) {
        const mapped = rpcRes.data.map((row) =>
          this.mapSupportRequestRow(row as Record<string, unknown>),
        );
        for (const item of mapped) this.supportRequests.set(item.id, item);
        return mapped;
      }

      const { data, error } = await c
        .from("support_requests")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message || "Falha ao carregar pedidos de suporte.");

      const mapped = (data ?? []).map((row) =>
        this.mapSupportRequestRow(row as Record<string, unknown>),
      );
      for (const item of mapped) this.supportRequests.set(item.id, item);
      return mapped;
    }

    return [...this.supportRequests.values()].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  async updateSupportRequestStatus(
    id: string,
    status: SupportRequestItem["status"],
    adminNotes?: string,
    publicReply?: string,
  ): Promise<SupportRequestItem | null> {
    const now = new Date().toISOString();
    const actorId = getStoredSessionUser()?.id ?? null;
    const c = getSupabaseClient();
    if (c) {
      if (typeof c.rpc === "function") {
        const rpcRes = await c.rpc("admin_update_support_request", {
          p_id: id,
          p_status: status,
          p_admin_notes: adminNotes ?? null,
          p_public_reply: publicReply ?? null,
        });
        if (!rpcRes.error && rpcRes.data) {
          const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
          if (row) {
            const mapped = this.mapSupportRequestRow(row as Record<string, unknown>);
            this.supportRequests.set(mapped.id, mapped);
            return mapped;
          }
        }
        if (rpcRes.error && rpcRes.error.code !== "PGRST202" && rpcRes.error.code !== "42883") {
          throw new Error(rpcRes.error.message || "Falha ao atualizar pedido de suporte.");
        }
      }

      const patch: Record<string, unknown> = {
        status,
        ...(publicReply !== undefined ? { public_reply: publicReply || null } : {}),
        ...(adminNotes !== undefined ? { admin_notes: adminNotes } : {}),
        ...(status === "pending"
          ? { resolved_by: null, resolved_at: null }
          : { resolved_by: actorId, resolved_at: now }),
      };
      const { data, error } = await c
        .from("support_requests")
        .update(patch)
        .eq("id", id)
        .select("*")
        .single();
      if (error) throw new Error(error.message || "Falha ao atualizar pedido de suporte.");
      if (!data) return null;

      const mapped = this.mapSupportRequestRow(data as Record<string, unknown>);
      this.supportRequests.set(mapped.id, mapped);
      return mapped;
    }

    const existing = this.supportRequests.get(id);
    if (!existing) return null;
    const updated: SupportRequestItem = {
      ...existing,
      status,
      adminNotes: adminNotes !== undefined ? adminNotes : existing.adminNotes,
      publicReply: publicReply !== undefined ? (publicReply.trim() || null) : existing.publicReply,
      resolvedBy: status === "pending" ? null : actorId,
      resolvedAt: status === "pending" ? null : (existing.resolvedAt ?? now),
    };
    this.supportRequests.set(id, updated);
    return updated;
  }

  async getPlatformSettings(): Promise<PlatformSettings> {
    const c = getSupabaseClient();
    if (c) {
      const q = c.from("platform_settings").select("*").eq("id", 1);
      const { data, error } =
        typeof q.maybeSingle === "function"
          ? await q.maybeSingle()
          : await q;
      if (error) throw new Error(error.message || "Falha ao carregar definições da plataforma.");

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const row: any = Array.isArray(data) ? data[0] : data;
      if (!row) return { ...this.platformSettings };

      const mapped: PlatformSettings = {
        defaultMonthlyTokens: Number(row.default_monthly_tokens ?? DEFAULT_AI_QUOTA_MONTHLY_TOKENS),
        enabledPaymentMethods: Array.isArray(row.enabled_payment_methods)
          ? (row.enabled_payment_methods as PaymentMethod[])
          : [...DEFAULT_PLATFORM_SETTINGS.enabledPaymentMethods],
        annualDiscountPct: Number(row.annual_discount_pct ?? 20),
        maintenanceMode: Boolean(row.maintenance_mode),
        maintenanceMessage: String(row.maintenance_message ?? ""),
        publishBatchSize: Number(row.publish_batch_size ?? 25),
        publishMaxAttempts: Number(row.publish_max_attempts ?? 5),
        updatedBy: (row.updated_by as string | null) ?? null,
        updatedAt: String(row.updated_at ?? DEFAULT_PLATFORM_SETTINGS.updatedAt),
      };
      this.platformSettings = mapped;
      return { ...mapped };
    }

    return { ...this.platformSettings };
  }

  async updatePlatformSettings(
    patch: Partial<Omit<PlatformSettings, "updatedBy" | "updatedAt">>,
  ): Promise<PlatformSettings> {
    const now = new Date().toISOString();
    const actorId = getStoredSessionUser()?.id ?? null;
    const c = getSupabaseClient();
    if (c) {
      const dbPatch: Record<string, unknown> = {
        updated_by: actorId,
        updated_at: now,
      };
      if (patch.defaultMonthlyTokens !== undefined) dbPatch.default_monthly_tokens = patch.defaultMonthlyTokens;
      if (patch.enabledPaymentMethods !== undefined) dbPatch.enabled_payment_methods = patch.enabledPaymentMethods;
      if (patch.annualDiscountPct !== undefined) dbPatch.annual_discount_pct = patch.annualDiscountPct;
      if (patch.maintenanceMode !== undefined) dbPatch.maintenance_mode = patch.maintenanceMode;
      if (patch.maintenanceMessage !== undefined) dbPatch.maintenance_message = patch.maintenanceMessage;
      if (patch.publishBatchSize !== undefined) dbPatch.publish_batch_size = patch.publishBatchSize;
      if (patch.publishMaxAttempts !== undefined) dbPatch.publish_max_attempts = patch.publishMaxAttempts;

      const { data, error } = await c
        .from("platform_settings")
        .update(dbPatch)
        .eq("id", 1)
        .select("*")
        .single();
      if (error) throw new Error(error.message || "Falha ao atualizar definições da plataforma.");

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const row = data as any;
      const mapped: PlatformSettings = {
        defaultMonthlyTokens: Number(row.default_monthly_tokens ?? DEFAULT_AI_QUOTA_MONTHLY_TOKENS),
        enabledPaymentMethods: Array.isArray(row.enabled_payment_methods)
          ? (row.enabled_payment_methods as PaymentMethod[])
          : [...DEFAULT_PLATFORM_SETTINGS.enabledPaymentMethods],
        annualDiscountPct: Number(row.annual_discount_pct ?? 20),
        maintenanceMode: Boolean(row.maintenance_mode),
        maintenanceMessage: String(row.maintenance_message ?? ""),
        publishBatchSize: Number(row.publish_batch_size ?? 25),
        publishMaxAttempts: Number(row.publish_max_attempts ?? 5),
        updatedBy: (row.updated_by as string | null) ?? null,
        updatedAt: String(row.updated_at ?? now),
      };
      this.platformSettings = mapped;
      return { ...mapped };
    }

    this.platformSettings = {
      ...this.platformSettings,
      ...patch,
      updatedBy: actorId,
      updatedAt: now,
    };
    return { ...this.platformSettings };
  }

  async listPlatformAdmins(): Promise<PlatformAdminUser[]> {
    const c = getSupabaseClient();
    if (c) {
      const { data, error } = await c.rpc("admin_list_platform_admins");
      if (error) throw new Error(error.message || "Falha ao listar administradores da plataforma.");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mapped: PlatformAdminUser[] = (data ?? []).map((row: any) => ({
        userId: String(row.user_id),
        email: String(row.email ?? ""),
        fullName: (row.full_name as string | null) ?? null,
        createdAt: String(row.created_at),
      }));
      this.platformAdmins.clear();
      for (const admin of mapped) this.platformAdmins.set(admin.userId, admin);
      return mapped;
    }

    if (this.platformAdmins.size === 0) {
      const sessionUser = getStoredSessionUser();
      if (sessionUser) {
        this.platformAdmins.set(sessionUser.id, {
          userId: sessionUser.id,
          email: sessionUser.email ?? "admin@ghostprofile.app",
          fullName: sessionUser.name ?? null,
          createdAt: new Date().toISOString(),
        });
      }
    }
    return [...this.platformAdmins.values()];
  }

  async addPlatformAdmin(email: string): Promise<PlatformAdminUser> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) throw new Error("Indica um endereço de email válido.");

    const c = getSupabaseClient();
    if (c) {
      const { data, error } = await c.rpc("admin_add_platform_admin", { p_email: normalized });
      if (error) throw new Error(error.message || "Falha ao adicionar administrador.");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const row: any = Array.isArray(data) ? data[0] : data;
      const admin: PlatformAdminUser = {
        userId: String(row.user_id),
        email: String(row.email ?? normalized),
        fullName: (row.full_name as string | null) ?? null,
        createdAt: String(row.created_at ?? new Date().toISOString()),
      };
      this.platformAdmins.set(admin.userId, admin);
      return admin;
    }

    const existing = [...this.platformAdmins.values()].find((a) => a.email === normalized);
    if (existing) return existing;

    const admin: PlatformAdminUser = {
      userId: crypto.randomUUID(),
      email: normalized,
      fullName: normalized.split("@")[0] ?? null,
      createdAt: new Date().toISOString(),
    };
    this.platformAdmins.set(admin.userId, admin);
    return admin;
  }

  async removePlatformAdmin(userId: string): Promise<void> {
    const c = getSupabaseClient();
    if (c) {
      const { error } = await c.rpc("admin_remove_platform_admin", { p_user_id: userId });
      if (error) throw new Error(error.message || "Falha ao remover administrador.");
      this.platformAdmins.delete(userId);
      return;
    }

    const current = getStoredSessionUser();
    if (current && current.id === userId) {
      throw new Error("Não podes remover o teu próprio acesso de administrador.");
    }
    if (this.platformAdmins.size === 0) {
      await this.listPlatformAdmins();
    }
    if (this.platformAdmins.size <= 1) {
      throw new Error("Não é possível remover o último administrador da plataforma.");
    }
    this.platformAdmins.delete(userId);
  }

  // ── Media upload (avatar, imagens, comprovativos) ──────────────────────
  async createMediaItem(input: {
    workspaceId: string;
    kind: MediaKind;
    mime: string;
    originalName: string;
    size: number;
  }): Promise<MediaItem> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const item: MediaItem = {
      id,
      workspaceId: input.workspaceId,
      kind: input.kind,
      mime: input.mime,
      originalName: input.originalName,
      size: input.size,
      // MEDIA-02: placeholder opaco — NUNCA conteúdo do ficheiro (nem prefixo
      // de data URL). Fica só em memória local; o payload sincronizado nem o
      // inclui (a coluna local_path leva DEFAULT 'pending' na cloud).
      localPath: `pending:${id}`,
      remoteUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    this.mediaItems.set(item.id, item);
    // MEDIA-02: o enqueue não leva localPath — bytes de ficheiro não entram
    // no journal localStorage nem no Postgres (decisão 0.2, 15/09).
    const syncPayload: Record<string, unknown> = { ...item };
    delete syncPayload.localPath;
    this.enqueue("upsert", "media_item", item.id, syncPayload);
    return item;
  }

  async listMediaItems(workspaceId: string): Promise<MediaItem[]> {
    return [...this.mediaItems.values()]
      .filter((m) => m.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  removeMediaItem(id: string): void {
    this.mediaItems.delete(id);
    // Bloco 2 (galeria): o DB faz ON DELETE CASCADE em post_media; local é
    // preciso espelhar — e enfileirar o delete das junções para a cloud não
    // ficar com linhas órfãs apontadas para um asset removido.
    for (const row of [...this.postMedia.values()]) {
      if (row.mediaId !== id) continue;
      this.postMedia.delete(row.id);
      this.enqueue("delete", "post_media", row.id, {});
    }
    this.enqueue("delete", "media_item", id, {});
  }

  /** Bloco 2 (MEDIA-01): aponta o asset para o objeto no Storage (caminho, não URL público). */
  setMediaRemoteUrl(id: string, objectPath: string): void {
    const cur = this.mediaItems.get(id);
    if (!cur) return;
    const updated: MediaItem = { ...cur, remoteUrl: objectPath, updatedAt: new Date().toISOString() };
    this.mediaItems.set(id, updated);
    const syncPayload: Record<string, unknown> = { ...updated };
    delete syncPayload.localPath; // MEDIA-02: nunca sincronizar o placeholder local
    this.enqueue("upsert", "media_item", id, syncPayload);
  }

  async setPostMedia(workspaceId: string, postId: string, mediaIds: string[]): Promise<PostMedia[]> {
    // 1. Remove o conjunto atual do post (delete por linha — flush REST é por-entrada).
    for (const row of [...this.postMedia.values()]) {
      if (row.postId !== postId) continue;
      this.postMedia.delete(row.id);
      this.enqueue("delete", "post_media", row.id, {});
    }
    // 2. Reescreve ordenado; duplicados fora (único (post_id, media_id) no DB),
    //    refs a media inexistente ignoradas.
    const seen = new Set<string>();
    const now = new Date().toISOString();
    const rows: PostMedia[] = [];
    let position = 0;
    for (const mediaId of mediaIds) {
      if (seen.has(mediaId) || !this.mediaItems.has(mediaId)) continue;
      seen.add(mediaId);
      const row: PostMedia = {
        id: crypto.randomUUID(),
        workspaceId,
        postId,
        mediaId,
        position: position++,
        createdAt: now,
        updatedAt: now,
      };
      this.postMedia.set(row.id, row);
      rows.push(row);
      this.enqueue("upsert", "post_media", row.id, row as unknown as Record<string, unknown>);
    }
    return rows;
  }

  async listPostMedia(postId: string): Promise<PostMedia[]> {
    return [...this.postMedia.values()]
      .filter((r) => r.postId === postId)
      .sort((a, b) => a.position - b.position);
  }

  hydratePostMedia(items: PostMedia[]): void {
    for (const item of items) this.postMedia.set(item.id, item);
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
    this.enqueue("upsert", "post_engagement", full.id, full as unknown as Record<string, unknown>);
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
    this.enqueue("upsert", "reference_document", doc.id, doc as unknown as Record<string, unknown>);
    return doc;
  }

  async listReferenceDocuments(workspaceId: string): Promise<ReferenceDocument[]> {
    return [...this.referenceDocuments.values()]
      .filter((d) => d.workspaceId === workspaceId)
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  async removeReferenceDocument(id: string): Promise<void> {
    this.referenceDocuments.delete(id);
    this.enqueue("delete", "reference_document", id, {});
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
    opts?: { selfReportedSSI?: number | null; selfNominationSubmitted?: boolean; pausedUntil?: string | null; now?: string; persistSnapshot?: boolean },
  ): Promise<MaturityResult> {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) throw new Error(`workspace não encontrado: ${workspaceId}`);

    const now = opts?.now ?? new Date().toISOString();
    const persistSnapshot = opts?.persistSnapshot ?? true;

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

    const lastSnap = this.lastMaturitySnapshot(workspaceId);
    const prefs = this.maturityPrefs.get(workspaceId) ?? {
      selfReportedSSI: lastSnap?.selfReportedSSI ?? null,
      selfNominationSubmitted: lastSnap?.selfNominationSubmitted ?? false,
    };
    const selfReportedSSI = opts?.selfReportedSSI !== undefined ? opts.selfReportedSSI : prefs.selfReportedSSI;
    const selfNominationSubmitted = opts?.selfNominationSubmitted !== undefined ? opts.selfNominationSubmitted : prefs.selfNominationSubmitted;

    const previousSnapshots = await this.listMaturitySnapshots(workspaceId);
    const activityIsoList: string[] = [];
    for (const c of this.contents.values()) {
      if (c.workspaceId !== workspaceId) continue;
      if (c.publishedAt) activityIsoList.push(c.publishedAt);
      else if (c.updatedAt) activityIsoList.push(c.updatedAt);
    }
    for (const s of this.stories.values()) {
      if (s.workspaceId !== workspaceId) continue;
      if (s.lastUsedAt) activityIsoList.push(s.lastUsedAt);
      else if (s.createdAt) activityIsoList.push(s.createdAt);
    }
    for (const ct of this.contacts.values()) {
      if (ct.workspaceId !== workspaceId) continue;
      if (ct.lastInteractionAt) activityIsoList.push(ct.lastInteractionAt);
      if (ct.lastDMAt) activityIsoList.push(ct.lastDMAt);
    }
    for (const ld of this.leads.values()) {
      if (ld.workspaceId !== workspaceId) continue;
      if (ld.lastContactAt) activityIsoList.push(ld.lastContactAt);
    }
    activityIsoList.sort((a, b) => b.localeCompare(a));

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
      previousSnapshots: previousSnapshots.map((s) => ({ level: s.level, computedAt: s.computedAt })),
      pausedUntil: opts?.pausedUntil ?? null,
      lastActivityAt: activityIsoList[0] ?? null,
      now,
    };

    const result = computeMaturity(input);
    this.maturityPrefs.set(workspaceId, { selfReportedSSI, selfNominationSubmitted });

    // Política de snapshot: grava quando o nível muda, passam 30 dias,
    // ou quando o utilizador altera SSI / auto-nomeação (para não perder pós-F5).
    const stale = !lastSnap || !withinDays(lastSnap.computedAt, 30, now);
    const prefsChanged = Boolean(
      lastSnap &&
      (lastSnap.selfReportedSSI !== selfReportedSSI ||
        lastSnap.selfNominationSubmitted !== selfNominationSubmitted),
    );
    if (persistSnapshot && (stale || (lastSnap && lastSnap.level !== result.level) || prefsChanged)) {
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
    const cached = this.maturityPrefs.get(workspaceId);
    if (cached) return cached;
    const lastSnap = this.lastMaturitySnapshot(workspaceId);
    if (lastSnap) {
      const recovered = {
        selfReportedSSI: lastSnap.selfReportedSSI,
        selfNominationSubmitted: lastSnap.selfNominationSubmitted,
      };
      this.maturityPrefs.set(workspaceId, recovered);
      return recovered;
    }
    return { selfReportedSSI: null, selfNominationSubmitted: false };
  }

  async getLinkedInConnection(workspaceId: string): Promise<IntegrationConnection | null> {
    try {
      const supabase = getSupabaseClient();
      if (supabase) {
        const { data, error } = await supabase
          .from("integration_connections")
          .select("id, workspace_id, provider, status, scopes, token_ref, oauth_state, code_verifier, connected_at, expires_at, profile_snapshot, snapshot_synced_at, created_at, updated_at")
          .eq("workspace_id", workspaceId)
          .eq("provider", "linkedin")
          .maybeSingle();

        if (!error && data) {
          const conn: IntegrationConnection = {
            id: data.id,
            workspaceId: data.workspace_id,
            provider: data.provider,
            status: data.status,
            scopes: data.scopes ?? [],
            tokenRef: data.token_ref,
            oauthState: data.oauth_state,
            codeVerifier: data.code_verifier,
            connectedAt: data.connected_at,
            expiresAt: data.expires_at,
            profileSnapshot: (() => {
              // LEAK/review (Primitive Obsession): validar contra o schema do
              // domínio em vez de cast — JSONB escrito à mão ou por versão antiga
              // não pode atravessar a fronteira como se fosse confiável.
              const parsed = LinkedInProfileSnapshotSchema.safeParse(data.profile_snapshot);
              if (!parsed.success) {
                if (data.profile_snapshot != null) {
                  console.warn("[store] profile_snapshot malformado na cloud — tratado como indisponível:", parsed.error.issues[0]?.path.join("."));
                }
                return null;
              }
              return parsed.data;
            })(),
            snapshotSyncedAt: data.snapshot_synced_at ? new Date(data.snapshot_synced_at).toISOString() : null,
            createdAt: data.created_at,
            updatedAt: data.updated_at,
          };
          this.integrations.set(conn.id, conn);
          return conn;
        }
      }
    } catch (e) {
      // O erro (rede/RLS/schema) deixa de ser engolido: voltar à memória sem
      // o dizer fazia uma ligação obsoleta parecer estado atual da cloud.
      console.warn("[store] leitura cloud de integration_connections falhou — a usar memória local desatualizada:", e);
    }

    for (const c of this.integrations.values()) {
      if (c.workspaceId === workspaceId && c.provider === "linkedin") return c;
    }
    return null;
  }

  async upsertLinkedInConnection(
    workspaceId: string,
    details?: { scopes?: string[]; tokenRef?: string; status?: IntegrationStatus },
  ): Promise<IntegrationConnection> {
    const existing = await this.getLinkedInConnection(workspaceId);
    const now = new Date().toISOString();
    const status = details?.status ?? (details?.tokenRef ? "connected" : "pending");
    if (existing) {
      const updated: IntegrationConnection = {
        ...existing,
        status: details?.status ?? (details?.tokenRef ? "connected" : existing.status),
        scopes: details?.scopes ?? existing.scopes,
        tokenRef: details?.tokenRef ?? existing.tokenRef,
        connectedAt: status === "connected" ? (existing.connectedAt ?? now) : existing.connectedAt,
        updatedAt: now,
      };
      this.integrations.set(existing.id, updated);
      return updated;
    }
    const connection: IntegrationConnection = {
      id: crypto.randomUUID(),
      workspaceId,
      provider: "linkedin",
      status,
      scopes: details?.scopes ?? ["w_member_social", "openid", "profile", "email"],
      tokenRef: details?.tokenRef ?? null,
      connectedAt: status === "connected" ? now : null,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.integrations.set(connection.id, connection);
    return connection;
  }

  async savePendingOAuthConnection(
    workspaceId: string,
    state: string,
    verifier: string,
    scopes: string[] = ["w_member_social", "openid", "profile", "email"],
  ): Promise<IntegrationConnection> {
    const existing = await this.getLinkedInConnection(workspaceId);
    const now = new Date().toISOString();
    if (existing) {
      const updated: IntegrationConnection = {
        ...existing,
        status: "pending",
        oauthState: state,
        codeVerifier: verifier,
        scopes,
        updatedAt: now,
      };
      this.integrations.set(existing.id, updated);
      return updated;
    }
    const connection: IntegrationConnection = {
      id: crypto.randomUUID(),
      workspaceId,
      provider: "linkedin",
      status: "pending",
      scopes,
      tokenRef: null,
      oauthState: state,
      codeVerifier: verifier,
      connectedAt: null,
      expiresAt: null,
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

  // Hidratação da cloud (Fase 3: cloud como fonte de verdade no login)
  hydrateStories(items: StoryBankItem[]): void {
    for (const item of items) this.stories.set(item.id, item);
  }

  hydrateContents(items: ContentItem[]): void {
    for (const item of items) this.contents.set(item.id, item);
  }

  hydrateCalendar(items: CalendarEntry[]): void {
    for (const item of items) this.calendar.set(item.id, item);
  }

  hydrateLeads(items: Lead[]): void {
    for (const item of items) this.leads.set(item.id, item);
  }

  hydrateMaturitySnapshots(items: MaturitySnapshot[]): void {
    const touchedWorkspaces = new Set<string>();
    for (const item of items) {
      this.maturitySnapshots.set(item.id, item);
      touchedWorkspaces.add(item.workspaceId);
    }
    // Repor maturityPrefs a partir do snapshot mais recente para preservar SSI e auto-nomeação após F5
    for (const wsId of touchedWorkspaces) {
      const latest = this.lastMaturitySnapshot(wsId);
      if (latest) {
        this.maturityPrefs.set(wsId, {
          selfReportedSSI: latest.selfReportedSSI,
          selfNominationSubmitted: latest.selfNominationSubmitted,
        });
      }
    }
  }

  hydrateContacts(items: Contact[]): void {
    for (const item of items) this.contacts.set(item.id, item);
  }

  hydrateRedactionRules(items: RedactionRule[]): void {
    for (const item of items) this.redactionRules.set(item.id, item);
  }

  hydrateKeywordProfiles(items: KeywordProfile[]): void {
    for (const item of items) this.keywordProfiles.set(item.workspaceId, item);
  }

  hydrateBillingRequests(items: BillingRequest[]): void {
    for (const item of items) this.billingRequests.set(item.id, item);
  }

  hydrateMediaItems(items: MediaItem[]): void {
    for (const item of items) this.mediaItems.set(item.id, item);
  }

  hydrateReferenceDocuments(items: ReferenceDocument[]): void {
    for (const item of items) this.referenceDocuments.set(item.id, item);
  }

  hydrateEvidence(items: WorkspaceEvidence[]): void {
    for (const item of items) this.evidence.set(item.id, item);
  }

  hydratePostEngagements(items: PostEngagement[]): void {
    for (const item of items) this.engagements.set(item.id, item);
  }

  hydrateCreditTransactions(items: CreditTransaction[]): void {
    const existingIds = new Set(this.creditTransactions.map((t) => t.id));
    const existingOpIds = new Set(
      this.creditTransactions.map((t) => t.clientOperationId).filter(Boolean) as string[]
    );
    for (const item of items) {
      const hasId = existingIds.has(item.id);
      const hasOpId = Boolean(item.clientOperationId && existingOpIds.has(item.clientOperationId));
      if (!hasId && !hasOpId) {
        this.creditTransactions.push(item);
        existingIds.add(item.id);
        if (item.clientOperationId) existingOpIds.add(item.clientOperationId);
      }
    }
  }

  hydrateSubscriptions(items: Subscription[]): void {
    for (const item of items) this.subscriptions.set(item.workspaceId, item);
  }

  hydrateAuditEvents(items: AuditEvent[]): void {
    const existingIds = new Set(this.auditEvents.map((e) => e.id));
    for (const item of items) {
      if (!existingIds.has(item.id)) {
        this.auditEvents.push(item);
        existingIds.add(item.id);
      }
    }
  }

  hydrateProfileAudits(items: ProfileAudit[]): void {
    for (const item of items) {
      this.audits.set(item.id, item);
    }
  }

  // Subscrições & Auditoria (WP-02 / Fase 4)
  async getSubscription(workspaceId: string): Promise<Subscription | null> {
    return this.subscriptions.get(workspaceId) ?? null;
  }

  listAuditEvents(workspaceId: string): Promise<AuditEvent[]>;
  listAuditEvents(opts?: {
    workspaceId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditEventItem[]>;
  async listAuditEvents(
    optsOrWorkspaceId?:
      | string
      | { workspaceId?: string; action?: string; limit?: number; offset?: number },
  ): Promise<AuditEvent[] | AuditEventItem[]> {
    if (typeof optsOrWorkspaceId === "string") {
      return this.auditEvents
        .filter((e) => e.workspaceId === optsOrWorkspaceId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    const opts = optsOrWorkspaceId ?? {};
    const limit = opts.limit ?? 50;
    const offset = opts.offset ?? 0;

    const c = getSupabaseClient();
    if (c) {
      let query = c
        .from("audit_events")
        .select("*")
        .order("created_at", { ascending: false });
      if (opts.workspaceId && typeof query.eq === "function") {
        query = query.eq("workspace_id", opts.workspaceId);
      }
      if (opts.action && typeof query.eq === "function") {
        query = query.eq("action", opts.action);
      }
      if (typeof query.range === "function") {
        query = query.range(offset, offset + limit - 1);
      }
      const { data, error } = await query;
      if (error) throw new Error(error.message || "Falha ao carregar eventos de auditoria.");

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (data ?? []).map((row: any): AuditEventItem => ({
        id: String(row.id),
        workspaceId: (row.workspace_id as string | null) ?? null,
        actorUserId: (row.actor_user_id as string | null) ?? (row.actor_id as string | null) ?? null,
        action: String(row.action),
        entityType: (row.entity_type as string | null) ?? (row.resource_type as string | null) ?? null,
        entityId: (row.entity_id as string | null) ?? (row.resource_id as string | null) ?? null,
        payload: ((row.payload ?? row.metadata ?? {}) as Record<string, unknown>),
        createdAt: String(row.created_at),
      }));
    }

    return this.auditEvents
      .filter(
        (e) =>
          (!opts.workspaceId || e.workspaceId === opts.workspaceId) &&
          (!opts.action || e.action === opts.action),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(offset, offset + limit)
      .map((e): AuditEventItem => ({
        id: e.id,
        workspaceId: e.workspaceId ?? null,
        actorUserId: e.actorId ?? null,
        action: e.action,
        entityType: e.resourceType ?? null,
        entityId: e.resourceId ?? null,
        payload: (e.metadata ?? {}) as Record<string, unknown>,
        createdAt: e.createdAt,
      }));
  }

  async recordAuditEvent(event: AuditEvent): Promise<AuditEvent> {
    this.auditEvents.push(event);
    this.enqueue("upsert", "audit_event", event.id, event as unknown as Record<string, unknown>);
    return event;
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
