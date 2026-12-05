import { createClient, type AuthChangeEvent, type SupabaseClient } from "@supabase/supabase-js";
import type { SessionUser } from "./appState";
import type { AppStore } from "./store";
import { getStoredWorkspace, purgeWorkspaceLocalStorage } from "./workspaceStorage";
import { LEGAL_CONFIG } from "./legalConfig";
import type {
  CalendarEntry,
  Contact,
  ContentItem,
  Lead,
  MaturitySnapshot,
  RedactionRule,
  StoryBankItem,
  Workspace,
  KeywordProfile,
  BillingRequest,
  MediaItem,
  PostMedia,
  ReferenceDocument,
  PostEngagement,
  CreditTransaction,
  Subscription,
  AuditEvent,
  WorkspaceEvidence,
  ProfileAudit,
  Profile,
  WorkspaceInvitation,
  WorkspaceRole,
} from "@ghost/domain";
import {
  DEFAULT_AI_QUOTA_MONTHLY_TOKENS,
  DEFAULT_PROFILE_SNAPSHOT,
  DEFAULT_VOICE_CONFIG,
  ProfileSnapshotSchema,
  VoiceConfigSchema,
} from "@ghost/domain";

/**
 * Autenticação (RF-01): nada é mostrado sem sessão.
 *
 * Quando `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` estiverem definidos,
 * usa Supabase Auth real (signInWithPassword / signUp).
 *
 * Sem cloud configurada, o modo demo só é ativado se `VITE_DEMO_MODE === "true"`
 * (dev/E2E offline — Playwright força esta variável). Sem cloud E sem o flag
 * demo explícito, o login é recusado com erro (AA-02 da auditoria): o modo
 * demo nunca deve ser o fallback silencioso de um build de produção.
 */

const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";

export interface AuthResult {
  user: SessionUser | null;
  error: string | null;
}

function supabaseConfig(): { url: string; anonKey: string } | null {
  const url = import.meta.env?.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !anonKey) return null; // ausentes → modo demo/E2E (AA-02)
  const cleanUrl = url.trim();
  const cleanAnonKey = anonKey.trim();
  if (!cleanUrl || !cleanAnonKey) return null; // vazias após trim
  // Valor presente mas inválido → erro explícito que nomeia a variável
  // (ex.: valor colado no painel com '=' ou espaço — "Invalid supabaseUrl"
  // genérico do supabase-js não diz qual var está mal).
  if (!/^https:\/\/.+/.test(cleanUrl)) {
    throw new Error(
      `VITE_SUPABASE_URL invalida: comeca por "${cleanUrl.slice(0, 12)}" — espera-se https://... (valor colado com '=' ou espaco no painel?)`,
    );
  }
  return { url: cleanUrl, anonKey: cleanAnonKey };
}

function hasSupabaseConfig(): boolean {
  return Boolean(supabaseConfig());
}

/**
 * Cliente Supabase singleton. A sessão do supabase-js é guardada pelo próprio
 * pacote em localStorage (chave `sb-...-auth-token`), por isso entre arranques
 * da app `getSession()` consegue restaurar a sessão sem novo login.
 */
let client: SupabaseClient | null = null;

function getClient(): SupabaseClient | null {
  const config = supabaseConfig();
  if (!config) return null;
  if (!client) client = createClient(config.url, config.anonKey);
  return client;
}

/** Modo demo exige flag explícito (AA-02): VITE_DEMO_MODE === "true". */
function demoModeEnabled(): boolean {
  return import.meta.env?.VITE_DEMO_MODE === "true";
}

interface SupabaseUserLike {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
  identities?: Array<{ provider: string; identity_data?: Record<string, unknown> }>;
}

export function sessionUserFrom(
  user: SupabaseUserLike | string,
  rawEmail?: string,
  accessToken?: string,
): SessionUser {
  if (typeof user === "string") {
    return { id: user, email: rawEmail ?? "", demo: false, accessToken, provider: "email" };
  }

  const email = user.email ?? rawEmail ?? "";
  const meta = user.user_metadata ?? {};
  const name =
    (meta.full_name as string) ||
    (meta.name as string) ||
    (meta.given_name && meta.family_name ? `${meta.given_name} ${meta.family_name}` : undefined);
  const avatarUrl = (meta.avatar_url as string) || (meta.picture as string) || undefined;

  const isLinkedIn =
    user.app_metadata?.provider === "linkedin_oidc" ||
    user.app_metadata?.provider === "linkedin" ||
    user.identities?.some((i) => i.provider === "linkedin_oidc" || i.provider === "linkedin");

  const linkedinId =
    (meta.sub as string) ||
    (user.identities?.find((i) => i.provider === "linkedin_oidc" || i.provider === "linkedin")?.identity_data?.sub as string) ||
    undefined;

  return {
    id: user.id,
    email,
    demo: false,
    accessToken,
    name,
    avatarUrl,
    linkedinId,
    provider: isLinkedIn ? "linkedin" : "email",
  };
}

/** Inicia sessão (Supabase Auth quando configurado; demo local caso contrário). */
export async function signIn(email: string, password: string): Promise<AuthResult> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password) {
    return { user: null, error: "Indica email e password." };
  }

  const config = supabaseConfig();
  if (!config) {
    if (!demoModeEnabled()) {
      return {
        user: null,
        error: "Sem Supabase configurado e modo demo desativado (VITE_DEMO_MODE=true).",
      };
    }
    return {
      user: { id: DEMO_USER_ID, email: normalized, demo: true, provider: "email" },
      error: null,
    };
  }

  // H4/CLIENT-01: usar o singleton. Instâncias extra de createClient emitiam
  // eventos de auth próprios (BroadcastChannel/storage sync) que o AppShell
  // interpretava como "login" — um dos gatilhos do salto para o dashboard.
  const c = getClient();
  if (!c) return { user: null, error: "Cliente Supabase indisponível." };
  const { data, error } = await c.auth.signInWithPassword({
    email: normalized,
    password,
  });
  if (error || !data.user) {
    return { user: null, error: error?.message ?? "Falha na autenticação." };
  }
  return {
    user: sessionUserFrom(data.user, data.user.email ?? normalized, data.session?.access_token),
    error: null,
  };
}

