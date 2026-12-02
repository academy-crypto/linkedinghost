import { isBlockedInstanceHost } from "@ghost/publishers";
import { useAppStore } from "./appState";
import { getSupabaseClient } from "./authService";
import { registerSessionResetHook } from "./store";

export type ChannelPlatform = "linkedin" | "x" | "threads" | "bluesky" | "mastodon";
export type ChannelTransport = "direct" | "zernio";
export type ChannelConnectionStatus = "connected" | "revoked" | "expired" | "error" | "pending";

export const CHANNEL_PLATFORMS: readonly ChannelPlatform[] = [
  "linkedin",
  "x",
  "threads",
  "bluesky",
  "mastodon",
];

export const API_KEY_SCOPES = [
  "read",
  "draft:write",
  "schedule:write",
  "publish:approved",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export interface ChannelConnection {
  id: string;
  workspaceId: string;
  provider: ChannelPlatform;
  status: ChannelConnectionStatus;
  transport: ChannelTransport;
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  instanceUrl: string | null;
  scopes: string[];
  connectedAt: string | null;
  expiresAt: string | null;
  metaJson: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertChannelConnectionInput {
  id?: string;
  provider: ChannelPlatform;
  transport: ChannelTransport;
  handle?: string | null;
  displayName?: string | null;
  instanceUrl?: string | null;
  avatarUrl?: string | null;
  scopes?: string[];
  status?: ChannelConnectionStatus;
  metaJson?: Record<string, unknown>;
}

export interface WorkspaceApiKey {
  id: string;
  workspaceId: string;
  createdBy: string | null;
  name: string;
  prefix: string;
  scopes: ApiKeyScope[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreateWorkspaceApiKeyInput {
  name: string;
  scopes: ApiKeyScope[];
  expiresAt?: string | null;
  expiresInDays?: number | null;
}

export interface CreatedWorkspaceApiKey {
  apiKey: WorkspaceApiKey;
  /** Devolvida uma única vez no momento da criação; nunca persistida em texto limpo. */
  rawKey: string;
}

export type PublishTargetStatus =
  | "pending"
  | "scheduled"
  | "publishing"
  | "processing_media"
  | "published"
  | "failed"
  | "ambiguous"
  | "canceled";

export type PublishTargetFilter =
  | "all"
  | "scheduled"
  | "in_progress"
  | "published"
  | "ambiguous"
  | "failed";

export interface PublishTargetRecord {
  id: string;
  workspaceId: string;
  contentItemId: string;
  calendarEntryId: string | null;
  connectionId: string;
  variantId: string | null;
  platform: ChannelPlatform;
  transport: ChannelTransport;
  handle: string | null;
  displayName: string | null;
  contentTopic: string | null;
  contentBody: string | null;
  status: PublishTargetStatus;
  scheduledFor: string | null;
  nextRetryAt: string | null;
  attemptCount: number;
  remotePostId: string | null;
  remoteUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryInsights {
  total: number;
  published: number;
  scheduled: number;
  inProgress: number;
  failed: number;
  ambiguous: number;
  canceled: number;
  successRatePercent: number;
  topFailureCauses: Array<{ cause: string; count: number }>;
}

interface MemoryApiKeyRecord extends WorkspaceApiKey {
  keyHash: string;
}

interface MemoryState {
  connections: Map<string, ChannelConnection>;
  apiKeys: Map<string, MemoryApiKeyRecord>;
  publishTargets: Map<string, PublishTargetRecord>;
}

const memoryState: MemoryState = {
  connections: new Map(),
  apiKeys: new Map(),
  publishTargets: new Map(),
};

export function resetMultichannelMemoryStore(): void {
  memoryState.connections.clear();
  memoryState.apiKeys.clear();
  memoryState.publishTargets.clear();
}

registerSessionResetHook(resetMultichannelMemoryStore);

export function seedMemoryPublishTargets(targets: PublishTargetRecord[]): void {
  for (const target of targets) {
    memoryState.publishTargets.set(target.id, { ...target });
  }
}

export function seedMemoryChannelConnections(connections: ChannelConnection[]): void {
  for (const conn of connections) {
    memoryState.connections.set(conn.id, { ...conn });
  }
}

export function seedMemoryWorkspaceApiKeys(keys: WorkspaceApiKey[]): void {
  for (const k of keys) {
    memoryState.apiKeys.set(k.id, { ...k, keyHash: `seed_${k.id}` });
  }
}

function getCloudClient() {
  if (useAppStore.getState().user?.demo) return null;
  return getSupabaseClient();
}

function isChannelPlatform(value: unknown): value is ChannelPlatform {
  return (
    value === "linkedin" ||
    value === "x" ||
    value === "threads" ||
    value === "bluesky" ||
    value === "mastodon"
  );
}

function isChannelTransport(value: unknown): value is ChannelTransport {
  return value === "direct" || value === "zernio";
}

function normalizeHandle(handle: string | null | undefined): string | null {
  const trimmed = handle?.trim();
  return trimmed ? trimmed : null;
}

function normalizeInstanceUrl(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("URL de instância Mastodon inválida.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("A instância Mastodon tem de usar HTTPS.");
  }
  if (isBlockedInstanceHost(parsed.hostname)) {
    throw new Error("Host de instância não permitido.");
  }
  return parsed.origin;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Gera uma chave API bruta no formato `gp_live_<32 hex>` usando CSPRNG.
 */
export function generateRawApiKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `gp_live_${bytesToHex(bytes)}`;
}

/**
 * Calcula o resumo criptográfico SHA-256 hexadecimal de uma chave API.
 */
export async function hashApiKey(raw: string): Promise<string> {
  const encoded = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return bytesToHex(new Uint8Array(digest));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapConnectionRow(row: any): ChannelConnection {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    provider: isChannelPlatform(row.provider) ? row.provider : "linkedin",
    status: (row.status ?? "pending") as ChannelConnectionStatus,
    transport: isChannelTransport(row.transport) ? row.transport : "direct",
    handle: row.handle ?? null,
    displayName: row.display_name ?? null,
    avatarUrl: row.avatar_url ?? null,
    instanceUrl: row.instance_url ?? null,
    scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : [],
    connectedAt: row.connected_at ?? null,
    expiresAt: row.expires_at ?? null,
    metaJson: row.meta_json && typeof row.meta_json === "object" ? row.meta_json : {},
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapApiKeyRow(row: any): WorkspaceApiKey {
  const rawScopes: unknown[] = Array.isArray(row.scopes) ? row.scopes : [];
  const scopes = rawScopes.filter((s): s is ApiKeyScope =>
    (API_KEY_SCOPES as readonly string[]).includes(String(s)),
  );
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    createdBy: row.created_by ? String(row.created_by) : null,
    name: String(row.name ?? ""),
    prefix: String(row.prefix ?? ""),
    scopes: scopes.length > 0 ? scopes : ["read"],
    lastUsedAt: row.last_used_at ?? null,
    revokedAt: row.revoked_at ?? null,
    expiresAt: row.expires_at ?? null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapPublishTargetRow(row: any): PublishTargetRecord {
  const conn = row.integration_connections ?? null;
  const content = row.content_items ?? null;
  const variant = row.content_variants ?? null;

  const rawPlatform = variant?.platform ?? conn?.provider ?? "linkedin";
  const platform: ChannelPlatform = isChannelPlatform(rawPlatform) ? rawPlatform : "linkedin";
  const transport: ChannelTransport = isChannelTransport(conn?.transport)
    ? conn.transport
    : "direct";

  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    contentItemId: String(row.content_item_id),
    calendarEntryId: row.calendar_entry_id ? String(row.calendar_entry_id) : null,
    connectionId: String(row.connection_id),
    variantId: row.variant_id ? String(row.variant_id) : null,
    platform,
    transport,
    handle: conn?.handle ?? null,
    displayName: conn?.display_name ?? null,
    contentTopic: content?.topic ?? null,
    contentBody: variant?.body ?? content?.body ?? null,
    status: (row.status ?? "pending") as PublishTargetStatus,
    scheduledFor: row.scheduled_for ?? null,
    nextRetryAt: row.next_retry_at ?? null,
    attemptCount: Number(row.attempt_count ?? 0),
    remotePostId: row.remote_post_id ?? null,
    remoteUrl: row.remote_url ?? null,
    errorCode: row.error_code ?? null,
    errorMessage: row.error_message ?? null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

const CHANNEL_SELECT =
  "id, workspace_id, provider, status, transport, handle, display_name, avatar_url, instance_url, scopes, connected_at, expires_at, meta_json, created_at, updated_at";

export async function listChannelConnections(workspaceId: string): Promise<ChannelConnection[]> {
  const supabase = getCloudClient();
  if (supabase) {
    const { data, error } = await supabase
      .from("integration_connections")
      .select(CHANNEL_SELECT)
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map(mapConnectionRow);
  }

  return [...memoryState.connections.values()]
    .filter((c) => c.workspaceId === workspaceId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function upsertChannelConnection(
  workspaceId: string,
  input: UpsertChannelConnectionInput,
): Promise<ChannelConnection> {
  if (!isChannelPlatform(input.provider)) {
    throw new Error("Plataforma de canal inválida.");
  }
  if (!isChannelTransport(input.transport)) {
    throw new Error("Transporte inválido.");
  }

  const handle = normalizeHandle(input.handle);
  const displayName = normalizeHandle(input.displayName) ?? handle;
  const instanceUrl =
    input.provider === "mastodon" ? normalizeInstanceUrl(input.instanceUrl) : null;

  if (input.provider === "mastodon" && input.transport === "direct" && !instanceUrl) {
    throw new Error("Indica o URL HTTPS da instância Mastodon (ex.: https://mastodon.social).");
  }
  if (input.transport === "direct" && input.provider !== "linkedin" && !handle) {
    throw new Error("Indica o handle ou identificador da conta antes de ligar.");
  }

  const now = new Date().toISOString();
  const status: ChannelConnectionStatus = input.status ?? "connected";
  const scopes = input.scopes ?? [];
  const metaJson = input.metaJson ?? {};

  const supabase = getCloudClient();
  if (supabase) {
    let existingId = input.id;
    if (!existingId) {
      const existingList = await listChannelConnections(workspaceId);
      const match = existingList.find((c) => {
        if (c.provider !== input.provider) return false;
        if (!handle || !c.handle) return true;
        return c.handle.toLowerCase() === handle.toLowerCase();
      });
      existingId = match?.id;
    }

    if (existingId) {
      const { data, error } = await supabase
        .from("integration_connections")
        .update({
          provider: input.provider,
          transport: input.transport,
          handle,
          display_name: displayName,
          avatar_url: input.avatarUrl ?? null,
          instance_url: instanceUrl,
          scopes,
          status,
          connected_at: status === "connected" ? now : null,
          meta_json: metaJson,
          updated_at: now,
        })
        .eq("id", existingId)
        .eq("workspace_id", workspaceId)
        .select(CHANNEL_SELECT)
        .single();
      if (error) throw new Error(error.message);
      return mapConnectionRow(data);
    }

    const { data, error } = await supabase
      .from("integration_connections")
      .insert({
        workspace_id: workspaceId,
        provider: input.provider,
        transport: input.transport,
        handle,
        display_name: displayName,
        avatar_url: input.avatarUrl ?? null,
        instance_url: instanceUrl,
        scopes,
        status,
        connected_at: status === "connected" ? now : null,
        meta_json: metaJson,
      })
      .select(CHANNEL_SELECT)
      .single();
    if (error) throw new Error(error.message);
    return mapConnectionRow(data);
  }

  const existing = input.id
    ? memoryState.connections.get(input.id)
    : [...memoryState.connections.values()].find((c) => {
        if (c.workspaceId !== workspaceId || c.provider !== input.provider) return false;
        if (!handle || !c.handle) return true;
        return c.handle.toLowerCase() === handle.toLowerCase();
      });

  if (existing && existing.workspaceId === workspaceId) {
    const updated: ChannelConnection = {
      ...existing,
      provider: input.provider,
      transport: input.transport,
      handle,
      displayName,
      avatarUrl: input.avatarUrl ?? existing.avatarUrl,
      instanceUrl,
      scopes: scopes.length > 0 ? scopes : existing.scopes,
      status,
      connectedAt: status === "connected" ? (existing.connectedAt ?? now) : existing.connectedAt,
      metaJson: { ...existing.metaJson, ...metaJson },
      updatedAt: now,
    };
    memoryState.connections.set(updated.id, updated);
    return updated;
  }

  const created: ChannelConnection = {
    id: crypto.randomUUID(),
    workspaceId,
    provider: input.provider,
    status,
    transport: input.transport,
    handle,
    displayName,
    avatarUrl: input.avatarUrl ?? null,
    instanceUrl,
    scopes,
    connectedAt: status === "connected" ? now : null,
    expiresAt: null,
    metaJson,
    createdAt: now,
    updatedAt: now,
  };
  memoryState.connections.set(created.id, created);
  return created;
}

export async function disconnectChannelConnection(
  workspaceId: string,
  connectionId: string,
): Promise<void> {
  const now = new Date().toISOString();
  const supabase = getCloudClient();
  if (supabase) {
    const { error } = await supabase
      .from("integration_connections")
      .update({ status: "revoked", updated_at: now })
      .eq("id", connectionId)
      .eq("workspace_id", workspaceId);
    if (error) throw new Error(error.message);
    return;
  }

  const existing = memoryState.connections.get(connectionId);
  if (!existing || existing.workspaceId !== workspaceId) return;
  memoryState.connections.set(connectionId, {
    ...existing,
    status: "revoked",
    updatedAt: now,
  });
}

const API_KEY_SELECT =
  "id, workspace_id, created_by, name, prefix, scopes, last_used_at, revoked_at, expires_at, created_at";

const API_KEY_SELECT_LEGACY =
  "id, workspace_id, created_by, name, prefix, scopes, last_used_at, revoked_at, created_at";

function toPublicApiKey(record: MemoryApiKeyRecord): WorkspaceApiKey {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    createdBy: record.createdBy,
    name: record.name,
    prefix: record.prefix,
    scopes: record.scopes,
    lastUsedAt: record.lastUsedAt,
    revokedAt: record.revokedAt,
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
  };
}

export async function listWorkspaceApiKeys(workspaceId: string): Promise<WorkspaceApiKey[]> {
  const supabase = getCloudClient();
  if (supabase) {
    let { data, error } = await supabase
      .from("workspace_api_keys")
      .select(API_KEY_SELECT)
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });
    if (error && /expires_at/i.test(error.message)) {
      const retry = await supabase
        .from("workspace_api_keys")
        .select(API_KEY_SELECT_LEGACY)
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false });
      data = retry.data as typeof data;
      error = retry.error;
    }
    if (error) throw new Error(error.message);
    return (data ?? []).map(mapApiKeyRow);
  }

  return [...memoryState.apiKeys.values()]
    .filter((k) => k.workspaceId === workspaceId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toPublicApiKey);
}

export async function createWorkspaceApiKey(
  workspaceId: string,
  userId: string,
  input: CreateWorkspaceApiKeyInput,
): Promise<CreatedWorkspaceApiKey> {
  const cleanName = input.name.trim();
  if (!cleanName || cleanName.length > 120) {
    throw new Error("Indica um nome válido para a chave API (1 a 120 caracteres).");
  }

  const validScopes = Array.from(
    new Set(
      input.scopes.filter((s): s is ApiKeyScope =>
        (API_KEY_SCOPES as readonly string[]).includes(s),
      ),
    ),
  );
  if (validScopes.length === 0) {
    throw new Error("Seleciona pelo menos uma permissão (scope) para a chave.");
  }

  const rawKey = generateRawApiKey();
  const keyHash = await hashApiKey(rawKey);
  const prefix = rawKey.slice(0, 16);
  const now = new Date().toISOString();
  const computedExpiresAt =
    input.expiresAt !== undefined
      ? input.expiresAt
      : typeof input.expiresInDays === "number" && input.expiresInDays > 0
        ? new Date(Date.now() + input.expiresInDays * 86_400_000).toISOString()
        : null;

  const supabase = getCloudClient();
  if (supabase) {
    const basePayload = {
      workspace_id: workspaceId,
      created_by: userId || null,
      name: cleanName,
      key_hash: keyHash,
      prefix,
      scopes: validScopes,
    };
    const payload = computedExpiresAt
      ? { ...basePayload, expires_at: computedExpiresAt }
      : basePayload;

    let { data, error } = await supabase
      .from("workspace_api_keys")
      .insert(payload)
      .select(API_KEY_SELECT)
      .single();
    if (error && /expires_at/i.test(error.message)) {
      const retry = await supabase
        .from("workspace_api_keys")
        .insert(basePayload)
        .select(API_KEY_SELECT_LEGACY)
        .single();
      data = retry.data as typeof data;
      error = retry.error;
    }
    if (error) throw new Error(error.message);
    return {
      apiKey: mapApiKeyRow(data),
      rawKey,
    };
  }

  const record: MemoryApiKeyRecord = {
    id: crypto.randomUUID(),
    workspaceId,
    createdBy: userId || null,
    name: cleanName,
    prefix,
    scopes: validScopes,
    lastUsedAt: null,
    revokedAt: null,
    expiresAt: computedExpiresAt,
    createdAt: now,
    keyHash,
  };
  memoryState.apiKeys.set(record.id, record);
  return {
    apiKey: toPublicApiKey(record),
    rawKey,
  };
}

export async function revokeWorkspaceApiKey(workspaceId: string, keyId: string): Promise<void> {
  const now = new Date().toISOString();
  const supabase = getCloudClient();
  if (supabase) {
    const { error } = await supabase
      .from("workspace_api_keys")
      .update({ revoked_at: now })
      .eq("id", keyId)
      .eq("workspace_id", workspaceId);
    if (error) throw new Error(error.message);
    return;
  }

  const existing = memoryState.apiKeys.get(keyId);
  if (!existing || existing.workspaceId !== workspaceId) return;
  memoryState.apiKeys.set(keyId, {
    ...existing,
    revokedAt: existing.revokedAt ?? now,
  });
}

function matchesTargetFilter(status: PublishTargetStatus, filter: PublishTargetFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "scheduled":
      return status === "pending" || status === "scheduled";
    case "in_progress":
      return status === "publishing" || status === "processing_media";
    case "published":
      return status === "published";
    case "ambiguous":
      return status === "ambiguous";
    case "failed":
      return status === "failed";
  }
}

const PUBLISH_TARGET_SELECT =
  "id, workspace_id, content_item_id, calendar_entry_id, connection_id, variant_id, status, scheduled_for, next_retry_at, attempt_count, remote_post_id, remote_url, error_code, error_message, created_at, updated_at, integration_connections(provider, transport, handle, display_name), content_items(topic, body), content_variants(platform, body)";

export async function listPublishTargets(
  workspaceId: string,
  filter?: PublishTargetFilter | { status?: PublishTargetFilter },
): Promise<PublishTargetRecord[]> {
  const resolvedFilter: PublishTargetFilter =
    typeof filter === "string" ? filter : (filter?.status ?? "all");

  const supabase = getCloudClient();
  let rows: PublishTargetRecord[];

  if (supabase) {
    const { data, error } = await supabase
      .from("publish_targets")
      .select(PUBLISH_TARGET_SELECT)
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    rows = (data ?? []).map(mapPublishTargetRow);
  } else {
    rows = [...memoryState.publishTargets.values()]
      .filter((t) => t.workspaceId === workspaceId)
      .sort((a, b) => {
        const ta = a.scheduledFor ?? a.createdAt;
        const tb = b.scheduledFor ?? b.createdAt;
        return tb.localeCompare(ta);
      });
  }

  return rows.filter((t) => matchesTargetFilter(t.status, resolvedFilter));
}

export async function cancelPublishTarget(
  workspaceId: string,
  targetId: string,
): Promise<PublishTargetRecord> {
  const now = new Date().toISOString();
  const supabase = getCloudClient();
  if (supabase) {
    const { data, error } = await supabase
      .from("publish_targets")
      .update({ status: "canceled", updated_at: now })
      .eq("id", targetId)
      .eq("workspace_id", workspaceId)
      .select(PUBLISH_TARGET_SELECT)
      .single();
    if (error) throw new Error(error.message);
    return mapPublishTargetRow(data);
  }

  const existing = memoryState.publishTargets.get(targetId);
  if (!existing || existing.workspaceId !== workspaceId) {
    throw new Error("Entrega não encontrada neste workspace.");
  }
  if (existing.status === "published") {
    throw new Error("Não é possível cancelar uma entrega já publicada.");
  }
  const updated: PublishTargetRecord = {
    ...existing,
    status: "canceled",
    updatedAt: now,
  };
  memoryState.publishTargets.set(targetId, updated);
  return updated;
}

export async function reschedulePublishTarget(
  workspaceId: string,
  targetId: string,
  scheduledForIso: string,
): Promise<PublishTargetRecord> {
  const parsed = new Date(scheduledForIso);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Data de agendamento inválida.");
  }
  const iso = parsed.toISOString();
  const now = new Date().toISOString();

  const supabase = getCloudClient();
  if (supabase) {
    const { data, error } = await supabase
      .from("publish_targets")
      .update({
        status: "scheduled",
        scheduled_for: iso,
        next_retry_at: null,
        error_code: null,
        error_message: null,
        updated_at: now,
      })
      .eq("id", targetId)
      .eq("workspace_id", workspaceId)
      .select(PUBLISH_TARGET_SELECT)
      .single();
    if (error) throw new Error(error.message);
    return mapPublishTargetRow(data);
  }

  const existing = memoryState.publishTargets.get(targetId);
  if (!existing || existing.workspaceId !== workspaceId) {
    throw new Error("Entrega não encontrada neste workspace.");
  }
  const updated: PublishTargetRecord = {
    ...existing,
    status: "scheduled",
    scheduledFor: iso,
    nextRetryAt: null,
    errorCode: null,
    errorMessage: null,
    updatedAt: now,
  };
  memoryState.publishTargets.set(targetId, updated);
  return updated;
}

export async function retryPublishTarget(
  workspaceId: string,
  targetId: string,
): Promise<PublishTargetRecord> {
  const now = new Date().toISOString();
  const supabase = getCloudClient();
  if (supabase) {
    const { data, error } = await supabase
      .from("publish_targets")
      .update({
        status: "scheduled",
        scheduled_for: now,
        next_retry_at: null,
        error_code: null,
        error_message: null,
        updated_at: now,
      })
      .eq("id", targetId)
      .eq("workspace_id", workspaceId)
      .select(PUBLISH_TARGET_SELECT)
      .single();
    if (error) throw new Error(error.message);
    return mapPublishTargetRow(data);
  }

  const existing = memoryState.publishTargets.get(targetId);
  if (!existing || existing.workspaceId !== workspaceId) {
    throw new Error("Entrega não encontrada neste workspace.");
  }
  const updated: PublishTargetRecord = {
    ...existing,
    status: "scheduled",
    scheduledFor: now,
    nextRetryAt: null,
    errorCode: null,
    errorMessage: null,
    updatedAt: now,
  };
  memoryState.publishTargets.set(targetId, updated);
  return updated;
}

export async function confirmAmbiguousTargetPublished(
  workspaceId: string,
  targetId: string,
): Promise<PublishTargetRecord> {
  const now = new Date().toISOString();
  const supabase = getCloudClient();
  if (supabase) {
    const { data, error } = await supabase
      .from("publish_targets")
      .update({
        status: "published",
        error_code: null,
        error_message: null,
        updated_at: now,
      })
      .eq("id", targetId)
      .eq("workspace_id", workspaceId)
      .select(PUBLISH_TARGET_SELECT)
      .single();
    if (error) throw new Error(error.message);
    return mapPublishTargetRow(data);
  }

  const existing = memoryState.publishTargets.get(targetId);
  if (!existing || existing.workspaceId !== workspaceId) {
    throw new Error("Entrega não encontrada neste workspace.");
  }
  const updated: PublishTargetRecord = {
    ...existing,
    status: "published",
    errorCode: null,
    errorMessage: null,
    updatedAt: now,
  };
  memoryState.publishTargets.set(targetId, updated);
  return updated;
}

export function computeDeliveryInsights(
  targets: ReadonlyArray<Pick<PublishTargetRecord, "status" | "errorCode" | "errorMessage">>,
): DeliveryInsights {
  let published = 0;
  let scheduled = 0;
  let inProgress = 0;
  let failed = 0;
  let ambiguous = 0;
  let canceled = 0;

  const causes = new Map<string, number>();

  for (const t of targets) {
    switch (t.status) {
      case "published":
        published += 1;
        break;
      case "pending":
      case "scheduled":
        scheduled += 1;
        break;
      case "publishing":
      case "processing_media":
        inProgress += 1;
        break;
      case "failed":
        failed += 1;
        break;
      case "ambiguous":
        ambiguous += 1;
        break;
      case "canceled":
        canceled += 1;
        break;
    }

    if (t.status === "failed" || t.status === "ambiguous") {
      const label =
        t.errorCode?.trim() ||
        t.errorMessage?.trim() ||
        (t.status === "ambiguous" ? "Confirmação manual pendente" : "Erro sem código");
      causes.set(label, (causes.get(label) ?? 0) + 1);
    }
  }

  const resolved = published + failed + ambiguous;
  const successRatePercent = resolved > 0 ? Math.round((published / resolved) * 100) : 0;

  const topFailureCauses = [...causes.entries()]
    .map(([cause, count]) => ({ cause, count }))
    .sort((a, b) => b.count - a.count || a.cause.localeCompare(b.cause))
    .slice(0, 4);

  return {
    total: targets.length,
    published,
    scheduled,
    inProgress,
    failed,
    ambiguous,
    canceled,
    successRatePercent,
    topFailureCauses,
  };
}
