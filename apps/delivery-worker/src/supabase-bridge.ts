/**
 * Derived in part from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import {
  MCP_SCOPES,
  McpOperationError,
  type McpAuthContext,
  type McpBackendPort,
  type McpConnection,
  type McpDraft,
  type McpPlatform,
  type McpQueueTarget,
  type McpScope,
  type McpTarget,
  type McpVariant,
} from "@ghost/mcp-server";
import type { ConnectionCredentials, PlatformId } from "@ghost/publishers";
import { isPlatformId, isZernioConnection } from "@ghost/publishers";
import { hmacSha256Hex, timingSafeEqualStrings } from "./media-store.js";

export type TargetStatus =
  | "pending"
  | "scheduled"
  | "publishing"
  | "processing_media"
  | "published"
  | "failed"
  | "ambiguous"
  | "canceled";

export interface PublishTargetCheckpoint {
  segmentIds?: string[];
  segmentCids?: string[];
  remoteUrl?: string | null;
  pending?: {
    segment: number;
    storageKey: string;
    state: Record<string, unknown>;
    startedAt: number;
  } | null;
  errorDetail?: string | null;
  checkpoint?: boolean;
}

export interface PublishTargetRow {
  id: string;
  workspace_id: string;
  content_item_id: string;
  calendar_entry_id: string | null;
  connection_id: string;
  variant_id: string | null;
  status: TargetStatus;
  scheduled_for: string | null;
  next_retry_at: string | null;
  attempt_count: number;
  claim_id: string | null;
  claimed_at: string | null;
  remote_post_id: string | null;
  remote_url: string | null;
  checkpoint_json: PublishTargetCheckpoint;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContentItemRow {
  id: string;
  workspace_id: string;
  type?: string;
  status: string;
  topic: string;
  body: string;
  hashtags?: string[];
  cta?: string | null;
  last_gate_result_id?: string | null;
  scheduled_for: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContentGateResultRow {
  id: string;
  content_item_id: string;
  status: "approved" | "failed";
  created_at: string;
}

export interface ContentVariantRow {
  id: string;
  workspace_id: string;
  content_item_id: string;
  platform: string;
  body: string | null;
  options_json: Record<string, unknown>;
  gate_result_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PostMediaRow {
  id: string;
  workspace_id: string;
  post_id: string;
  media_id: string;
  position: number;
  segment_index: number;
  alt_text: string | null;
  width: number | null;
  height: number | null;
  storage_provider: "supabase" | "r2";
  storage_key: string | null;
  cover_storage_key: string | null;
  video_meta_json: Record<string, unknown> | null;
  created_at: string;
  media_items?: {
    mime: string;
    size: number;
    remote_url: string | null;
  } | null;
}

export interface IntegrationConnectionRow {
  id: string;
  workspace_id: string;
  provider: string;
  status: string;
  transport: "direct" | "zernio";
  handle: string | null;
  display_name: string | null;
  avatar_url: string | null;
  instance_url: string | null;
  scopes?: string[];
  meta_json: Record<string, unknown>;
  token_ref: string | null;
  profile_snapshot?: Record<string, unknown> | null;
  connected_at?: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicChannelConnection {
  id: string;
  workspaceId: string;
  provider: PlatformId;
  channel: PlatformId;
  status: string;
  transport: "direct" | "zernio";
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

export interface UpsertChannelConnectionParams {
  workspaceId: string;
  provider: PlatformId;
  transport: "direct" | "zernio";
  status?: "connected" | "revoked" | "expired" | "error" | "pending";
  handle?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  instanceUrl?: string | null;
  scopes?: string[];
  expiresAt?: string | null;
  metaJson?: Record<string, unknown>;
  matchBy?: {
    metaKey?: string;
    metaValue?: string;
    instanceUrl?: string | null;
  };
  secrets?: {
    accessToken?: string;
    refreshToken?: string;
    appPassword?: string;
    clientSecret?: string;
    zernioApiKey?: string;
  };
}

export interface ConnectionsBridge {
  listConnections(workspaceId: string): Promise<PublicChannelConnection[]>;
  upsertChannelConnection(params: UpsertChannelConnectionParams): Promise<PublicChannelConnection>;
  getZernioApiKey(workspaceId: string): Promise<string | null>;
  saveZernioApiKey(workspaceId: string, apiKey: string): Promise<void>;
  disconnectConnection(workspaceId: string, connectionId: string): Promise<boolean>;
}

export type FullSupabaseBridge = SupabaseBridge & ConnectionsBridge;

export interface WorkspaceApiKeyAuth {
  id: string;
  workspaceId: string;
  actorUserId: string | null;
  scopes: McpScope[];
}

export interface TargetExecutionContext {
  target: PublishTargetRow;
  contentItem: ContentItemRow;
  variant: ContentVariantRow | null;
  media: PostMediaRow[];
  connection: IntegrationConnectionRow;
  credentials: ConnectionCredentials;
}

export interface SupabaseBridge {
  claimDueTargets(opts: {
    now: Date;
    limit: number;
    staleClaimMs: number;
  }): Promise<PublishTargetRow[]>;
  claimTargetById(opts: {
    targetId: string;
    now: Date;
    staleClaimMs: number;
  }): Promise<PublishTargetRow | null>;
  getTargetContext(workspaceId: string, targetId: string): Promise<TargetExecutionContext | null>;
  renewClaimLease(
    workspaceId: string,
    targetId: string,
    claimId: string,
    now: Date,
  ): Promise<void>;
  updateCheckpoint(
    workspaceId: string,
    targetId: string,
    claimId: string,
    checkpoint: PublishTargetCheckpoint,
  ): Promise<void>;
  markTargetPublished(
    workspaceId: string,
    targetId: string,
    claimId: string,
    opts: {
      remotePostId: string | null;
      remoteUrl: string | null;
      checkpointJson: PublishTargetCheckpoint;
      now: Date;
    },
  ): Promise<boolean>;
  markTargetFailed(
    workspaceId: string,
    targetId: string,
    claimId: string,
    opts: {
      status: "scheduled" | "processing_media" | "failed" | "ambiguous";
      nextRetryAt: string | null;
      errorCode: string | null;
      errorMessage: string;
      checkpointJson: PublishTargetCheckpoint;
      attemptCount?: number;
      now: Date;
    },
  ): Promise<boolean>;
  updateConnectionStatus(
    workspaceId: string,
    connectionId: string,
    status: string,
    metaPatch?: Record<string, unknown>,
  ): Promise<void>;
  coordinateOAuthRefresh(opts: {
    workspaceId: string;
    connection: IntegrationConnectionRow;
    currentCreds: ConnectionCredentials;
    refresh: (creds: ConnectionCredentials) => Promise<ConnectionCredentials>;
    isAuthError: (err: unknown) => boolean;
  }): Promise<ConnectionCredentials>;
  writeHeartbeat(opts: {
    workerId: string;
    now: Date;
    overdueCount: number;
    stuckCount: number;
  }): Promise<void>;
  getMediaMetaByKey(storageKey: string): Promise<{ mime: string; workspaceId: string } | null>;
  listRedactionRules?(
    workspaceId: string,
  ): Promise<Array<{ forbidden_term: string; substitute_term: string; is_active: boolean }>>;
  authenticateApiKey(rawKey: string): Promise<WorkspaceApiKeyAuth | null>;
  createMcpBackend(opts?: {
    appUrl?: string;
    onScheduleOrPublishTarget?: (targetId: string) => Promise<void>;
  }): McpBackendPort;
}

export interface SupabaseBridgeConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  apiKeyHmacSecret: string;
  fetchImpl?: typeof fetch;
  oauthClientCredentials?: Partial<
    Record<string, { clientId: string; clientSecret: string }>
  >;
}

const VALID_SCOPES = new Set<string>(MCP_SCOPES);

function isDueTarget(row: PublishTargetRow, nowMs: number, staleBeforeMs: number): boolean {
  if (row.remote_post_id) return false;
  if (row.status === "publishing") {
    const claimedAt = row.claimed_at ? Date.parse(row.claimed_at) : NaN;
    return Number.isFinite(claimedAt) && claimedAt <= staleBeforeMs;
  }
  if (row.status === "processing_media" || row.status === "scheduled") {
    const dueStr = row.next_retry_at ?? row.scheduled_for;
    if (!dueStr) return false;
    const dueMs = Date.parse(dueStr);
    return Number.isFinite(dueMs) && dueMs <= nowMs;
  }
  if (row.status === "pending") {
    if (!row.scheduled_for && !row.next_retry_at) return true;
    const dueStr = row.next_retry_at ?? row.scheduled_for;
    const dueMs = dueStr ? Date.parse(dueStr) : NaN;
    return Number.isFinite(dueMs) && dueMs <= nowMs;
  }
  return false;
}

const SECRET_META_KEYS = new Set([
  "zernioApiKey",
  "clientSecret",
  "accessToken",
  "refreshToken",
  "appPassword",
  "accessJwt",
  "refreshJwt",
  "refreshTokenRef",
  "appPasswordRef",
  "clientSecretRef",
  "zernioApiKeyRef",
]);

function sanitizeConnectionMeta(meta: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!meta || typeof meta !== "object") return {};
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (!SECRET_META_KEYS.has(key)) {
      clean[key] = value;
    }
  }
  return clean;
}

function serializePublicConnection(row: IntegrationConnectionRow): PublicChannelConnection {
  const provider: PlatformId = isPlatformId(row.provider) ? row.provider : "linkedin";
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    provider,
    channel: provider,
    status: row.status,
    transport: row.transport === "zernio" ? "zernio" : "direct",
    handle: row.handle ?? null,
    displayName: row.display_name ?? null,
    avatarUrl: row.avatar_url ?? null,
    instanceUrl: row.instance_url ?? null,
    scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : [],
    connectedAt: row.connected_at ?? null,
    expiresAt: row.expires_at ?? null,
    metaJson: sanitizeConnectionMeta(row.meta_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function zernioWorkspaceSecretName(workspaceId: string): string {
  return `zernio_api_key_${workspaceId}`;
}

export function createSupabaseBridge(config: SupabaseBridgeConfig): FullSupabaseBridge {
  const baseUrl = config.supabaseUrl.replace(/\/+$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;

  async function rest<T>(
    path: string,
    init: RequestInit & { prefer?: string } = {},
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("apikey", config.serviceRoleKey);
    headers.set("Authorization", `Bearer ${config.serviceRoleKey}`);
    headers.set("Content-Type", "application/json");
    if (init.prefer) headers.set("Prefer", init.prefer);

    const res = await fetchImpl(`${baseUrl}/rest/v1/${path}`, {
      ...init,
      headers,
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 400);
      throw new Error(`Supabase REST ${path} failed (${res.status}): ${body}`);
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  async function rpc<T>(fnName: string, args: Record<string, unknown>): Promise<T> {
    return rest<T>(`rpc/${fnName}`, {
      method: "POST",
      body: JSON.stringify(args),
    });
  }

  async function readVaultSecret(name: string): Promise<string | null> {
    try {
      const value = await rpc<string | null>("get_vault_secret", { secret_name: name });
      return typeof value === "string" && value ? value : null;
    } catch {
      return null;
    }
  }

  async function upsertVaultSecret(name: string, secret: string): Promise<void> {
    await rpc<unknown>("vault_upsert_secret", { name, secret });
  }

  async function loadConnectionCredentials(
    workspaceId: string,
    conn: IntegrationConnectionRow,
  ): Promise<ConnectionCredentials> {
    const meta = conn.meta_json ?? {};
    const provider = conn.provider;
    const tokenKey = conn.token_ref || `${provider}_token_${workspaceId}`;
    const refreshKey =
      typeof meta.refreshTokenRef === "string"
        ? meta.refreshTokenRef
        : `${provider}_refresh_token_${workspaceId}`;
    const appPasswordKey = typeof meta.appPasswordRef === "string" ? meta.appPasswordRef : null;
    const clientSecretKey = typeof meta.clientSecretRef === "string" ? meta.clientSecretRef : null;
    const zernioKeyName =
      typeof meta.zernioApiKeyRef === "string"
        ? meta.zernioApiKeyRef
        : conn.transport === "zernio"
          ? zernioWorkspaceSecretName(workspaceId)
          : null;
    const oauthDefaults = config.oauthClientCredentials?.[provider];

    const [accessToken, refreshToken, appPassword, clientSecret, zernioApiKey] = await Promise.all([
      readVaultSecret(tokenKey),
      readVaultSecret(refreshKey),
      appPasswordKey ? readVaultSecret(appPasswordKey) : Promise.resolve(null),
      clientSecretKey ? readVaultSecret(clientSecretKey) : Promise.resolve(null),
      zernioKeyName ? readVaultSecret(zernioKeyName) : Promise.resolve(null),
    ]);

    const snapshotSub =
      typeof conn.profile_snapshot?.sub === "string" ? conn.profile_snapshot.sub : undefined;
    const personUrn =
      typeof meta.personUrn === "string"
        ? meta.personUrn
        : snapshotSub
          ? `urn:li:person:${snapshotSub}`
          : undefined;

    return {
      accessToken: accessToken ?? undefined,
      refreshToken: refreshToken ?? undefined,
      ...(provider === "bluesky"
        ? {
            accessJwt: accessToken ?? undefined,
            refreshJwt: refreshToken ?? undefined,
            appPassword: appPassword ?? undefined,
          }
        : {}),
      expiresAt: conn.expires_at ? Date.parse(conn.expires_at) : undefined,
      scopes: Array.isArray(conn.scopes)
        ? conn.scopes
        : Array.isArray(meta.scopes)
          ? (meta.scopes as string[])
          : undefined,
      clientId:
        (typeof meta.clientId === "string" ? meta.clientId : undefined) ??
        oauthDefaults?.clientId,
      clientSecret:
        clientSecret ??
        (typeof meta.clientSecret === "string" ? meta.clientSecret : undefined) ??
        oauthDefaults?.clientSecret,
      instanceUrl: conn.instance_url ?? undefined,
      handle: conn.handle ?? undefined,
      personUrn,
      openIdSub: snapshotSub,
      threadsUserId:
        typeof meta.threadsUserId === "string" ? meta.threadsUserId : undefined,
      xUserId: typeof meta.xUserId === "string" ? meta.xUserId : undefined,
      did: typeof meta.did === "string" ? meta.did : undefined,
      pdsHost: typeof meta.pdsHost === "string" ? meta.pdsHost : undefined,
      zernioApiKey:
        zernioApiKey ??
        (typeof meta.zernioApiKey === "string" ? meta.zernioApiKey : undefined),
      zernioAccountId:
        typeof meta.zernioAccountId === "string" ? meta.zernioAccountId : undefined,
    };
  }

  async function tryClaimRow(
    row: PublishTargetRow,
    now: Date,
    staleBeforeIso: string,
  ): Promise<PublishTargetRow | null> {
    if (row.status === "ambiguous") {
      return null;
    }
    const claimId = crypto.randomUUID();
    const nowIso = now.toISOString();
    const nextAttempt = row.attempt_count + 1;
    const fence =
      row.status === "publishing"
        ? `status=eq.publishing&claimed_at=lte.${encodeURIComponent(staleBeforeIso)}`
        : `status=eq.${encodeURIComponent(row.status)}&claim_id=is.null`;

    const updated = await rest<PublishTargetRow[]>(
      `publish_targets?id=eq.${encodeURIComponent(row.id)}&workspace_id=eq.${encodeURIComponent(
        row.workspace_id,
      )}&remote_post_id=is.null&${fence}`,
      {
        method: "PATCH",
        prefer: "return=representation",
        body: JSON.stringify({
          status: "publishing",
          claim_id: claimId,
          claimed_at: nowIso,
          attempt_count: nextAttempt,
          updated_at: nowIso,
        }),
      },
    );
    return updated[0] ?? null;
  }

  return {
    async claimDueTargets({ now, limit, staleClaimMs }) {
      const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
      const nowMs = now.getTime();
      const staleBeforeIso = new Date(nowMs - staleClaimMs).toISOString();

      const candidates = await rest<PublishTargetRow[]>(
        `publish_targets?remote_post_id=is.null&status=in.(pending,scheduled,processing_media,publishing)&order=scheduled_for.asc.nullsfirst,created_at.asc&limit=${safeLimit * 2}`,
      );

      const claimed: PublishTargetRow[] = [];
      for (const row of candidates) {
        if (claimed.length >= safeLimit) break;
        if (!isDueTarget(row, nowMs, nowMs - staleClaimMs)) continue;
        const locked = await tryClaimRow(row, now, staleBeforeIso);
        if (locked) claimed.push(locked);
      }
      return claimed;
    },

    async claimTargetById({ targetId, now, staleClaimMs }) {
      const rows = await rest<PublishTargetRow[]>(
        `publish_targets?id=eq.${encodeURIComponent(targetId)}&limit=1`,
      );
      const row = rows[0];
      if (
        !row ||
        row.remote_post_id ||
        row.status === "published" ||
        row.status === "canceled" ||
        row.status === "ambiguous"
      ) {
        return null;
      }
      const nowMs = now.getTime();
      const staleBeforeIso = new Date(nowMs - staleClaimMs).toISOString();
      if (row.status === "publishing") {
        const claimedAt = row.claimed_at ? Date.parse(row.claimed_at) : NaN;
        if (!Number.isFinite(claimedAt) || claimedAt > nowMs - staleClaimMs) return null;
      }
      return tryClaimRow(row, now, staleBeforeIso);
    },

    async getTargetContext(workspaceId, targetId) {
      const targets = await rest<PublishTargetRow[]>(
        `publish_targets?id=eq.${encodeURIComponent(targetId)}&workspace_id=eq.${encodeURIComponent(
          workspaceId,
        )}&limit=1`,
      );
      const target = targets[0];
      if (!target) return null;

      const [items, conns, media] = await Promise.all([
        rest<ContentItemRow[]>(
          `content_items?id=eq.${encodeURIComponent(
            target.content_item_id,
          )}&workspace_id=eq.${encodeURIComponent(workspaceId)}&limit=1`,
        ),
        rest<IntegrationConnectionRow[]>(
          `integration_connections?id=eq.${encodeURIComponent(
            target.connection_id,
          )}&workspace_id=eq.${encodeURIComponent(workspaceId)}&limit=1`,
        ),
        rest<PostMediaRow[]>(
          `post_media?post_id=eq.${encodeURIComponent(
            target.content_item_id,
          )}&workspace_id=eq.${encodeURIComponent(
            workspaceId,
          )}&select=*,media_items(mime,size,remote_url)&order=position.asc`,
        ),
      ]);

      const contentItem = items[0];
      const connection = conns[0];
      if (!contentItem || !connection) return null;

      let variant: ContentVariantRow | null = null;
      if (target.variant_id) {
        const variants = await rest<ContentVariantRow[]>(
          `content_variants?id=eq.${encodeURIComponent(
            target.variant_id,
          )}&workspace_id=eq.${encodeURIComponent(workspaceId)}&limit=1`,
        );
        variant = variants[0] ?? null;
      } else {
        const variants = await rest<ContentVariantRow[]>(
          `content_variants?content_item_id=eq.${encodeURIComponent(
            target.content_item_id,
          )}&workspace_id=eq.${encodeURIComponent(
            workspaceId,
          )}&platform=eq.${encodeURIComponent(connection.provider)}&limit=1`,
        );
        variant = variants[0] ?? null;
      }

      const credentials = await loadConnectionCredentials(workspaceId, connection);
      return { target, contentItem, variant, media, connection, credentials };
    },

    async renewClaimLease(workspaceId, targetId, claimId, now) {
      const nowIso = now.toISOString();
      await rest(
        `publish_targets?id=eq.${encodeURIComponent(targetId)}&workspace_id=eq.${encodeURIComponent(
          workspaceId,
        )}&claim_id=eq.${encodeURIComponent(claimId)}&status=eq.publishing`,
        {
          method: "PATCH",
          body: JSON.stringify({ claimed_at: nowIso, updated_at: nowIso }),
        },
      );
    },

    async updateCheckpoint(workspaceId, targetId, claimId, checkpoint) {
      await rest(
        `publish_targets?id=eq.${encodeURIComponent(targetId)}&workspace_id=eq.${encodeURIComponent(
          workspaceId,
        )}&claim_id=eq.${encodeURIComponent(claimId)}&status=eq.publishing`,
        {
          method: "PATCH",
          body: JSON.stringify({
            checkpoint_json: checkpoint,
            updated_at: new Date().toISOString(),
          }),
        },
      );
    },

    async markTargetPublished(workspaceId, targetId, claimId, opts) {
      const nowIso = opts.now.toISOString();
      const updated = await rest<PublishTargetRow[]>(
        `publish_targets?id=eq.${encodeURIComponent(targetId)}&workspace_id=eq.${encodeURIComponent(
          workspaceId,
        )}&claim_id=eq.${encodeURIComponent(claimId)}&status=eq.publishing`,
        {
          method: "PATCH",
          prefer: "return=representation",
          body: JSON.stringify({
            status: "published",
            remote_post_id: opts.remotePostId,
            remote_url: opts.remoteUrl,
            checkpoint_json: opts.checkpointJson,
            next_retry_at: null,
            error_code: null,
            error_message: null,
            claim_id: null,
            claimed_at: null,
            updated_at: nowIso,
          }),
        },
      );
      return updated.length > 0;
    },

    async markTargetFailed(workspaceId, targetId, claimId, opts) {
      const nowIso = opts.now.toISOString();
      const updated = await rest<PublishTargetRow[]>(
        `publish_targets?id=eq.${encodeURIComponent(targetId)}&workspace_id=eq.${encodeURIComponent(
          workspaceId,
        )}&claim_id=eq.${encodeURIComponent(claimId)}&status=eq.publishing`,
        {
          method: "PATCH",
          prefer: "return=representation",
          body: JSON.stringify({
            status: opts.status,
            next_retry_at: opts.nextRetryAt,
            error_code: opts.errorCode,
            error_message: opts.errorMessage.slice(0, 1000),
            checkpoint_json: opts.checkpointJson,
            ...(opts.attemptCount !== undefined ? { attempt_count: opts.attemptCount } : {}),
            claim_id: null,
            claimed_at: null,
            updated_at: nowIso,
          }),
        },
      );
      return updated.length > 0;
    },

    async updateConnectionStatus(workspaceId, connectionId, status, metaPatch) {
      const existing = metaPatch
        ? await rest<IntegrationConnectionRow[]>(
            `integration_connections?id=eq.${encodeURIComponent(
              connectionId,
            )}&workspace_id=eq.${encodeURIComponent(workspaceId)}&limit=1`,
          )
        : [];
      const currentMeta = existing[0]?.meta_json ?? {};
      await rest(
        `integration_connections?id=eq.${encodeURIComponent(
          connectionId,
        )}&workspace_id=eq.${encodeURIComponent(workspaceId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status,
            ...(metaPatch ? { meta_json: { ...currentMeta, ...metaPatch } } : {}),
            updated_at: new Date().toISOString(),
          }),
        },
      );
    },

    /**
     * Coordinates OAuth token refresh purely in TypeScript/Workers without
     * Postgres outbound HTTP (`extensions.http_post`), using optimistic CAS on
     * `integration_connections.updated_at` + Vault persistence + stored-retry on
     * rotating refresh-token races.
     */
    async coordinateOAuthRefresh({
      workspaceId,
      connection,
      currentCreds,
      refresh,
      isAuthError,
    }) {
      const persist = async (
        nextCreds: ConnectionCredentials,
        expectedUpdatedAt: string,
      ): Promise<boolean> => {
        const provider = connection.provider;
        const meta = connection.meta_json ?? {};
        const tokenKey = connection.token_ref || `${provider}_token_${workspaceId}`;
        const refreshKey =
          typeof meta.refreshTokenRef === "string"
            ? meta.refreshTokenRef
            : `${provider}_refresh_token_${workspaceId}`;
        if (nextCreds.accessToken) {
          await upsertVaultSecret(tokenKey, nextCreds.accessToken);
        }
        if (nextCreds.refreshToken) {
          await upsertVaultSecret(refreshKey, nextCreds.refreshToken);
        }
        const nowIso = new Date().toISOString();
        const patched = await rest<IntegrationConnectionRow[]>(
          `integration_connections?id=eq.${encodeURIComponent(
            connection.id,
          )}&workspace_id=eq.${encodeURIComponent(
            workspaceId,
          )}&updated_at=eq.${encodeURIComponent(expectedUpdatedAt)}`,
          {
            method: "PATCH",
            prefer: "return=representation",
            body: JSON.stringify({
              status: "connected",
              expires_at: nextCreds.expiresAt
                ? new Date(nextCreds.expiresAt).toISOString()
                : connection.expires_at,
              updated_at: nowIso,
            }),
          },
        );
        return patched.length > 0;
      };

      try {
        const refreshed = await refresh(currentCreds);
        if (JSON.stringify(refreshed) === JSON.stringify(currentCreds)) {
          return currentCreds;
        }
        const wonCas = await persist(refreshed, connection.updated_at);
        if (wonCas) return refreshed;

        const latestRows = await rest<IntegrationConnectionRow[]>(
          `integration_connections?id=eq.${encodeURIComponent(
            connection.id,
          )}&workspace_id=eq.${encodeURIComponent(workspaceId)}&limit=1`,
        );
        const latestConn = latestRows[0];
        if (!latestConn) return refreshed;
        return loadConnectionCredentials(workspaceId, latestConn);
      } catch (err) {
        if (!isAuthError(err)) throw err;
        const latestRows = await rest<IntegrationConnectionRow[]>(
          `integration_connections?id=eq.${encodeURIComponent(
            connection.id,
          )}&workspace_id=eq.${encodeURIComponent(workspaceId)}&limit=1`,
        );
        const latestConn = latestRows[0];
        if (!latestConn || latestConn.updated_at === connection.updated_at) throw err;
        const latestCreds = await loadConnectionCredentials(workspaceId, latestConn);
        if (
          latestCreds.accessToken === currentCreds.accessToken &&
          latestCreds.refreshToken === currentCreds.refreshToken
        ) {
          throw err;
        }
        const retried = await refresh(latestCreds);
        if (JSON.stringify(retried) !== JSON.stringify(latestCreds)) {
          await persist(retried, latestConn.updated_at);
        }
        return retried;
      }
    },

    async writeHeartbeat({ workerId, now, overdueCount, stuckCount }) {
      const nowIso = now.toISOString();
      await rest("scheduler_heartbeats?on_conflict=worker_id", {
        method: "POST",
        prefer: "resolution=merge-duplicates",
        body: JSON.stringify({
          worker_id: workerId,
          last_ok_at: nowIso,
          overdue_count: overdueCount,
          stuck_count: stuckCount,
          updated_at: nowIso,
        }),
      });
    },

    async getMediaMetaByKey(storageKey) {
      const encodedKey = encodeURIComponent(storageKey);
      const rows = await rest<
        Array<{
          workspace_id: string;
          storage_key: string | null;
          cover_storage_key: string | null;
          media_items?: { mime: string } | null;
        }>
      >(
        `post_media?or=(storage_key.eq.${encodedKey},cover_storage_key.eq.${encodedKey})&select=workspace_id,storage_key,cover_storage_key,media_items(mime)&limit=1`,
      );
      const row = rows[0];
      if (!row) return null;
      const isCover = row.cover_storage_key === storageKey && row.storage_key !== storageKey;
      const lower = storageKey.toLowerCase();
      const coverMime = lower.endsWith(".png")
        ? "image/png"
        : lower.endsWith(".webp")
          ? "image/webp"
          : "image/jpeg";
      return {
        workspaceId: row.workspace_id,
        mime: isCover ? coverMime : (row.media_items?.mime ?? "application/octet-stream"),
      };
    },

    async listRedactionRules(workspaceId) {
      try {
        const rows = await rest<
          Array<{ forbidden_term: string; substitute_term: string; is_active: boolean }>
        >(
          `redaction_rules?workspace_id=eq.${encodeURIComponent(
            workspaceId,
          )}&is_active=eq.true&select=forbidden_term,substitute_term,is_active`,
        );
        return Array.isArray(rows) ? rows : [];
      } catch {
        return [];
      }
    },

    async authenticateApiKey(rawKey) {
      if (!rawKey || !config.apiKeyHmacSecret) return null;
      const keyHash = await hmacSha256Hex(config.apiKeyHmacSecret, rawKey);
      const rows = await rest<
        Array<{
          id: string;
          workspace_id: string;
          created_by: string | null;
          key_hash: string;
          scopes: string[];
          expires_at?: string | null;
        }>
      >(
        `workspace_api_keys?key_hash=eq.${encodeURIComponent(
          keyHash,
        )}&revoked_at=is.null&select=id,workspace_id,created_by,key_hash,scopes,expires_at&limit=1`,
      );
      const row = rows[0];
      if (!row || !timingSafeEqualStrings(row.key_hash, keyHash)) return null;
      if (row.expires_at) {
        const expiresAtMs = Date.parse(row.expires_at);
        if (!Number.isNaN(expiresAtMs) && expiresAtMs <= Date.now()) {
          return null;
        }
      }

      const scopes = (Array.isArray(row.scopes) ? row.scopes : []).filter((s): s is McpScope =>
        VALID_SCOPES.has(s),
      );
      await rest(
        `workspace_api_keys?id=eq.${encodeURIComponent(row.id)}&workspace_id=eq.${encodeURIComponent(
          row.workspace_id,
        )}`,
        {
          method: "PATCH",
          body: JSON.stringify({ last_used_at: new Date().toISOString() }),
        },
      ).catch(() => {});

      return {
        id: row.id,
        workspaceId: row.workspace_id,
        actorUserId: row.created_by,
        scopes,
      };
    },

    createMcpBackend(opts = {}): McpBackendPort {
      const appUrl = opts.appUrl ?? "";

      const toMcpConnection = (row: IntegrationConnectionRow): McpConnection => ({
        id: row.id,
        workspaceId: row.workspace_id,
        platform: row.provider,
        displayName: row.display_name,
        handle: row.handle,
        avatarUrl: row.avatar_url,
        instanceUrl: row.instance_url,
        status: row.status,
        metaJson: row.meta_json ?? {},
        createdAt: row.created_at,
      });

      const toMcpVariant = (row: ContentVariantRow): McpVariant => ({
        id: row.id,
        workspaceId: row.workspace_id,
        draftId: row.content_item_id,
        platform: row.platform,
        body: row.body,
        optionsJson: row.options_json ?? {},
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      });

      const toMcpTarget = (row: PublishTargetRow): McpTarget => ({
        id: row.id,
        workspaceId: row.workspace_id,
        draftId: row.content_item_id,
        connectionId: row.connection_id,
        variantId: row.variant_id,
        status: row.status,
        scheduledFor: row.scheduled_for,
        remotePostId: row.remote_post_id,
        remoteUrl: row.remote_url,
        errorMessage: row.error_message,
        attemptCount: row.attempt_count,
        jobId: row.claim_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      });

      const toMcpDraft = (
        item: ContentItemRow,
        variants: ContentVariantRow[],
        media: PostMediaRow[],
        targets: PublishTargetRow[],
        gateResults: ContentGateResultRow[] = [],
      ): McpDraft => {
        const matchedGate =
          (item.last_gate_result_id
            ? gateResults.find((g) => g.id === item.last_gate_result_id)
            : undefined) ?? gateResults[0];
        const gateStatus: McpDraft["gateStatus"] =
          matchedGate?.status === "approved"
            ? "approved"
            : matchedGate?.status === "failed"
              ? "failed"
              : "pending";
        return {
          id: item.id,
          workspaceId: item.workspace_id,
          userId: item.workspace_id,
          title: item.topic,
          baseBody: item.body,
          selectedConnectionIds: null,
          status: item.status,
          gateStatus,
          createdAt: item.created_at,
          updatedAt: item.updated_at,
          variants: variants.map(toMcpVariant),
          media: media.map((m) => ({
            id: m.id,
            draftId: m.post_id,
            storageKey: m.storage_key ?? "",
            mime: m.media_items?.mime ?? "application/octet-stream",
            size: m.media_items?.size ?? 0,
            width: m.width,
            height: m.height,
            altText: m.alt_text,
            sortOrder: m.position,
            segmentIndex: m.segment_index,
            createdAt: m.created_at,
          })),
          targets: targets.map(toMcpTarget),
        };
      };

      const findExistingManualTarget = async (
        workspaceId: string,
        contentItemId: string,
        connectionId: string,
      ): Promise<PublishTargetRow | null> => {
        const existing = await rest<PublishTargetRow[]>(
          `publish_targets?workspace_id=eq.${encodeURIComponent(
            workspaceId,
          )}&content_item_id=eq.${encodeURIComponent(
            contentItemId,
          )}&connection_id=eq.${encodeURIComponent(
            connectionId,
          )}&calendar_entry_id=is.null&order=created_at.desc&limit=1`,
        );
        return existing[0] ?? null;
      };

      const loadDraftRelations = async (workspaceId: string, itemId: string) =>
        Promise.all([
          rest<ContentVariantRow[]>(
            `content_variants?content_item_id=eq.${encodeURIComponent(
              itemId,
            )}&workspace_id=eq.${encodeURIComponent(workspaceId)}`,
          ),
          rest<PostMediaRow[]>(
            `post_media?post_id=eq.${encodeURIComponent(
              itemId,
            )}&workspace_id=eq.${encodeURIComponent(
              workspaceId,
            )}&select=*,media_items(mime,size,remote_url)&order=position.asc`,
          ),
          rest<PublishTargetRow[]>(
            `publish_targets?content_item_id=eq.${encodeURIComponent(
              itemId,
            )}&workspace_id=eq.${encodeURIComponent(workspaceId)}`,
          ),
          rest<ContentGateResultRow[]>(
            `content_gate_results?content_item_id=eq.${encodeURIComponent(
              itemId,
            )}&select=id,content_item_id,status,created_at&order=created_at.desc&limit=1`,
          ),
        ]);

      return {
        async listConnections(ctx: McpAuthContext) {
          const rows = await rest<IntegrationConnectionRow[]>(
            `integration_connections?workspace_id=eq.${encodeURIComponent(
              ctx.workspaceId,
            )}&order=created_at.asc`,
          );
          const platforms = new Set(rows.map((r) => r.provider));
          return {
            connections: rows.map(toMcpConnection),
            configured: {
              linkedin: platforms.has("linkedin"),
              threads: platforms.has("threads"),
              x: platforms.has("x"),
              bluesky: platforms.has("bluesky"),
              mastodon: platforms.has("mastodon"),
            },
            appUrl,
          };
        },

        async listDrafts(ctx: McpAuthContext, limit: number) {
          const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
          const items = await rest<ContentItemRow[]>(
            `content_items?workspace_id=eq.${encodeURIComponent(
              ctx.workspaceId,
            )}&order=updated_at.desc&limit=${safeLimit + 1}`,
          );
          const hasMore = items.length > safeLimit;
          const page = hasMore ? items.slice(0, safeLimit) : items;
          const drafts = await Promise.all(
            page.map(async (item) => {
              const [variants, media, targets, gateResults] = await loadDraftRelations(
                ctx.workspaceId,
                item.id,
              );
              return toMcpDraft(item, variants, media, targets, gateResults);
            }),
          );
          return { drafts, hasMore };
        },

        async getDraft(ctx: McpAuthContext, draftId: string) {
          const items = await rest<ContentItemRow[]>(
            `content_items?id=eq.${encodeURIComponent(
              draftId,
            )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}&limit=1`,
          );
          const item = items[0];
          if (!item) return null;
          const [variants, media, targets, gateResults] = await loadDraftRelations(
            ctx.workspaceId,
            item.id,
          );
          return { draft: toMcpDraft(item, variants, media, targets, gateResults) };
        },

        async createDraft(ctx: McpAuthContext, input) {
          const topic = (input.title || "Untitled draft").slice(0, 300);
          const rows = await rest<ContentItemRow[]>("content_items", {
            method: "POST",
            prefer: "return=representation",
            body: JSON.stringify({
              workspace_id: ctx.workspaceId,
              topic,
              body: input.baseBody ?? "",
              status: "draft",
              source: "user_written",
            }),
          });
          const item = rows[0];
          if (!item) throw new McpOperationError("Failed to create draft", 500);
          return { draft: toMcpDraft(item, [], [], []) };
        },

        async updateDraft(ctx: McpAuthContext, draftId, patch) {
          const bodyPatch: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
          };
          let contentModified = false;
          if (patch.title !== undefined && patch.title !== null) {
            bodyPatch.topic = patch.title.slice(0, 300);
            contentModified = true;
          }
          if (patch.baseBody !== undefined) {
            bodyPatch.body = patch.baseBody;
            contentModified = true;
          }
          if (contentModified) {
            // RF-05 / Content Gate: editing text invalidates prior approval/gate.
            bodyPatch.status = "draft";
            bodyPatch.last_gate_result_id = null;
          }
          const updated = await rest<ContentItemRow[]>(
            `content_items?id=eq.${encodeURIComponent(
              draftId,
            )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}`,
            {
              method: "PATCH",
              prefer: "return=representation",
              body: JSON.stringify(bodyPatch),
            },
          );
          if (!updated.length) throw new McpOperationError("Not found", 404);
          return { ok: true };
        },

        async duplicateDraft(ctx: McpAuthContext, draftId) {
          const current = await this.getDraft(ctx, draftId);
          if (!current) throw new McpOperationError("Not found", 404);
          const created = await this.createDraft(ctx, {
            title: current.draft.title,
            baseBody: current.draft.baseBody,
          });
          for (const v of current.draft.variants) {
            await this.setDraftVariant(ctx, created.draft.id, {
              platform: v.platform as McpPlatform,
              body: v.body,
              options: v.optionsJson,
            });
          }
          const reloaded = await this.getDraft(ctx, created.draft.id);
          return reloaded ?? created;
        },

        async deleteDraft(ctx: McpAuthContext, draftId) {
          await rest(
            `content_items?id=eq.${encodeURIComponent(
              draftId,
            )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}`,
            { method: "DELETE" },
          );
          return { ok: true };
        },

        async setDraftVariant(ctx: McpAuthContext, draftId, input) {
          const nowIso = new Date().toISOString();
          const rows = await rest<ContentVariantRow[]>(
            "content_variants?on_conflict=content_item_id,platform",
            {
              method: "POST",
              prefer: "resolution=merge-duplicates,return=representation",
              body: JSON.stringify({
                workspace_id: ctx.workspaceId,
                content_item_id: draftId,
                platform: input.platform,
                body: input.body ?? null,
                options_json: input.options ?? {},
                updated_at: nowIso,
              }),
            },
          );
          const variant = rows[0];
          if (!variant) throw new McpOperationError("Failed to save variant", 500);
          // RF-05 / Content Gate: modifying a variant resets parent item back to draft.
          await rest<ContentItemRow[]>(
            `content_items?id=eq.${encodeURIComponent(
              draftId,
            )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}`,
            {
              method: "PATCH",
              body: JSON.stringify({
                status: "draft",
                last_gate_result_id: null,
                updated_at: nowIso,
              }),
            },
          );
          return { variant: toMcpVariant(variant) };
        },

        async deleteDraftVariant(ctx: McpAuthContext, draftId, platform) {
          await rest(
            `content_variants?content_item_id=eq.${encodeURIComponent(
              draftId,
            )}&workspace_id=eq.${encodeURIComponent(
              ctx.workspaceId,
            )}&platform=eq.${encodeURIComponent(platform)}`,
            { method: "DELETE" },
          );
          return { ok: true };
        },

        async publishDraft(ctx: McpAuthContext, draftId, input) {
          const conns = await rest<IntegrationConnectionRow[]>(
            `integration_connections?workspace_id=eq.${encodeURIComponent(
              ctx.workspaceId,
            )}&status=eq.connected`,
          );
          const connById = new Map(conns.map((c) => [c.id, c]));
          const uniqueConnectionIds = [...new Set(input.connectionIds)];
          const results = [];
          for (const connectionId of uniqueConnectionIds) {
            const conn = connById.get(connectionId);
            if (!conn) throw new McpOperationError("Connection not found", 404);

            const existing = await findExistingManualTarget(ctx.workspaceId, draftId, connectionId);
            if (existing) {
              if (existing.status === "published" || Boolean(existing.remote_post_id)) {
                results.push({
                  targetId: existing.id,
                  connectionId: conn.id,
                  platform: conn.provider,
                  handle: conn.handle,
                  displayName: conn.display_name,
                  status: existing.status,
                  permalink: existing.remote_url ?? null,
                  error: existing.error_message ?? null,
                  skipped: true,
                });
                continue;
              }
              if (existing.status === "ambiguous") {
                results.push({
                  targetId: existing.id,
                  connectionId: conn.id,
                  platform: conn.provider,
                  handle: conn.handle,
                  displayName: conn.display_name,
                  status: "ambiguous",
                  permalink: existing.remote_url ?? null,
                  error:
                    existing.error_message ??
                    "Ambiguous delivery state requires manual verification",
                  skipped: true,
                });
                continue;
              }
              if (existing.status === "publishing" || existing.status === "processing_media") {
                results.push({
                  targetId: existing.id,
                  connectionId: conn.id,
                  platform: conn.provider,
                  handle: conn.handle,
                  displayName: conn.display_name,
                  status: existing.status,
                  permalink: existing.remote_url ?? null,
                  error: existing.error_message ?? null,
                  skipped: true,
                  inFlight: true,
                });
                continue;
              }
            }

            let target: PublishTargetRow | undefined;
            if (existing) {
              const patched = await rest<PublishTargetRow[]>(
                `publish_targets?id=eq.${encodeURIComponent(
                  existing.id,
                )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}`,
                {
                  method: "PATCH",
                  prefer: "return=representation",
                  body: JSON.stringify({
                    status: "pending",
                    scheduled_for: null,
                    next_retry_at: null,
                    error_code: null,
                    error_message: null,
                    claim_id: null,
                    claimed_at: null,
                    updated_at: new Date().toISOString(),
                  }),
                },
              );
              target = patched[0] ?? existing;
            } else {
              const inserted = await rest<PublishTargetRow[]>("publish_targets", {
                method: "POST",
                prefer: "return=representation",
                body: JSON.stringify({
                  workspace_id: ctx.workspaceId,
                  content_item_id: draftId,
                  connection_id: connectionId,
                  status: "pending",
                }),
              });
              target = inserted[0];
            }

            if (target && opts.onScheduleOrPublishTarget) {
              await opts.onScheduleOrPublishTarget(target.id);
            }
            const refreshed = target
              ? (
                  await rest<PublishTargetRow[]>(
                    `publish_targets?id=eq.${encodeURIComponent(
                      target.id,
                    )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}&limit=1`,
                  )
                )[0]
              : undefined;
            results.push({
              targetId: target?.id ?? "",
              connectionId: conn.id,
              platform: conn.provider,
              handle: conn.handle,
              displayName: conn.display_name,
              status: refreshed?.status ?? target?.status ?? "pending",
              permalink: refreshed?.remote_url ?? null,
              error: refreshed?.error_message ?? null,
              skipped: false,
            });
          }
          const draft = await this.getDraft(ctx, draftId);
          return { results, draft: draft?.draft ?? null };
        },

        async scheduleDraft(ctx: McpAuthContext, draftId, input) {
          const conns = await rest<IntegrationConnectionRow[]>(
            `integration_connections?workspace_id=eq.${encodeURIComponent(
              ctx.workspaceId,
            )}&status=eq.connected`,
          );
          const connIds = new Set(conns.map((c) => c.id));
          const uniqueConnectionIds = [...new Set(input.connectionIds)];
          for (const connectionId of uniqueConnectionIds) {
            if (!connIds.has(connectionId)) {
              throw new McpOperationError("Connection not found", 404);
            }
          }

          if (input.cancelOthers) {
            const existingTargets = await rest<PublishTargetRow[]>(
              `publish_targets?workspace_id=eq.${encodeURIComponent(
                ctx.workspaceId,
              )}&content_item_id=eq.${encodeURIComponent(
                draftId,
              )}&remote_post_id=is.null&status=in.(pending,scheduled)`,
            );
            const selectedSet = new Set(uniqueConnectionIds);
            await Promise.all(
              existingTargets
                .filter((t) => !selectedSet.has(t.connection_id))
                .map((t) =>
                  rest(
                    `publish_targets?id=eq.${encodeURIComponent(
                      t.id,
                    )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}`,
                    {
                      method: "PATCH",
                      body: JSON.stringify({
                        status: "canceled",
                        scheduled_for: null,
                        next_retry_at: null,
                        claim_id: null,
                        claimed_at: null,
                      }),
                    },
                  ),
                ),
            );
          }

          const scheduledTargets = await Promise.all(
            uniqueConnectionIds.map(async (connectionId) => {
              const existing = await findExistingManualTarget(
                ctx.workspaceId,
                draftId,
                connectionId,
              );
              if (existing) {
                if (
                  existing.status === "published" ||
                  Boolean(existing.remote_post_id) ||
                  existing.status === "ambiguous" ||
                  existing.status === "publishing" ||
                  existing.status === "processing_media"
                ) {
                  return existing;
                }
                const patched = await rest<PublishTargetRow[]>(
                  `publish_targets?id=eq.${encodeURIComponent(
                    existing.id,
                  )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}`,
                  {
                    method: "PATCH",
                    prefer: "return=representation",
                    body: JSON.stringify({
                      status: "scheduled",
                      scheduled_for: input.runAt,
                      next_retry_at: null,
                      error_code: null,
                      error_message: null,
                      claim_id: null,
                      claimed_at: null,
                      updated_at: new Date().toISOString(),
                    }),
                  },
                );
                return patched[0] ?? existing;
              }
              const rows = await rest<PublishTargetRow[]>("publish_targets", {
                method: "POST",
                prefer: "return=representation",
                body: JSON.stringify({
                  workspace_id: ctx.workspaceId,
                  content_item_id: draftId,
                  connection_id: connectionId,
                  status: "scheduled",
                  scheduled_for: input.runAt,
                }),
              });
              return rows[0]!;
            }),
          );
          return {
            targets: scheduledTargets.map(toMcpTarget),
            scheduledFor: input.runAt,
          };
        },

        async listQueue(ctx: McpAuthContext, limit: number) {
          const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
          const targets = await rest<PublishTargetRow[]>(
            `publish_targets?workspace_id=eq.${encodeURIComponent(
              ctx.workspaceId,
            )}&order=scheduled_for.asc.nullslast,updated_at.desc&limit=${safeLimit + 1}`,
          );
          const hasMore = targets.length > safeLimit;
          const page = hasMore ? targets.slice(0, safeLimit) : targets;
          const items: McpQueueTarget[] = [];
          for (const t of page) {
            const [draftRows, connRows] = await Promise.all([
              rest<ContentItemRow[]>(
                `content_items?id=eq.${encodeURIComponent(
                  t.content_item_id,
                )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}&limit=1`,
              ),
              rest<IntegrationConnectionRow[]>(
                `integration_connections?id=eq.${encodeURIComponent(
                  t.connection_id,
                )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}&limit=1`,
              ),
            ]);
            const d = draftRows[0];
            const c = connRows[0];
            if (!d || !c) continue;
            items.push({
              id: t.id,
              workspaceId: t.workspace_id,
              status: t.status,
              scheduledFor: t.scheduled_for,
              updatedAt: t.updated_at,
              remoteUrl: t.remote_url,
              errorMessage: t.error_message,
              draft: {
                id: d.id,
                title: d.topic,
                baseBody: d.body,
                status: d.status,
                media: [],
              },
              connection: {
                id: c.id,
                platform: c.provider,
                handle: c.handle,
                displayName: c.display_name,
                avatarUrl: c.avatar_url,
                status: c.status,
              },
            });
          }
          return { targets: items, hasMore };
        },

        async getTarget(ctx: McpAuthContext, targetId: string) {
          const rows = await rest<PublishTargetRow[]>(
            `publish_targets?id=eq.${encodeURIComponent(
              targetId,
            )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}&limit=1`,
          );
          const row = rows[0];
          if (!row) return null;
          return { target: toMcpTarget(row) };
        },

        async cancelDelivery(ctx: McpAuthContext, targetId: string) {
          const rows = await rest<PublishTargetRow[]>(
            `publish_targets?id=eq.${encodeURIComponent(
              targetId,
            )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}&remote_post_id=is.null`,
            {
              method: "PATCH",
              prefer: "return=representation",
              body: JSON.stringify({
                status: "canceled",
                scheduled_for: null,
                next_retry_at: null,
                claim_id: null,
                claimed_at: null,
              }),
            },
          );
          if (!rows[0]) throw new McpOperationError("Not found", 404);
          return { target: toMcpTarget(rows[0]) };
        },

        async retryDelivery(ctx: McpAuthContext, targetId: string) {
          const rows = await rest<PublishTargetRow[]>(
            `publish_targets?id=eq.${encodeURIComponent(
              targetId,
            )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}&limit=1`,
          );
          const existing = rows[0];
          if (!existing) throw new McpOperationError("Not found", 404);
          if (existing.status === "ambiguous") {
            throw new McpOperationError(
              "Cannot retry delivery target in 'ambiguous' state: manual verification is required.",
              409,
              {
                code: "AMBIGUOUS_TARGET",
                targetId: existing.id,
                targetStatus: existing.status,
              },
            );
          }
          if (existing.remote_post_id || existing.status === "published") {
            return {
              status: "published",
              remotePostId: existing.remote_post_id ?? undefined,
              skipped: true,
            };
          }
          const draftRes = await this.getDraft(ctx, existing.content_item_id);
          if (!draftRes) throw new McpOperationError("Not found", 404);
          if (!["approved", "scheduled"].includes(draftRes.draft.status)) {
            throw new McpOperationError(
              `RF-05 blocked retry: draft '${draftRes.draft.id}' has status '${draftRes.draft.status}'.`,
              409,
              {
                code: "RF05_APPROVAL_REQUIRED",
                draftId: draftRes.draft.id,
                draftStatus: draftRes.draft.status,
              },
            );
          }
          if (draftRes.draft.gateStatus !== "approved") {
            const gateStatus = draftRes.draft.gateStatus ?? "pending";
            throw new McpOperationError(
              `RF-05 / Content Gate blocked retry: gate status is '${gateStatus}'.`,
              409,
              {
                code: "CONTENT_GATE_REQUIRED",
                draftId: draftRes.draft.id,
                gateStatus,
              },
            );
          }
          await rest(
            `publish_targets?id=eq.${encodeURIComponent(
              targetId,
            )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}`,
            {
              method: "PATCH",
              body: JSON.stringify({
                status: "pending",
                scheduled_for: null,
                next_retry_at: null,
                attempt_count: 0,
                error_code: null,
                error_message: null,
                claim_id: null,
                claimed_at: null,
              }),
            },
          );
          if (opts.onScheduleOrPublishTarget) {
            await opts.onScheduleOrPublishTarget(targetId);
          }
          return { status: "pending" };
        },

        async rescheduleDelivery(ctx: McpAuthContext, targetId: string, input) {
          const rows = await rest<PublishTargetRow[]>(
            `publish_targets?id=eq.${encodeURIComponent(
              targetId,
            )}&workspace_id=eq.${encodeURIComponent(ctx.workspaceId)}&remote_post_id=is.null`,
            {
              method: "PATCH",
              prefer: "return=representation",
              body: JSON.stringify({
                status: "scheduled",
                scheduled_for: input.runAt,
                next_retry_at: null,
                attempt_count: 0,
                error_code: null,
                error_message: null,
              }),
            },
          );
          if (!rows[0]) throw new McpOperationError("Not found", 404);
          return { ok: true, scheduledFor: input.runAt };
        },
      };
    },

    async listConnections(workspaceId) {
      const rows = await rest<IntegrationConnectionRow[]>(
        `integration_connections?workspace_id=eq.${encodeURIComponent(
          workspaceId,
        )}&select=id,workspace_id,provider,status,transport,handle,display_name,avatar_url,instance_url,scopes,meta_json,connected_at,expires_at,created_at,updated_at&order=created_at.asc`,
      );
      return rows.map(serializePublicConnection);
    },

    async upsertChannelConnection(params) {
      const { workspaceId, provider, transport } = params;
      const status = params.status ?? "connected";
      const handle = params.handle?.trim() || null;
      const displayName = params.displayName?.trim() || handle;
      const instanceUrl = params.instanceUrl?.trim() || null;
      const nowIso = new Date().toISOString();

      const existingRows = await rest<IntegrationConnectionRow[]>(
        `integration_connections?workspace_id=eq.${encodeURIComponent(
          workspaceId,
        )}&provider=eq.${encodeURIComponent(provider)}&order=created_at.asc`,
      );

      let existing: IntegrationConnectionRow | undefined;
      if (transport === "zernio") {
        const zernioAccountId = params.matchBy?.metaValue;
        existing = existingRows.find(
          (row) =>
            (row.transport === "zernio" || isZernioConnection(row.meta_json)) &&
            (!zernioAccountId || row.meta_json?.zernioAccountId === zernioAccountId),
        );
      } else {
        const directRows = existingRows.filter(
          (row) => row.transport !== "zernio" && !isZernioConnection(row.meta_json),
        );
        if (params.matchBy?.metaKey && params.matchBy.metaValue) {
          const { metaKey, metaValue } = params.matchBy;
          existing = directRows.find((row) => row.meta_json?.[metaKey] === metaValue);
        }
        if (!existing && provider === "mastodon" && instanceUrl) {
          const normInst = instanceUrl.toLowerCase();
          existing = directRows.find(
            (row) =>
              (row.instance_url ?? "").toLowerCase() === normInst &&
              (!handle || !row.handle || row.handle.toLowerCase() === handle.toLowerCase()),
          );
        }
        if (!existing && handle) {
          const lowerHandle = handle.toLowerCase();
          existing = directRows.find((row) => row.handle?.toLowerCase() === lowerHandle);
        }
      }

      const connectionId = existing?.id ?? crypto.randomUUID();
      const existingMeta = existing?.meta_json ?? {};
      const nextMeta: Record<string, unknown> = {
        ...existingMeta,
        ...(params.metaJson ?? {}),
      };
      if (transport === "zernio") {
        nextMeta.provider = "zernio";
      }

      let tokenRef =
        existing?.token_ref && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existing.token_ref)
          ? existing.token_ref
          : null;

      if (params.secrets?.accessToken) {
        tokenRef = tokenRef ?? `channel_token_${workspaceId}_${connectionId}`;
        await upsertVaultSecret(tokenRef, params.secrets.accessToken);
      }
      if (params.secrets?.refreshToken) {
        const refreshRef =
          typeof existingMeta.refreshTokenRef === "string"
            ? existingMeta.refreshTokenRef
            : `channel_refresh_${workspaceId}_${connectionId}`;
        await upsertVaultSecret(refreshRef, params.secrets.refreshToken);
        nextMeta.refreshTokenRef = refreshRef;
      }
      if (params.secrets?.appPassword) {
        const appPasswordRef =
          typeof existingMeta.appPasswordRef === "string"
            ? existingMeta.appPasswordRef
            : `channel_app_password_${workspaceId}_${connectionId}`;
        await upsertVaultSecret(appPasswordRef, params.secrets.appPassword);
        nextMeta.appPasswordRef = appPasswordRef;
      }
      if (params.secrets?.clientSecret) {
        const clientSecretRef =
          typeof existingMeta.clientSecretRef === "string"
            ? existingMeta.clientSecretRef
            : `channel_client_secret_${workspaceId}_${connectionId}`;
        await upsertVaultSecret(clientSecretRef, params.secrets.clientSecret);
        nextMeta.clientSecretRef = clientSecretRef;
      }
      if (params.secrets?.zernioApiKey) {
        const zernioRef = zernioWorkspaceSecretName(workspaceId);
        await upsertVaultSecret(zernioRef, params.secrets.zernioApiKey);
        nextMeta.zernioApiKeyRef = zernioRef;
      } else if (transport === "zernio" && typeof nextMeta.zernioApiKeyRef !== "string") {
        nextMeta.zernioApiKeyRef = zernioWorkspaceSecretName(workspaceId);
      }

      // Never persist plaintext secrets inside meta_json.
      for (const secretKey of SECRET_META_KEYS) {
        if (
          secretKey !== "refreshTokenRef" &&
          secretKey !== "appPasswordRef" &&
          secretKey !== "clientSecretRef" &&
          secretKey !== "zernioApiKeyRef"
        ) {
          delete nextMeta[secretKey];
        }
      }

      const rowPayload = {
        workspace_id: workspaceId,
        provider,
        status,
        transport,
        handle,
        display_name: displayName,
        avatar_url: params.avatarUrl ?? existing?.avatar_url ?? null,
        instance_url: instanceUrl,
        scopes: params.scopes ?? existing?.scopes ?? [],
        token_ref: tokenRef,
        connected_at: status === "connected" ? nowIso : (existing?.connected_at ?? null),
        expires_at: params.expiresAt !== undefined ? params.expiresAt : (existing?.expires_at ?? null),
        meta_json: nextMeta,
        updated_at: nowIso,
      };

      let savedRows: IntegrationConnectionRow[];
      if (existing) {
        savedRows = await rest<IntegrationConnectionRow[]>(
          `integration_connections?id=eq.${encodeURIComponent(
            existing.id,
          )}&workspace_id=eq.${encodeURIComponent(workspaceId)}`,
          {
            method: "PATCH",
            prefer: "return=representation",
            body: JSON.stringify(rowPayload),
          },
        );
      } else {
        savedRows = await rest<IntegrationConnectionRow[]>("integration_connections", {
          method: "POST",
          prefer: "return=representation",
          body: JSON.stringify({
            id: connectionId,
            ...rowPayload,
            created_at: nowIso,
          }),
        });
      }

      const saved = savedRows[0];
      if (!saved) {
        throw new Error("Failed to persist integration connection");
      }
      return serializePublicConnection(saved);
    },

    async getZernioApiKey(workspaceId) {
      return readVaultSecret(zernioWorkspaceSecretName(workspaceId));
    },

    async saveZernioApiKey(workspaceId, apiKey) {
      const trimmed = apiKey.trim();
      if (!trimmed) {
        throw new Error("Zernio API key cannot be empty");
      }
      await upsertVaultSecret(zernioWorkspaceSecretName(workspaceId), trimmed);
    },

    async disconnectConnection(workspaceId, connectionId) {
      const rows = await rest<IntegrationConnectionRow[]>(
        `integration_connections?id=eq.${encodeURIComponent(
          connectionId,
        )}&workspace_id=eq.${encodeURIComponent(workspaceId)}&limit=1`,
      );
      const existing = rows[0];
      if (!existing) return false;

      const meta = existing.meta_json ?? {};
      const secretRefs = [
        existing.token_ref,
        typeof meta.refreshTokenRef === "string" ? meta.refreshTokenRef : null,
        typeof meta.appPasswordRef === "string" ? meta.appPasswordRef : null,
        typeof meta.clientSecretRef === "string" ? meta.clientSecretRef : null,
      ].filter((ref): ref is string => Boolean(ref));

      await Promise.all(
        secretRefs.map((ref) => upsertVaultSecret(ref, "").catch(() => undefined)),
      );

      await rest(
        `integration_connections?id=eq.${encodeURIComponent(
          connectionId,
        )}&workspace_id=eq.${encodeURIComponent(workspaceId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status: "revoked",
            token_ref: null,
            oauth_state: null,
            code_verifier: null,
            updated_at: new Date().toISOString(),
          }),
        },
      );
      return true;
    },
  };
}