/** Inicia sessão com LinkedIn OAuth (OIDC com escopos openid, profile, email, w_member_social). */
export async function signInWithLinkedIn(): Promise<AuthResult> {
  const config = supabaseConfig();
  if (!config) {
    if (!demoModeEnabled()) {
      return {
        user: null,
        error: "Sem Supabase configurado e modo demo desativado (VITE_DEMO_MODE=true).",
      };
    }
    // Identidade neutra em modo demonstração local (sem dados fictícios nem foto externa)
    return {
      user: {
        id: DEMO_USER_ID,
        email: "demo@ghostprofile.local",
        demo: true,
        name: "Utilizador Demo",
        avatarUrl: undefined,
        linkedinId: "urn:li:person:demo_local",
        provider: "linkedin",
      },
      error: null,
    };
  }

  // CLIENT-02: só o singleton. O `?? createClient(...)` que aqui estava era um
  // segundo ponto de instanciação — nunca alcançável com config válida, mas a
  // existir bastava uma alteração em `getClient` para passar a criar um
  // GoTrueClient paralelo sobre a mesma chave de sessão.
  const c = getClient();
  if (!c) return { user: null, error: "Cliente Supabase indisponível." };

  // O redirectTo deve apontar para a raiz da app — o supabase-js apanha
  // automaticamente o fragmento (#access_token=...) ou o ?code= ao voltar.
  const redirectTo = typeof window !== "undefined"
    ? `${window.location.origin}${window.location.pathname}`
    : undefined;

  const { error } = await c.auth.signInWithOAuth({
    provider: "linkedin_oidc",
    options: {
      redirectTo,
      scopes: "openid profile email w_member_social",
    },
  });

  if (error) {
    // Não há fallback: o provider 'linkedin' (v1) usa scopes r_liteprofile/r_emailaddress que a
    // LinkedIn descontinuou. O único caminho suportado é 'linkedin_oidc' com OpenID Connect.
    // Se chegar aqui, o projeto Supabase não tem o provider LinkedIn OIDC ativo.
    return {
      user: null,
      error: `LinkedIn OAuth não configurado no Supabase: ${error.message}. Ativa o provider "Sign In with LinkedIn using OpenID Connect" em Authentication → Providers no dashboard do Supabase.`,
    };
  }

  // O browser está a ser redirecionado para o LinkedIn — retornamos null.
  // O App.tsx apanha o SIGNED_IN via subscribeAuth quando o Supabase
  // processa o redirect de retorno (ver handleOAuthCallback).
  return { user: null, error: null };
}

/**
 * Deve ser chamado uma vez no arranque da app (antes do restoreSession).
 * O supabase-js v2 processa automaticamente o fragmento de URL (#access_token=…)
 * que o LinkedIn/Supabase anexa no redirect de retorno.
 * Devolve o utilizador SE (e só se) acabámos de completar um fluxo OAuth —
 * nunca para uma sessão comum. Uma sessão já existente é trabalho do
 * `restoreSession()`: tratar qualquer arranque como "retorno OAuth" fazia
 * cada F5 navegar para o dashboard e perder o ecrã do utilizador
 * (regressão provada por App.authEvents.test.tsx).
 */
export async function handleOAuthCallback(): Promise<SessionUser | null> {
  const c = getClient();
  if (!c) return null;
  // Só há retorno OAuth se o URL traz os marcadores do redirect:
  // implícito (#access_token=…) ou PKCE (?code=…).
  if (typeof window !== "undefined") {
    const hasOAuthMarkers =
      /(^|[#&?])access_token=/.test(window.location.hash) ||
      /[?&]code=/.test(window.location.search);
    if (!hasOAuthMarkers) return null;
  }
  // O supabase-js v2 processa o hash/query automaticamente quando se cria o
  // cliente. Basta ler a sessão — se há tokens no URL, já foram consumidos.
  const { data } = await c.auth.getSession();
  const session = data.session;
  if (!session?.user) return null;
  // Limpa o hash e os parâmetros PKCE (code/state) da URL sem recarregar a página
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const hadOAuthQuery = params.has("code") || params.has("state");
    params.delete("code");
    params.delete("state");
    if (window.location.hash || hadOAuthQuery) {
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
      window.history.replaceState(null, "", nextUrl);
    }
  }
  return sessionUserFrom(session.user, session.user.email ?? "", session.access_token);
}

/**
 * Regista um utilizador (apenas cloud). Usado pelo E2E para criar a conta de
 * teste; em modo demo devolve erro (sem cloud não faz sentido registar).
 */
export async function signUp(
  email: string,
  password: string,
  metadata?: Record<string, unknown>,
): Promise<AuthResult> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password) {
    return { user: null, error: "Indica email e password." };
  }

  const config = supabaseConfig();
  if (!config) {
    return { user: null, error: "Sem Supabase configurado — não é possível registar." };
  }

  // H4/CLIENT-01: singleton partilhado (ver signIn).
  const c = getClient();
  if (!c) return { user: null, error: "Cliente Supabase indisponível." };
  const { data, error } = await c.auth.signUp({
    email: normalized,
    password,
    options: {
      data: {
        terms_accepted_at: new Date().toISOString(),
        terms_version: LEGAL_CONFIG.version,
        ...(metadata ?? {}),
      },
    },
  });
  if (error) {
    // O utilizador pode já existir — sinaliza para o chamador tentar login.
    if (/already registered|user already/i.test(error.message)) {
      return { user: null, error: "already_registered" };
    }
    return { user: null, error: error.message };
  }
  if (!data.user) {
    return { user: null, error: "Confirmação de email pendente — verifica a caixa de correio." };
  }
  return {
    user: sessionUserFrom(data.user, data.user.email ?? normalized, data.session?.access_token),
    error: null,
  };
}

export async function signOut(): Promise<void> {
  const c = getClient();
  if (c) {
    await c.auth.signOut();
  }
  // Demo: a sessão vive no appState; nada a limpar no servidor.
}

// ---------------------------------------------------------------------------
// Restauro de sessão e carregamento de workspace da cloud
// ---------------------------------------------------------------------------

/**
 * Restaura a sessão Supabase guardada em localStorage (pelo supabase-js).
 * Devolve o utilizador se houver sessão válida; null em modo demo ou sem sessão.
 */
