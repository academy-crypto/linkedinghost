import { isBlockedInstanceHost } from "@ghost/publishers";
import { useAppStore } from "./appState";
import { getSupabaseClient } from "./authService";
import type {
  ChannelConnection,
  ChannelConnectionStatus,
  ChannelPlatform,
  ChannelTransport,
} from "./multichannelService";

export interface OAuthRequestOptions {
  accessToken?: string;
  fetchImpl?: typeof fetch;
}

export interface ZernioRemoteAccount {
  accountId: string;
  channel: string;
  handle: string;
  displayName: string;
  profileId?: string | null;
  alreadyImported?: boolean;
}

export interface ZernioAccountsResponse {
  hasKey: boolean;
  accounts: ZernioRemoteAccount[];
}

export interface StartOAuthOptions extends OAuthRequestOptions {
  workspaceId?: string;
  returnTo?: string;
}

export interface OpenOAuthUrlOptions {
  target?: "assign" | "popup";
  windowName?: string;
  windowFeatures?: string;
}

export class ChannelOAuthError extends Error {
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, details?: { status?: number; code?: string }) {
    super(message);
    this.name = "ChannelOAuthError";
    this.status = details?.status;
    this.code = details?.code;
  }
}

const VALID_PLATFORMS = new Set<ChannelPlatform>([
  "linkedin",
  "x",
  "threads",
  "bluesky",
  "mastodon",
]);

function getRawDeliveryWorkerUrl(): string {
  const raw = import.meta.env?.VITE_DELIVERY_WORKER_URL as string | undefined;
  return typeof raw === "string" ? raw.trim() : "";
}

/**
 * Normaliza e valida `VITE_DELIVERY_WORKER_URL`. Devolve `null` se não estiver
 * configurado ou se for inválido.
 */
export function getDeliveryWorkerUrl(): string | null {
  const raw = getRawDeliveryWorkerUrl();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * Indica se o Delivery Worker está configurado no ambiente atual.
 */
export function isDeliveryWorkerConfigured(): boolean {
  return getDeliveryWorkerUrl() !== null;
}

/**
 * Resolve o accessToken da sessão autenticada atual (ou do override fornecido).
 * Devolve `null` em modo demo ou sem sessão.
 */
export async function resolveOAuthAccessToken(explicitToken?: string): Promise<string | null> {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }

  const user = useAppStore.getState().user;
  if (user?.demo) return null;
  if (user?.accessToken && user.accessToken.trim()) {
    return user.accessToken.trim();
  }

  const supabase = getSupabaseClient();
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

function defaultReturnTo(): string {
  if (typeof window === "undefined" || !window.location) return "";
  return `${window.location.origin}${window.location.pathname}`;
}

function normalizeMastodonInstanceUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new ChannelOAuthError("Indica o URL da instância Mastodon (ex.: https://mastodon.social).", {
      code: "invalid_instance",
    });
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new ChannelOAuthError("URL de instância Mastodon inválida.", {
      code: "invalid_instance",
    });
  }
  if (parsed.protocol !== "https:") {
    throw new ChannelOAuthError("A instância Mastodon tem de usar HTTPS.", {
      code: "invalid_instance",
    });
  }
  if (isBlockedInstanceHost(parsed.hostname)) {
    throw new ChannelOAuthError("Host de instância não permitido.", {
      code: "invalid_instance",
    });
  }
  return parsed.origin;
}

function normalizeChannelPlatform(raw: unknown): ChannelPlatform {
  if (typeof raw === "string" && VALID_PLATFORMS.has(raw as ChannelPlatform)) {
    return raw as ChannelPlatform;
  }
  return "linkedin";
}

function normalizeChannelTransport(raw: unknown): ChannelTransport {
  return raw === "zernio" ? "zernio" : "direct";
}