export async function restoreSession(): Promise<SessionUser | null> {
  const c = getClient();
  if (!c) return null;
  const { data } = await c.auth.getSession();
  const session = data.session;
  if (!session?.user) return null;
  return sessionUserFrom(session.user, session.user.email ?? "", session.access_token);
}

/**
 * Subscrição a mudanças de estado de autenticação (login/logout/refresh).
 * O **tipo de evento é propagado** — os consumidores têm de distinguir
 * `SIGNED_IN` genuíno de `TOKEN_REFRESHED`/`INITIAL_SESSION`; chamar tudo
 * "login" provocava navegação para o dashboard a cada renovação de token.
 * Devolve uma função de cleanup para cancelar a subscrição.
 */
export function subscribeAuth(
  onChange: (event: AuthChangeEvent, user: SessionUser | null) => void,
): () => void {
  const c = getClient();
  if (!c) return () => { };
  const { data } = c.auth.onAuthStateChange((event, session) => {
    onChange(event, session?.user ? sessionUserFrom(session.user, session.user.email ?? "", session.access_token) : null);
  });
  return () => data.subscription.unsubscribe();
}

/**
 * PLANO E — mapeia uma linha de `workspaces` (snake_case, JSONB de
 * `voice`/`profile` possivelmente ausente ou corrompido) para o `Workspace`
 * do domínio. Tolerante por razão: uma coluna JSONB inválida não pode impedir
 * o utilizador de entrar — cai-se para o valor por omissão do domínio.
 *
 * Extraído de `fetchWorkspaceFromCloud` para ser reutilizado por
 * `listAllWorkspaces` (visão cross-workspace do platform admin), mantendo uma
 * só fonte de verdade para a tolerância de voz/profile.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapWorkspaceRowToDomain(row: any, context = "workspace"): Workspace {
  const hasVoice = row.voice != null;
  const hasProfile = row.profile != null;
  const voice = hasVoice ? VoiceConfigSchema.safeParse(row.voice) : null;
  const profile = hasProfile ? ProfileSnapshotSchema.safeParse(row.profile) : null;
  if ((hasVoice && !voice?.success) || (hasProfile && !profile?.success)) {
    console.warn(
      `[auth] voice/profile malformados no ${context} ${row.id.slice(0, 8)}… — usados os valores por omissão`,
      {
        voiceIssues: voice && !voice.success ? voice.error.issues : undefined,
        profileIssues: profile && !profile.success ? profile.error.issues : undefined,
      },
    );
  }
  return {
    id: row.id,
    name: row.name,
    persona: row.persona as Workspace["persona"],
    voice: voice?.success ? voice.data : { ...DEFAULT_VOICE_CONFIG },
    profile: profile?.success ? profile.data : { ...DEFAULT_PROFILE_SNAPSHOT },
    // DATA-02: ler a quota real da cloud; fallback ao default/0 cobre linhas
    // antigas criadas antes da migração 20260908000000_workspace_quota.
    aiQuotaMonthlyTokens: Number(row.ai_quota_monthly_tokens ?? DEFAULT_AI_QUOTA_MONTHLY_TOKENS),
    aiQuotaUsedTokens: Number(row.ai_quota_used_tokens ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Verifica se o utilizador autenticado está registado na tabela `platform_admins`.
 * Útil em F5/restauro ou quando o utilizador ainda não tem workspace associado.
 */
export async function checkIsPlatformAdmin(user: SessionUser): Promise<boolean> {
  const c = getClient();
  if (!c || user.demo) return false;

  try {
    const { data, error } = await c
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", user.id)
      .limit(1);
    if (error) {
      console.warn(`[auth] platform_admins query falhou (user ${user.id.slice(0, 8)}…): ${error.message}`);
      return false;
    }
    return Boolean(data && data.length > 0);
  } catch (e) {
    console.warn(`[auth] exceção ao validar platform_admins (user ${user.id.slice(0, 8)}…):`, e);
    return false;
  }
}

export interface UserWorkspaceMembership {
  workspace: Workspace;
  role: WorkspaceRole;
  welcomedAt: string | null;
}

const WORKSPACE_SELECT_COLUMNS =
  "id, name, persona, voice, profile, created_at, updated_at, ai_quota_monthly_tokens, ai_quota_used_tokens";

/**
 * Carrega TODOS os workspaces em que o utilizador é membro (sem `.limit(1)`),
 * permitindo alternar de espaço de trabalho em agências/ghostwriters (Fase 2 — P2).
 */
export async function fetchUserWorkspacesFromCloud(
  user: SessionUser,
): Promise<{ workspaces: UserWorkspaceMembership[]; isPlatformAdmin: boolean }> {
  const c = getClient();
  if (!c || user.demo) return { workspaces: [], isPlatformAdmin: false };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const membersQuery: any = c
    .from("workspace_members")
    .select("workspace_id, role, welcomed_at, created_at")
    .eq("user_id", user.id);
  const { data: members, error: mErr } =
    typeof membersQuery?.order === "function"
      ? await membersQuery.order("created_at", { ascending: true }).limit(50)
      : await membersQuery.limit(50);
  if (mErr) {
    console.warn(`[auth] workspace_members query falhou (user ${user.id.slice(0, 8)}…): ${mErr.message}`);
    return { workspaces: [], isPlatformAdmin: false };
  }

  const { data: padmins } = await c
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", user.id)
    .limit(1);
  const isPlatformAdmin = Boolean(padmins && padmins.length > 0);

  if (!members || members.length === 0) {
    return { workspaces: [], isPlatformAdmin };
  }

  const workspaceIds: string[] = Array.isArray(members)
    ? members.map((m: { workspace_id?: unknown }) => String(m.workspace_id ?? "")).filter(Boolean)
    : [];
  if (workspaceIds.length === 0) {
    return { workspaces: [], isPlatformAdmin };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wsQuery: any = c.from("workspaces").select(WORKSPACE_SELECT_COLUMNS);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let wsRows: any[] | null = null;
  let wErr: { message: string } | null = null;
  if (typeof wsQuery?.in === "function") {
    const res = await wsQuery.in("id", workspaceIds);
    wsRows = res.data;
    wErr = res.error;
  } else {
    const collected: unknown[] = [];
    for (const id of workspaceIds) {
      const res = await c.from("workspaces").select(WORKSPACE_SELECT_COLUMNS).eq("id", id).limit(1);
      if (res.error) {
        wErr = res.error;
        break;
      }
      if (Array.isArray(res.data)) collected.push(...res.data);
    }
    wsRows = collected;
  }
  if (wErr || !wsRows) {
    console.warn(`[auth] leitura dos workspaces falhou: ${wErr?.message ?? "sem resposta"}`);
    return { workspaces: [], isPlatformAdmin };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const byId = new Map<string, any>();
  for (const row of wsRows) {
    byId.set(String(row.id), row);
  }

  const workspaces: UserWorkspaceMembership[] = [];
  for (const m of members) {
    const wsId = String(m.workspace_id ?? "");
    const row = byId.get(wsId);
    if (!row) continue;
    workspaces.push({
      workspace: mapWorkspaceRowToDomain(row),
      role: (m.role ?? "member") as WorkspaceRole,
      welcomedAt: (m.welcomed_at as string | null) ?? null,
    });
  }

  return { workspaces, isPlatformAdmin };
}

/**
 * Carrega o workspace ativo do utilizador a partir da cloud (respeitando `preferredWorkspaceId`
 * ou o último workspace usado localmente) e devolve também a lista completa de workspaces.
 */
export async function fetchWorkspaceFromCloud(
  user: SessionUser,
  preferredWorkspaceId?: string,
): Promise<{
  workspace: Workspace;
  role: WorkspaceRole;
  isPlatformAdmin: boolean;
  welcomedAt: string | null;
  workspaces?: UserWorkspaceMembership[];
} | null> {
  const { workspaces, isPlatformAdmin } = await fetchUserWorkspacesFromCloud(user);
  if (workspaces.length === 0) return null;

  const storedId = preferredWorkspaceId ?? getStoredWorkspace()?.id;
  const active =
    (storedId ? workspaces.find((item) => item.workspace.id === storedId) : undefined) ??
    workspaces[0]!;

  return {
    workspace: active.workspace,
    role: active.role,
    isPlatformAdmin,
    welcomedAt: active.welcomedAt,
    workspaces,
  };
}

export interface HydrationResult {
  success: boolean;
  counts: {
    stories: number;
    contents: number;
    calendar: number;
    leads: number;
    maturitySnapshots: number;
    contacts: number;
    redactionRules: number;
    keywordProfiles: number;
    billingRequests: number;
    mediaItems: number;
    postMedia: number;
    referenceDocuments: number;
    postEngagements: number;
    creditTransactions: number;
    subscriptions: number;
    auditEvents: number;
    /** Fase 2: evidências citáveis (claim + número + fonte + data). */
    evidence: number;
    profileAudits: number;
    /** DATA-LOSS-01: o Profile do domínio (headline/about/experiência/CSV). */
    profiles: number;
  };
  errors: string[];
}

/**
 * Hidrata o MemoryStore com os dados existentes na cloud (Fase 3 & Fase 5 — WP-02).
 *
 * Busca em paralelo as entidades persistidas por workspace:
 * - story_bank_items
 * - content_items
 * - calendar_entries
 * - leads
 * - maturity_snapshots
 * - contacts
 * - redaction_rules
 * - keyword_profiles (F4: pull de palavras-chave)
 * - billing_requests
 * - media_items
 * - post_media (galeria/carrossel post↔media)
 * - reference_documents
 * - post_engagements
 * - credit_transactions
 * - subscriptions
 * - audit_events
 * - workspace_evidence (Fase 2: banco de evidências citáveis)
 *
 * Estratégia de resolução de conflitos:
 * A cloud é a fonte de verdade na inicialização e login. Registos com o mesmo ID
 * são atualizados com os valores vindos do Postgres, enquanto quaisquer dados locais
 * não colidentes são preservados.
 */
export async function hydrateFromCloud(workspaceId: string, store: AppStore): Promise<HydrationResult> {
  const c = getClient();
  const result: HydrationResult = {
    success: true,
    counts: {
      stories: 0,
      contents: 0,
      calendar: 0,
      leads: 0,
      maturitySnapshots: 0,
      contacts: 0,
      redactionRules: 0,
      keywordProfiles: 0,
      billingRequests: 0,
      mediaItems: 0,
      postMedia: 0,
      referenceDocuments: 0,
      postEngagements: 0,
      creditTransactions: 0,
      subscriptions: 0,
      auditEvents: 0,
      evidence: 0,
      profileAudits: 0,
      profiles: 0,
    },
    errors: [],
  };

  if (!c || !workspaceId) return result;

  const [
    storiesRes,
    contentsRes,
    calendarRes,
    leadsRes,
    maturityRes,
    contactsRes,
    redactionRes,
    keywordProfilesRes,
    billingRequestsRes,
    mediaItemsRes,
    referenceDocsRes,
    engagementsRes,
    creditTxRes,
    subscriptionsRes,
    auditEventsRes,
    postMediaRes,
    evidenceRes,
    profileAuditsRes,
    profilesRes,
  ] = await Promise.allSettled([
    c.from("story_bank_items").select("*").eq("workspace_id", workspaceId),
    c.from("content_items").select("*").eq("workspace_id", workspaceId),
    c.from("calendar_entries").select("*").eq("workspace_id", workspaceId),
    c.from("leads").select("*").eq("workspace_id", workspaceId),
    c.from("maturity_snapshots").select("*").eq("workspace_id", workspaceId),
    c.from("contacts").select("*").eq("workspace_id", workspaceId),
    c.from("redaction_rules").select("*").eq("workspace_id", workspaceId),
    c.from("keyword_profiles").select("*").eq("workspace_id", workspaceId),
    c.from("billing_requests").select("*").eq("workspace_id", workspaceId),
    c.from("media_items").select("*").eq("workspace_id", workspaceId),
    c.from("reference_documents").select("*").eq("workspace_id", workspaceId),
    c.from("post_engagements").select("*").eq("workspace_id", workspaceId),
    c.from("credit_transactions").select("*").eq("workspace_id", workspaceId),
    c.from("subscriptions").select("*").eq("workspace_id", workspaceId),
    c.from("audit_events").select("*").eq("workspace_id", workspaceId),
    c.from("post_media").select("*").eq("workspace_id", workspaceId),
    // Fase 2: banco de evidências. É a fonte de verdade dos números que o
    // conteúdo pode afirmar — o ai-gateway lê-o server-side e o gate recusa
    // qualquer número citado que não conste daqui.
    c.from("workspace_evidence").select("*").eq("workspace_id", workspaceId),
    c.from("profile_audits").select("*").eq("workspace_id", workspaceId),
    // DATA-LOSS-01: o Profile do domínio nunca fazia parte deste pull, porque
    // nunca fazia parte do push (ver saveProfile em store.ts). É 1:1 com o
    // workspace, mas o select continua por workspace_id como as restantes
    // entidades — a unicidade é garantida pela unique constraint da tabela,
    // não por esta query assumir "no máximo uma linha".
    c.from("profiles").select("*").eq("workspace_id", workspaceId),
  ]);

  // 1. Stories
  if (storiesRes.status === "fulfilled" && !storiesRes.value.error && storiesRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: StoryBankItem[] = storiesRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      title: row.title,
      context: row.context,
      fact: row.fact,
      number: row.number ?? undefined,
      categories: row.categories ?? [],
      reuseCount: Number(row.reuse_count ?? 0),
      lastUsedAt: row.last_used_at ?? null,
      sensitive: Boolean(row.sensitive),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateStories(items);
    result.counts.stories = items.length;
  } else if (storiesRes.status === "fulfilled" && storiesRes.value.error) {
    result.errors.push(`stories: ${storiesRes.value.error.message}`);
  }

  // 2. Content Items
  if (contentsRes.status === "fulfilled" && !contentsRes.value.error && contentsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: ContentItem[] = contentsRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      type: row.type ?? "post",
      status: row.status ?? "draft",
      topic: row.topic,
      structure: row.structure ?? undefined,
      body: row.body ?? "",
      hashtags: row.hashtags ?? [],
      cta: row.cta ?? undefined,
      keywordsUsed: row.keywords_used ?? [],
      storyBankItemId: row.story_bank_item_id ?? null,
      source: row.source ?? "ai_generated",
      aiRunId: row.ai_run_id ?? null,
      lastGateResultId: row.last_gate_result_id ?? null,
      scheduledFor: row.scheduled_for ?? null,
      publishedAt: row.published_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateContents(items);
    result.counts.contents = items.length;
  } else if (contentsRes.status === "fulfilled" && contentsRes.value.error) {
    result.errors.push(`contents: ${contentsRes.value.error.message}`);
  }

  // 3. Calendar Entries
  if (calendarRes.status === "fulfilled" && !calendarRes.value.error && calendarRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: CalendarEntry[] = calendarRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      scheduledFor: row.scheduled_for,
      weekKey: row.week_key,
      topic: row.topic ?? null,
      status: row.status ?? "draft",
      contentItemId: row.content_item_id ?? null,
      publishedAt: row.published_at ?? null,
      publishError: row.publish_error ?? null,
      publishClaimId: row.publish_claim_id ?? null,
      publishClaimedAt: row.publish_claimed_at ?? null,
      publishAttemptCount: row.publish_attempt_count ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateCalendar(items);
    result.counts.calendar = items.length;
  } else if (calendarRes.status === "fulfilled" && calendarRes.value.error) {
    result.errors.push(`calendar: ${calendarRes.value.error.message}`);
  }

  // 4. Leads
  if (leadsRes.status === "fulfilled" && !leadsRes.value.error && leadsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: Lead[] = leadsRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      contactId: row.contact_id ?? null,
      name: row.name,
      email: row.email ?? undefined,
      linkedinUrl: row.linkedin_url ?? undefined,
      company: row.company ?? undefined,
      position: row.position ?? undefined,
      status: row.status ?? "new",
      tier: Number(row.tier ?? 2) as Lead["tier"],
      source: row.source ?? "manual",
      notes: row.notes ?? undefined,
      lastContactAt: row.last_contact_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateLeads(items);
    result.counts.leads = items.length;
  } else if (leadsRes.status === "fulfilled" && leadsRes.value.error) {
    result.errors.push(`leads: ${leadsRes.value.error.message}`);
  }

  // 5. Maturity Snapshots
  if (maturityRes.status === "fulfilled" && !maturityRes.value.error && maturityRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: MaturitySnapshot[] = maturityRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      level: row.level,
      checks: (row.checks_json ?? []) as MaturitySnapshot["checks"],
      maturityVersion: row.maturity_version ?? "0.2.0",
      selfReportedSSI:
        row.self_reported_ssi !== null && row.self_reported_ssi !== undefined ? Number(row.self_reported_ssi) : null,
      selfNominationSubmitted: Boolean(row.self_nomination_submitted),
      computedAt: row.computed_at ?? row.created_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateMaturitySnapshots(items);
    result.counts.maturitySnapshots = items.length;
  } else if (maturityRes.status === "fulfilled" && maturityRes.value.error) {
    result.errors.push(`maturity: ${maturityRes.value.error.message}`);
  }

  // 6. Contacts (CRM)
  if (contactsRes.status === "fulfilled" && !contactsRes.value.error && contactsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: Contact[] = contactsRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      name: row.name,
      company: row.company ?? undefined,
      role: row.role ?? undefined,
      linkedinUrl: row.linkedin_url ?? undefined,
      email: row.email ?? undefined,
      tags: row.tags ?? [],
      priority: row.priority ?? "medium",
      tier: row.tier ?? 2,
      connectionPhase: row.connection_phase ?? "observing",
      lastDMAt: row.last_dm_at ?? null,
      commentActivityStartedAt: row.comment_activity_started_at ?? null,
      linkedinSsiRelevance:
        row.linkedin_ssi_relevance !== null && row.linkedin_ssi_relevance !== undefined
          ? Number(row.linkedin_ssi_relevance)
          : undefined,
      notes: row.notes ?? undefined,
      lastInteractionAt: row.last_interaction_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateContacts(items);
    result.counts.contacts = items.length;
  } else if (contactsRes.status === "fulfilled" && contactsRes.value.error) {
    result.errors.push(`contacts: ${contactsRes.value.error.message}`);
  }

  // 7. Redaction Rules
  if (redactionRes.status === "fulfilled" && !redactionRes.value.error && redactionRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: RedactionRule[] = redactionRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      forbiddenTerm: row.forbidden_term,
      substituteTerm: row.substitute_term,
      isActive: Boolean(row.is_active ?? true),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateRedactionRules(items);
    result.counts.redactionRules = items.length;
  } else if (redactionRes.status === "fulfilled" && redactionRes.value.error) {
    result.errors.push(`redaction_rules: ${redactionRes.value.error.message}`);
  }

  // 8. Keyword Profiles (F4 / WP-02)
  if (keywordProfilesRes.status === "fulfilled" && !keywordProfilesRes.value.error && keywordProfilesRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: KeywordProfile[] = keywordProfilesRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      priorityKeywords: row.priority_keywords ?? [],
      differentiationKeywords: row.differentiation_keywords ?? [],
      preset: row.preset ?? undefined,
      isActive: Boolean(row.is_active ?? true),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateKeywordProfiles(items);
    result.counts.keywordProfiles = items.length;
  } else if (keywordProfilesRes.status === "fulfilled" && keywordProfilesRes.value.error) {
    result.errors.push(`keyword_profiles: ${keywordProfilesRes.value.error.message}`);
  }

  // 9. Billing Requests (WP-02)
  if (billingRequestsRes.status === "fulfilled" && !billingRequestsRes.value.error && billingRequestsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: BillingRequest[] = billingRequestsRes.value.data.map((row: any) => ({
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
    }));
    store.hydrateBillingRequests(items);
    result.counts.billingRequests = items.length;
  } else if (billingRequestsRes.status === "fulfilled" && billingRequestsRes.value.error) {
    result.errors.push(`billing_requests: ${billingRequestsRes.value.error.message}`);
  }

  // 10. Media Items (WP-02)
  if (mediaItemsRes.status === "fulfilled" && !mediaItemsRes.value.error && mediaItemsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: MediaItem[] = mediaItemsRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      kind: row.kind ?? "other",
      mime: row.mime,
      originalName: row.original_name,
      size: Number(row.size ?? 0),
      localPath: row.local_path,
      remoteUrl: row.remote_url ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateMediaItems(items);
    result.counts.mediaItems = items.length;
  } else if (mediaItemsRes.status === "fulfilled" && mediaItemsRes.value.error) {
    result.errors.push(`media_items: ${mediaItemsRes.value.error.message}`);
  }

  // 10b. Post ↔ Media (galeria/carrossel)
  if (postMediaRes.status === "fulfilled" && !postMediaRes.value.error && postMediaRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: PostMedia[] = postMediaRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      postId: row.post_id,
      mediaId: row.media_id,
      position: Number(row.position ?? 0),
      segmentIndex:
        row.segment_index !== null && row.segment_index !== undefined
          ? Number(row.segment_index)
          : undefined,
      altText: row.alt_text ?? null,
      width: row.width !== null && row.width !== undefined ? Number(row.width) : null,
      height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
      storageProvider:
        row.storage_provider === "r2" || row.storage_provider === "supabase"
          ? row.storage_provider
          : undefined,
      storageKey: row.storage_key ?? null,
      coverStorageKey: row.cover_storage_key ?? null,
      videoMetaJson:
        row.video_meta_json && typeof row.video_meta_json === "object"
          ? (row.video_meta_json as Record<string, unknown>)
          : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydratePostMedia(items);
    result.counts.postMedia = items.length;
  } else if (postMediaRes.status === "fulfilled" && postMediaRes.value.error) {
    result.errors.push(`post_media: ${postMediaRes.value.error.message}`);
  }

  // 10c. Banco de evidências (Fase 2). A coluna é `occurred_on` (o campo do
  // domínio chama-se `date`, porque `date` em SQL é um tipo e uma coluna com
  // esse nome é uma armadilha); a tradução é explícita aqui, não adivinhada.
  if (evidenceRes.status === "fulfilled" && !evidenceRes.value.error && evidenceRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: WorkspaceEvidence[] = evidenceRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      claim: row.claim,
      number: row.number ?? null,
      source: row.source,
      date: row.occurred_on,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateEvidence(items);
    result.counts.evidence = items.length;
  } else if (evidenceRes.status === "fulfilled" && evidenceRes.value.error) {
    result.errors.push(`workspace_evidence: ${evidenceRes.value.error.message}`);
  }

  // 11. Reference Documents (WP-02)
  if (referenceDocsRes.status === "fulfilled" && !referenceDocsRes.value.error && referenceDocsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: ReferenceDocument[] = referenceDocsRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      title: row.title,
      description: row.description ?? undefined,
      contentType: row.content_type ?? "industry",
      fileUrl: row.file_url,
      sizeBytes: Number(row.size_bytes ?? 0),
      isActive: Boolean(row.is_active ?? true),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateReferenceDocuments(items);
    result.counts.referenceDocuments = items.length;
  } else if (referenceDocsRes.status === "fulfilled" && referenceDocsRes.value.error) {
    result.errors.push(`reference_documents: ${referenceDocsRes.value.error.message}`);
  }

  // 12. Post Engagements (WP-02)
  if (engagementsRes.status === "fulfilled" && !engagementsRes.value.error && engagementsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: PostEngagement[] = engagementsRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      contentItemId: row.content_item_id,
      likes: Number(row.likes ?? 0),
      comments: Number(row.comments ?? 0),
      shares: Number(row.shares ?? 0),
      impressions: Number(row.impressions ?? 0),
      saves: Number(row.saves ?? 0),
      longComments: Number(row.long_comments ?? 0),
      repliedWithin90min: Boolean(row.replied_within_90min),
      recordedAt: row.recorded_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydratePostEngagements(items);
    result.counts.postEngagements = items.length;
  } else if (engagementsRes.status === "fulfilled" && engagementsRes.value.error) {
    result.errors.push(`post_engagements: ${engagementsRes.value.error.message}`);
  }

  // 13. Credit Transactions (WP-02)
  if (creditTxRes.status === "fulfilled" && !creditTxRes.value.error && creditTxRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: CreditTransaction[] = creditTxRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      userId: row.user_id ?? null,
      amount: Number(row.amount ?? 0),
      balanceAfter: Number(row.balance_after ?? 0),
      reason: row.reason,
      clientOperationId: row.client_operation_id ?? undefined,
      createdAt: row.created_at,
    }));
    store.hydrateCreditTransactions(items);
    result.counts.creditTransactions = items.length;
  } else if (creditTxRes.status === "fulfilled" && creditTxRes.value.error) {
    result.errors.push(`credit_transactions: ${creditTxRes.value.error.message}`);
  }

  // 14. Subscriptions (WP-02)
  if (subscriptionsRes.status === "fulfilled" && !subscriptionsRes.value.error && subscriptionsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: Subscription[] = subscriptionsRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      plan: row.plan ?? "free",
      status: row.status ?? "active",
      providerRef: row.provider_ref ?? null,
      currentPeriodStart: row.current_period_start ?? null,
      currentPeriodEnd: row.current_period_end ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateSubscriptions(items);
    result.counts.subscriptions = items.length;
  } else if (subscriptionsRes.status === "fulfilled" && subscriptionsRes.value.error) {
    result.errors.push(`subscriptions: ${subscriptionsRes.value.error.message}`);
  }

  // 15. Audit Events (WP-02)
  if (auditEventsRes.status === "fulfilled" && !auditEventsRes.value.error && auditEventsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: AuditEvent[] = auditEventsRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      actorId: row.actor_id ?? null,
      action: row.action,
      resourceType: row.resource_type ?? undefined,
      resourceId: row.resource_id ?? undefined,
      metadata: row.metadata ?? {},
      ipAddress: row.ip_address ?? undefined,
      userAgent: row.user_agent ?? undefined,
      createdAt: row.created_at,
    }));
    store.hydrateAuditEvents(items);
    result.counts.auditEvents = items.length;
  } else if (auditEventsRes.status === "fulfilled" && auditEventsRes.value.error) {
    result.errors.push(`audit_events: ${auditEventsRes.value.error.message}`);
  }

  // 16. Profile Audits
  if (profileAuditsRes.status === "fulfilled" && !profileAuditsRes.value.error && profileAuditsRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: ProfileAudit[] = profileAuditsRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      profileId: row.profile_id,
      status: row.status ?? "completed",
      completenessScore: Number(row.completeness_score ?? 0),
      strengths: Array.isArray(row.strengths) ? row.strengths : [],
      weaknesses: Array.isArray(row.weaknesses) ? row.weaknesses : [],
      opportunities: Array.isArray(row.opportunities) ? row.opportunities : [],
      recommendations: Array.isArray(row.recommendations) ? row.recommendations : [],
      aiRunId: row.ai_run_id ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateProfileAudits(items);
    result.counts.profileAudits = items.length;
  } else if (profileAuditsRes.status === "fulfilled" && profileAuditsRes.value.error) {
    result.errors.push(`profile_audits: ${profileAuditsRes.value.error.message}`);
  }

  // 17. Profile (DATA-LOSS-01) — headline/about/experiência/proveniência do
  // import. Uma linha no máximo, garantida pela unique constraint de
  // `profiles.workspace_id`; a leitura devolve um array como as restantes por
  // uniformidade, e só a primeira linha (se existir) é usada.
  if (profilesRes.status === "fulfilled" && !profilesRes.value.error && profilesRes.value.data) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: Profile[] = profilesRes.value.data.map((row: any) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      linkedinProfileUrl: row.linkedin_profile_url ?? undefined,
      fullName: row.full_name,
      headline: row.headline ?? undefined,
      summary: row.summary ?? undefined,
      industry: row.industry ?? undefined,
      location: row.location ?? undefined,
      experience: Array.isArray(row.experience) ? row.experience : [],
      skills: Array.isArray(row.skills) ? row.skills : [],
      languages: Array.isArray(row.languages) ? row.languages : [],
      photoUrl: row.photo_url ?? undefined,
      studioData:
        row.studio_data && typeof row.studio_data === "object" && !Array.isArray(row.studio_data)
          ? row.studio_data
          : undefined,
      profileDataSource: row.profile_data_source ?? undefined,
      profileImportedAt: row.profile_imported_at ?? undefined,
      rawImportedAt: row.raw_imported_at ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    store.hydrateProfiles(items);
    result.counts.profiles = items.length;
  } else if (profilesRes.status === "fulfilled" && profilesRes.value.error) {
    result.errors.push(`profiles: ${profilesRes.value.error.message}`);
  }

  if (result.errors.length > 0) {
    result.success = false;
  }

  return result;
}