function normalizeChannelStatus(raw: unknown): ChannelConnectionStatus {
  switch (raw) {
    case "connected":
    case "revoked":
    case "expired":
    case "error":
    case "pending":
      return raw;
    default:
      return "pending";
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalizeConnection(raw: any): ChannelConnection {
  const now = new Date().toISOString();
  const metaRaw = raw?.metaJson ?? raw?.meta_json;
  return {
    id: String(raw?.id ?? ""),
    workspaceId: String(raw?.workspaceId ?? raw?.workspace_id ?? ""),
    provider: normalizeChannelPlatform(raw?.provider),
    status: normalizeChannelStatus(raw?.status),
    transport: normalizeChannelTransport(raw?.transport),
    handle: raw?.handle ?? null,
    displayName: raw?.displayName ?? raw?.display_name ?? null,
    avatarUrl: raw?.avatarUrl ?? raw?.avatar_url ?? null,
    instanceUrl: raw?.instanceUrl ?? raw?.instance_url ?? null,
    scopes: Array.isArray(raw?.scopes) ? raw.scopes.map(String) : [],
    connectedAt: raw?.connectedAt ?? raw?.connected_at ?? null,
    expiresAt: raw?.expiresAt ?? raw?.expires_at ?? null,
    metaJson: metaRaw && typeof metaRaw === "object" ? metaRaw : {},
    createdAt: String(raw?.createdAt ?? raw?.created_at ?? now),
    updatedAt: String(raw?.updatedAt ?? raw?.updated_at ?? now),
  };
}

function isAllowedOAuthRedirectUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:") return parsed;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Abre o URL de autorização OAuth de forma segura (aceita apenas HTTPS ou localhost em dev).
 */
export function openOAuthAuthorizeUrl(
  authorizeUrl: string,
  options?: OpenOAuthUrlOptions,
): Window | null {
  const parsed = isAllowedOAuthRedirectUrl(authorizeUrl);
  if (!parsed) {
    throw new ChannelOAuthError("URL de autorização OAuth inválido ou inseguro.", {
      code: "invalid_redirect_url",
    });
  }

  const target = options?.target ?? "assign";
  if (target === "popup") {
    const features = options?.windowFeatures ?? "width=620,height=740,noopener,noreferrer";
    return window.open(parsed.toString(), options?.windowName ?? "ghost-oauth", features);
  }

  window.location.assign(parsed.toString());
  return null;
}

async function workerRequest<T>(
  path: string,
  init: {
    method: "GET" | "POST" | "DELETE";
    body?: unknown;
  },
  opts?: OAuthRequestOptions,
): Promise<T> {
  const baseUrl = getDeliveryWorkerUrl();
  if (!baseUrl) {
    throw new ChannelOAuthError(
      "Delivery Worker não configurado (VITE_DELIVERY_WORKER_URL).",
      { code: "not_configured" },
    );
  }

  const token = await resolveOAuthAccessToken(opts?.accessToken);
  if (!token) {
    throw new ChannelOAuthError(
      "Sessão autenticada necessária para operar ligações em modo real.",
      { status: 401, code: "unauthenticated" },
    );
  }

  const fetchFn = opts?.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  let serializedBody: string | undefined;
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(init.body);
  }

  let resp: Response;
  try {
    resp = await fetchFn(`${baseUrl}${path}`, {
      method: init.method,
      headers,
      body: serializedBody,
    });
  } catch {
    throw new ChannelOAuthError(
      "Não foi possível contactar o servidor de ligações. Verifica a ligação de rede e tenta novamente.",
      { code: "network_error" },
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let payload: any = null;
  try {
    const text = await resp.text();
    payload = text ? JSON.parse(text) : null;
  } catch {
    if (!resp.ok) {
      throw new ChannelOAuthError(`Erro HTTP ${resp.status} ao comunicar com o servidor de ligações.`, {
        status: resp.status,
        code: "http_error",
      });
    }
    throw new ChannelOAuthError("Resposta inválida do servidor de ligações.", {
      status: resp.status,
      code: "invalid_response",
    });
  }

  if (!resp.ok) {
    const message =
      (typeof payload?.error === "string" && payload.error) ||
      (typeof payload?.message === "string" && payload.message) ||
      `Erro HTTP ${resp.status} ao comunicar com o servidor de ligações.`;
    const code = typeof payload?.code === "string" ? payload.code : "http_error";
    throw new ChannelOAuthError(message, { status: resp.status, code });
  }

  return payload as T;
}

export async function listLiveConnections(
  workspaceId: string,
  opts?: OAuthRequestOptions,
): Promise<ChannelConnection[]> {
  const qs = new URLSearchParams({ workspaceId }).toString();
  const data = await workerRequest<{ connections?: unknown[] }>(
    `/api/connections?${qs}`,
    { method: "GET" },
    opts,
  );
  if (!Array.isArray(data?.connections)) {
    return [];
  }
  return data.connections.map(normalizeConnection);
}

export async function connectBluesky(
  input: {
    workspaceId?: string;
    handle: string;
    appPassword: string;
  },
  opts?: OAuthRequestOptions,
): Promise<ChannelConnection> {
  const handle = input.handle.trim();
  const appPassword = input.appPassword.trim();
  if (!handle) {
    throw new ChannelOAuthError("Indica o handle do Bluesky (ex.: utilizador.bsky.social).", {
      code: "validation_error",
    });
  }
  if (!appPassword) {
    throw new ChannelOAuthError("Indica a App Password do Bluesky.", {
      code: "validation_error",
    });
  }

  const data = await workerRequest<{ connection?: unknown }>(
    "/api/connections/bluesky",
    {
      method: "POST",
      body: {
        ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
        handle,
        appPassword,
      },
    },
    opts,
  );

  if (!data?.connection) {
    throw new ChannelOAuthError("O servidor não devolveu os dados da ligação Bluesky.", {
      code: "invalid_response",
    });
  }
  return normalizeConnection(data.connection);
}

export async function startOAuthConnection(
  platform: "x" | "threads",
  input: {
    workspaceId?: string;
    returnTo?: string;
  } = {},
  opts?: OAuthRequestOptions,
): Promise<{ authorizeUrl: string }> {
  const params = new URLSearchParams({ mode: "json" });
  if (input.workspaceId) params.set("workspaceId", input.workspaceId);
  const resolvedReturnTo = input.returnTo ?? defaultReturnTo();
  if (resolvedReturnTo) params.set("returnTo", resolvedReturnTo);

  const data = await workerRequest<{ authorizeUrl?: unknown }>(
    `/api/connections/${platform}/start?${params.toString()}`,
    { method: "GET" },
    opts,
  );

  if (typeof data?.authorizeUrl !== "string" || !isAllowedOAuthRedirectUrl(data.authorizeUrl)) {
    throw new ChannelOAuthError("O servidor devolveu um URL de autorização OAuth inválido.", {
      code: "invalid_redirect_url",
    });
  }
  return { authorizeUrl: data.authorizeUrl };
}

export async function startMastodonOAuth(
  input: {
    workspaceId?: string;
    instanceUrl: string;
    returnTo?: string;
  },
  opts?: OAuthRequestOptions,
): Promise<{ authorizeUrl: string }> {
  const normalizedInstance = normalizeMastodonInstanceUrl(input.instanceUrl);
  const resolvedReturnTo = input.returnTo ?? defaultReturnTo();

  const data = await workerRequest<{ authorizeUrl?: unknown }>(
    "/api/connections/mastodon/start",
    {
      method: "POST",
      body: {
        ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
        instanceUrl: normalizedInstance,
        ...(resolvedReturnTo ? { returnTo: resolvedReturnTo } : {}),
      },
    },
    opts,
  );

  if (typeof data?.authorizeUrl !== "string" || !isAllowedOAuthRedirectUrl(data.authorizeUrl)) {
    throw new ChannelOAuthError("O servidor devolveu um URL de autorização Mastodon inválido.", {
      code: "invalid_redirect_url",
    });
  }
  return { authorizeUrl: data.authorizeUrl };
}

export async function listZernioAccounts(
  workspaceId?: string,
  opts?: OAuthRequestOptions,
): Promise<ZernioAccountsResponse> {
  const params = new URLSearchParams();
  if (workspaceId) params.set("workspaceId", workspaceId);
  const suffix = params.toString() ? `?${params.toString()}` : "";

  const data = await workerRequest<{
    hasKey?: unknown;
    accounts?: unknown[];
  }>(`/api/connections/zernio/accounts${suffix}`, { method: "GET" }, opts);

  const accounts: ZernioRemoteAccount[] = Array.isArray(data?.accounts)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? data.accounts.map((acc: any) => ({
        accountId: String(acc?.accountId ?? ""),
        channel: String(acc?.channel ?? ""),
        handle: String(acc?.handle ?? ""),
        displayName: String(acc?.displayName ?? acc?.handle ?? ""),
        profileId: acc?.profileId ? String(acc.profileId) : null,
        alreadyImported: Boolean(acc?.alreadyImported),
      }))
    : [];

  return {
    hasKey: Boolean(data?.hasKey),
    accounts,
  };
}

export async function saveZernioApiKey(
  input: {
    workspaceId?: string;
    apiKey: string;
  },
  opts?: OAuthRequestOptions,
): Promise<{ ok: true }> {
  const apiKey = input.apiKey.trim();
  if (!apiKey) {
    throw new ChannelOAuthError("Indica a chave API da Zernio.", {
      code: "validation_error",
    });
  }

  await workerRequest<{ ok?: boolean }>(
    "/api/connections/zernio/key",
    {
      method: "POST",
      body: {
        ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
        apiKey,
      },
    },
    opts,
  );

  return { ok: true };
}

export async function startZernioConnect(
  input: {
    workspaceId?: string;
    channel: ChannelPlatform | string;
  },
  opts?: OAuthRequestOptions,
): Promise<{ authorizeUrl: string }> {
  const channel = input.channel.trim();
  if (!channel) {
    throw new ChannelOAuthError("Seleciona um canal para ligar via Zernio.", {
      code: "validation_error",
    });
  }

  const data = await workerRequest<{ authorizeUrl?: unknown }>(
    "/api/connections/zernio/connect",
    {
      method: "POST",
      body: {
        ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
        channel,
      },
    },
    opts,
  );

  if (typeof data?.authorizeUrl !== "string" || !isAllowedOAuthRedirectUrl(data.authorizeUrl)) {
    throw new ChannelOAuthError("O servidor devolveu um URL de autorização Zernio inválido.", {
      code: "invalid_redirect_url",
    });
  }
  return { authorizeUrl: data.authorizeUrl };
}

export async function importZernioAccounts(
  input: {
    workspaceId?: string;
    accountIds?: string[];
    apiKey?: string;
  } = {},
  opts?: OAuthRequestOptions,
): Promise<{ importedCount: number; connections: ChannelConnection[] }> {
  const data = await workerRequest<{
    importedCount?: unknown;
    connections?: unknown[];
  }>(
    "/api/connections/zernio/import",
    {
      method: "POST",
      body: {
        ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
        ...(input.accountIds ? { accountIds: input.accountIds } : {}),
        ...(input.apiKey?.trim() ? { apiKey: input.apiKey.trim() } : {}),
      },
    },
    opts,
  );

  const connections = Array.isArray(data?.connections)
    ? data.connections.map(normalizeConnection)
    : [];

  return {
    importedCount:
      typeof data?.importedCount === "number" ? data.importedCount : connections.length,
    connections,
  };
}

export async function deleteLiveConnection(
  connectionId: string,
  workspaceId?: string,
  opts?: OAuthRequestOptions,
): Promise<{ ok: true }> {
  const cleanId = connectionId.trim();
  if (!cleanId) {
    throw new ChannelOAuthError("ID de ligação em falta.", {
      code: "validation_error",
    });
  }

  const params = new URLSearchParams();
  if (workspaceId) params.set("workspaceId", workspaceId);
  const suffix = params.toString() ? `?${params.toString()}` : "";

  await workerRequest<{ ok?: boolean }>(
    `/api/connections/${encodeURIComponent(cleanId)}${suffix}`,
    { method: "DELETE" },
    opts,
  );

  return { ok: true };
}