/**
 * Relê a quota de IA do workspace na cloud e sincroniza o Zustand store (Fase 4).
 * Chamado após gerações com IA e ao abrir páginas de consumo (Settings, Billing).
 */
export async function refreshWorkspaceQuota(
  workspaceId: string,
): Promise<{ monthlyTokens: number; usedTokens: number } | null> {
  const c = getClient();
  if (!c) return null;

  try {
    const { data, error } = await c
      .from("workspaces")
      .select("ai_quota_monthly_tokens, ai_quota_used_tokens")
      .eq("id", workspaceId)
      .limit(1);

    if (error || !data || data.length === 0) return null;

    const row = data[0]!;
    const monthlyTokens = Number(row.ai_quota_monthly_tokens ?? DEFAULT_AI_QUOTA_MONTHLY_TOKENS);
    const usedTokens = Number(row.ai_quota_used_tokens ?? 0);

    const { useAppStore } = await import("./appState");
    const appStore = useAppStore.getState();
    const currentWs = appStore.workspace;
    if (currentWs && currentWs.id === workspaceId) {
      appStore.setWorkspace({
        ...currentWs,
        aiQuotaMonthlyTokens: monthlyTokens,
        aiQuotaUsedTokens: usedTokens,
      });
    }

    return { monthlyTokens, usedTokens };
  } catch {
    return null;
  }
}

/**
 * Marca o utilizador atual como já tendo visto o ecrã de boas-vindas do workspace.
 */
export async function markWorkspaceWelcomed(workspaceId: string): Promise<void> {
  const c = getClient();
  if (!c || !workspaceId) return;

  try {
    const { error } = await c.rpc("mark_welcomed", { p_workspace_id: workspaceId });
    if (error) {
      console.warn(
        `[auth] mark_welcomed falhou (workspace ${workspaceId.slice(0, 8)}…): ${error.message}`,
      );
    }
  } catch (e) {
    console.warn(
      `[auth] exceção ao chamar mark_welcomed (workspace ${workspaceId.slice(0, 8)}…):`,
      e,
    );
  }
}

/**
 * Lista convites pendentes endereçados ao e-mail do utilizador autenticado.
 * A RLS `workspace_invitations_select` filtra por `email = current_request_email()`.
 */
export async function fetchMyPendingInvitations(): Promise<WorkspaceInvitation[]> {
  const c = getClient();
  if (!c) return [];

  try {
    const { data, error } = await c
      .from("workspace_invitations")
      .select("id, workspace_id, email, role, status, invited_by, created_at, updated_at")
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error || !data) return [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return data.map((row: any) => ({
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      email: String(row.email),
      role: row.role === "admin" ? "admin" : "member",
      status: "pending" as const,
      invitedBy: String(row.invited_by ?? ""),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at ?? row.created_at),
    }));
  } catch {
    return [];
  }
}

/**
 * Aceita um convite pendente para o utilizador autenticado via RPC `accept_workspace_invitation`.
 */
export async function acceptWorkspaceInvitation(
  invitationId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const c = getClient();
  if (!c) {
    return { ok: false, error: "Sessão cloud necessária para aceitar o convite." };
  }

  const { error } = await c.rpc("accept_workspace_invitation", {
    p_invitation_id: invitationId,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

/**
 * Atualiza a palavra-passe do utilizador autenticado na Supabase Auth (Fase 2 — P2).
 */
export async function updateAccountPassword(
  newPassword: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (newPassword.length < 8) {
    return { ok: false, error: "A nova palavra-passe deve ter pelo menos 8 caracteres." };
  }
  if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
    return { ok: false, error: "Inclui pelo menos uma letra e um número na palavra-passe." };
  }

  const c = getClient();
  if (!c) {
    return { ok: false, error: "Alteração de palavra-passe indisponível em modo demonstração." };
  }

  const { error } = await c.auth.updateUser({ password: newPassword });
  if (error) {
    if (/same password/i.test(error.message)) {
      return { ok: false, error: "A nova palavra-passe tem de ser diferente da atual." };
    }
    if (/reauthentication/i.test(error.message)) {
      return {
        ok: false,
        error: "Por segurança, termina sessão e volta a entrar antes de alterar a palavra-passe.",
      };
    }
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

/**
 * Elimina um workspace na cloud via Edge Function `delete-workspace` (purga Storage `media`,
 * R2 e Cofre Vault preservando registos fiscais por 5 anos) com fallback à tabela apenas se a função
 * ainda não estiver publicada (HTTP 404).
 */
export async function deleteWorkspaceInCloud(
  workspaceId: string,
): Promise<{ ok: true; preservedFiscalRecords?: number } | { ok: false; error: string; fallbackToSupport?: boolean }> {
  const c = getClient();
  if (!c) {
    purgeWorkspaceLocalStorage(workspaceId);
    return { ok: true };
  }

  const { data: sessionData } = await c.auth.getSession();
  const token = sessionData.session?.access_token;

  if (token) {
    const fnRes = await c.functions.invoke("delete-workspace", {
      body: { workspaceId },
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!fnRes.error) {
      purgeWorkspaceLocalStorage(workspaceId);
      const data = fnRes.data as { preservedFiscalRecords?: number } | null;
      return { ok: true, preservedFiscalRecords: data?.preservedFiscalRecords };
    }

    const msg = fnRes.error.message || "";
    const status = (fnRes.error as { context?: { status?: number } }).context?.status;
    if (status !== 404 && !/404|not found/i.test(msg)) {
      const isPermissionOrSchema = /row-level security|permission denied|violates foreign key|policy|403/i.test(msg);
      return {
        ok: false,
        error: msg || "Não foi possível eliminar este workspace.",
        fallbackToSupport: isPermissionOrSchema,
      };
    }
  }

  const { error } = await c.from("workspaces").delete().eq("id", workspaceId);
  if (error) {
    const isPermissionOrSchema =
      /row-level security|permission denied|violates foreign key|policy/i.test(error.message);
    return {
      ok: false,
      error: error.message,
      fallbackToSupport: isPermissionOrSchema,
    };
  }
  purgeWorkspaceLocalStorage(workspaceId);
  return { ok: true };
}

/**
 * Submete um pedido formal de eliminação (Lei n.º 22/11 / RGPD) através da Edge Function `submit-support`
 * na categoria `privacidade` (usa `supabase.functions.invoke` garantindo `apikey` + JWT).
 */
export async function submitPrivacyErasureRequest(input: {
  userEmail: string;
  userName?: string;
  scope: "workspace" | "account";
  workspaceId?: string;
  workspaceName?: string;
}): Promise<{ ok: true; requestId?: string } | { ok: false; error: string }> {
  const config = supabaseConfig();
  const c = getClient();
  if (!config || !c) {
    return { ok: true };
  }

  const { data: sessionData } = await c.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    return { ok: false, error: "Sessão expirada. Volta a entrar antes de submeter o pedido." };
  }

  const scopeLabel =
    input.scope === "workspace"
      ? `Eliminação definitiva do workspace "${input.workspaceName ?? input.workspaceId ?? "-"}" (ID: ${input.workspaceId ?? "-"})`
      : `Eliminação completa da conta pessoal (${input.userEmail}) ao abrigo da Lei n.º 22/11 (Angola) e RGPD`;

  const { data, error } = await c.functions.invoke("submit-support", {
    body: {
      type: "privacidade",
      workspaceId: input.workspaceId ?? null,
      name: (input.userName?.trim() || input.userEmail).slice(0, 120),
      message: `[Pedido de Privacidade Self-Service]\nPedido: ${scopeLabel}\nUtilizador: ${input.userEmail}`,
    },
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (error) {
    let detailedError = error.message || "Falha ao registar pedido de privacidade.";
    try {
      const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } }).context;
      if (ctx?.json) {
        const parsed = await ctx.json();
        if (parsed?.error) detailedError = parsed.error;
      }
    } catch {
      // ignore parse fallback
    }
    return { ok: false, error: detailedError };
  }

  const requestId =
    data && typeof data === "object" && "requestId" in data
      ? String((data as { requestId?: unknown }).requestId ?? "")
      : undefined;

  return { ok: true, requestId: requestId || undefined };
}

export { hasSupabaseConfig, getClient as getSupabaseClient };

