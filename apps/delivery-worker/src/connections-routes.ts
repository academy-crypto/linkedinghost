/**
 * Multichannel connection management routes for delivery-worker:
 * - Direct OAuth 2.0 PKCE for X
 * - Direct OAuth 2.0 for Threads
 * - Direct Mastodon dynamic app registration + OAuth 2.0
 * - Direct Bluesky AT Protocol session login
 * - Zernio API key storage, account listing, hosted OAuth connect, and import
 *
 * Derived in part from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import {
  base64ToBytes,
  blueskyCreateSession,
  bytesToBase64,
  codeChallenge,
  connectUrl,
  fromZernioPlatform,
  generateCodeVerifier,
  isPlatformId,
  isZernioAccountDead,
  listAccounts,
  listProfiles,
  mastodonAuthorizeUrl,
  mastodonExchangeCode,
  mastodonRegisterApp,
  probePublishAccess,
  ProviderError,
  sanitizeBlueskyPdsHost,
  sanitizeMastodonInstanceUrl,
  threadsAuthorizeUrl,
  threadsExchangeCode,
  toZernioPlatform,
  utf8Bytes,
  xAuthorizeUrl,
  xExchangeCode,
  zernioApiMessage,
  zernioProfileId,
  type PlatformId,
  type ZernioAccount,
} from "@ghost/publishers";
import { authenticateWorkspaceUser, isHttpAuthError } from "./auth-user.js";
import { hmacSha256Hex, timingSafeEqualStrings } from "./media-store.js";
import type { MediaUploadEnv } from "./media-uploads.js";
import type { ConnectionsBridge, PublicChannelConnection } from "./supabase-bridge.js";

export const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

export interface ConnectionsEnv extends MediaUploadEnv {
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  THREADS_APP_ID?: string;
  THREADS_APP_SECRET?: string;
  ZERNIO_API_KEY?: string;
  API_KEY_HMAC_SECRET?: string;
  PUBLIC_APP_URL?: string;
  PUBLIC_BASE_URL?: string;
  MEDIA_SIGNING_SECRET?: string;
  INTERNAL_TICK_SECRET?: string;
  CORS_ALLOWED_ORIGINS?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface ImportableZernioAccount {
  accountId: string;
  id: string;
  channel: PlatformId;
  platform: PlatformId;
  profileId: string;
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  needsReconnection: boolean;
  alreadyImported: boolean;
  imported: boolean;
}

interface OAuthStatePayload {
  channel: "x" | "threads" | "mastodon" | "zernio";
  workspaceId: string;
  userId: string;
  returnTo: string;
  exp: number;
  codeVerifier?: string;
  instanceUrl?: string;
  clientId?: string;
  clientSecret?: string;
  profileId?: string;
  targetChannel?: PlatformId;
}

function jsonError(status: number, error: string, code?: string): Response {
  return Response.json(code ? { error, code } : { error }, { status });
}

function resolveStateSecret(env: ConnectionsEnv): string {
  return (
    env.MEDIA_SIGNING_SECRET?.trim() ||
    env.API_KEY_HMAC_SECRET?.trim() ||
    env.INTERNAL_TICK_SECRET?.trim() ||
    ""
  );
}

function resolveWorkerBaseUrl(env: ConnectionsEnv, url: URL): string {
  return (env.PUBLIC_BASE_URL?.trim() || url.origin).replace(/\/+$/, "");
}

function resolveFrontendBaseUrl(env: ConnectionsEnv, url: URL): string {
  return (env.PUBLIC_APP_URL?.trim() || env.PUBLIC_BASE_URL?.trim() || url.origin).replace(
    /\/+$/,
    "",
  );
}

function isAllowedReturnOrigin(candidate: URL, env: ConnectionsEnv, requestUrl: URL): boolean {
  const configured = [env.PUBLIC_APP_URL, env.PUBLIC_BASE_URL, requestUrl.origin]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v));

  for (const base of configured) {
    try {
      if (new URL(base).origin === candidate.origin) return true;
    } catch {
      // Ignore malformed env origin.
    }
  }

  const corsAllowed = (env.CORS_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (corsAllowed.includes(candidate.origin)) return true;

  if (
    candidate.protocol === "http:" &&
    (candidate.hostname === "localhost" || candidate.hostname === "127.0.0.1")
  ) {
    return true;
  }
  if (
    candidate.protocol === "tauri:" ||
    (candidate.protocol === "https:" && candidate.hostname === "tauri.localhost")
  ) {
    return true;
  }

  return false;
}

function sanitizeReturnTo(
  rawReturnTo: string | null | undefined,
  env: ConnectionsEnv,
  requestUrl: URL,
): string {
  const frontendBase = resolveFrontendBaseUrl(env, requestUrl);
  const fallback = `${frontendBase}/settings`;
  const trimmed = rawReturnTo?.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return `${frontendBase}${trimmed}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (isAllowedReturnOrigin(parsed, env, requestUrl)) {
      return parsed.toString();
    }
  } catch {
    // Fall back to safe default.
  }
  return fallback;
}

function appendQueryParam(targetUrl: string, key: string, value: string): string {
  const url = new URL(targetUrl);
  url.searchParams.set(key, value);
  return url.toString();
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error("Invalid state encoding");
  }
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return base64ToBytes(b64);
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", utf8Bytes(`oauth-state:${secret}`) as BufferSource);
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function sealOAuthState(
  payload: OAuthStatePayload,
  secret: string,
): Promise<string> {
  if (!secret) {
    throw new Error("OAuth state signing secret is not configured");
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(secret);
  const plaintext = utf8Bytes(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, aesKey, plaintext as BufferSource),
  );
  const body = `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(ciphertext)}`;
  const mac = await hmacSha256Hex(secret, body);
  return `${body}.${mac}`;
}

export async function openOAuthState(
  token: string | null | undefined,
  expectedChannel: OAuthStatePayload["channel"],
  secret: string,
  nowMs = Date.now(),
): Promise<OAuthStatePayload> {
  if (!secret) {
    throw new Error("OAuth state signing secret is not configured");
  }
  if (!token) {
    throw new Error("Missing OAuth state");
  }
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid OAuth state");
  }
  const body = `${parts[0]}.${parts[1]}.${parts[2]}`;
  const expectedMac = await hmacSha256Hex(secret, body);
  if (!timingSafeEqualStrings(parts[3]!, expectedMac)) {
    throw new Error("OAuth state signature mismatch");
  }

  const iv = base64UrlToBytes(parts[1]!);
  const ciphertext = base64UrlToBytes(parts[2]!);
  const aesKey = await deriveAesKey(secret);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    aesKey,
    ciphertext as BufferSource,
  );
  const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as Partial<OAuthStatePayload>;
  if (
    !parsed ||
    parsed.channel !== expectedChannel ||
    typeof parsed.workspaceId !== "string" ||
    !parsed.workspaceId ||
    typeof parsed.userId !== "string" ||
    !parsed.userId ||
    typeof parsed.returnTo !== "string" ||
    typeof parsed.exp !== "number"
  ) {
    throw new Error("Malformed OAuth state payload");
  }
  if (parsed.exp <= nowMs) {
    throw new Error("OAuth state expired — start the connection again");
  }
  return parsed as OAuthStatePayload;
}

function wantsJsonResponse(request: Request, url: URL): boolean {
  if (url.searchParams.get("mode") === "json") return true;
  const accept = (request.headers.get("Accept") ?? "").toLowerCase();
  return accept.includes("application/json");
}

function zernioHandleOf(account: ZernioAccount): string | null {
  const handle = (account.username ?? "").replace(/^@/, "").trim();
  return handle || null;
}

export function toImportableZernioAccount(
  account: ZernioAccount,
  importedIds: Set<string>,
): ImportableZernioAccount | null {
  const platform = fromZernioPlatform(account.platform);
  if (!platform || account.enabled === false) return null;
  const handle = zernioHandleOf(account);
  const imported = importedIds.has(account._id);
  return {
    accountId: account._id,
    id: account._id,
    channel: platform,
    platform,
    profileId: zernioProfileId(account),
    handle,
    displayName: account.displayName?.trim() || handle,
    avatarUrl: account.profilePicture || null,
    needsReconnection: isZernioAccountDead(account),
    alreadyImported: imported,
    imported,
  };
}

function zernioKeyProblemResponse(err: unknown): Response | null {
  if (!(err instanceof ProviderError)) return null;
  if (err.code === "auth") {
    return jsonError(400, "Zernio rejected this API key");
  }
  if (err.status === 403) {
    return jsonError(400, `This Zernio API key cannot be used here: ${zernioApiMessage(err)}`);
  }
  return null;
}

async function readJsonBody<T extends Record<string, unknown>>(request: Request): Promise<T | null> {
  try {
    const parsed = (await request.json()) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}

async function upsertZernioAccountConnection(opts: {
  bridge: ConnectionsBridge;
  workspaceId: string;
  apiKey: string;
  account: ZernioAccount;
}): Promise<PublicChannelConnection> {
  const platform = fromZernioPlatform(opts.account.platform);
  if (!platform) {
    throw new ProviderError(`Unsupported Zernio platform ${opts.account.platform}`, { status: 400 });
  }
  const handle = zernioHandleOf(opts.account);
  const profileId = zernioProfileId(opts.account);
  const status = isZernioAccountDead(opts.account) ? "expired" : "connected";

  return opts.bridge.upsertChannelConnection({
    workspaceId: opts.workspaceId,
    provider: platform,
    transport: "zernio",
    status,
    handle,
    displayName: opts.account.displayName?.trim() || handle,
    avatarUrl: opts.account.profilePicture || null,
    matchBy: {
      metaKey: "zernioAccountId",
      metaValue: opts.account._id,
    },
    metaJson: {
      provider: "zernio",
      zernioAccountId: opts.account._id,
      zernioProfileId: profileId,
    },
    secrets: {
      zernioApiKey: opts.apiKey,
    },
  });
}

function errorRedirect(returnTo: string, message: string): Response {
  return Response.redirect(appendQueryParam(returnTo, "oauth_error", message), 302);
}

export async function handleConnectionsRoute(
  request: Request,
  env: ConnectionsEnv,
  url: URL,
  bridge: ConnectionsBridge,
): Promise<Response | null> {
  const { pathname } = url;
  if (pathname !== "/api/connections" && !pathname.startsWith("/api/connections/")) {
    return null;
  }

  const nowMs = env.now ? env.now() : Date.now();
  const workerBaseUrl = resolveWorkerBaseUrl(env, url);

  try {
    // 1. GET /api/connections
    if (pathname === "/api/connections") {
      if (request.method !== "GET") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const connections = await bridge.listConnections(auth.workspaceId);
      return Response.json({ connections });
    }

    // 2. POST /api/connections/bluesky
    if (pathname === "/api/connections/bluesky") {
      if (request.method !== "POST") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const body = await readJsonBody<{
        workspaceId?: string;
        handle?: string;
        appPassword?: string;
        pdsHost?: string;
      }>(request);
      if (!body) {
        return jsonError(400, "Invalid JSON body");
      }
      const handle = typeof body.handle === "string" ? body.handle.trim() : "";
      const appPassword = typeof body.appPassword === "string" ? body.appPassword.trim() : "";
      const rawPdsHost =
        typeof body.pdsHost === "string" && body.pdsHost.trim()
          ? body.pdsHost.trim()
          : "https://bsky.social";
      if (!handle || !appPassword) {
        return jsonError(400, "handle and appPassword are required");
      }

      let normalizedPds: string;
      try {
        normalizedPds = sanitizeBlueskyPdsHost(rawPdsHost, false);
      } catch (err) {
        return jsonError(400, err instanceof Error ? err.message : "Invalid Bluesky PDS host");
      }

      let session;
      try {
        session = await blueskyCreateSession(handle, appPassword, normalizedPds, env.fetchImpl);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Bluesky authentication failed";
        return jsonError(400, message);
      }

      const connection = await bridge.upsertChannelConnection({
        workspaceId: auth.workspaceId,
        provider: "bluesky",
        transport: "direct",
        status: "connected",
        handle: session.handle ?? handle,
        displayName: session.displayName ?? session.handle ?? handle,
        avatarUrl: session.avatarUrl ?? null,
        matchBy: session.did ? { metaKey: "did", metaValue: session.did } : undefined,
        metaJson: {
          ...(session.did ? { did: session.did } : {}),
          pdsHost: session.pdsHost ?? normalizedPds,
        },
        secrets: {
          accessToken: session.accessJwt,
          refreshToken: session.refreshJwt,
          appPassword,
        },
      });
      return Response.json({ connection });
    }

    // 3. GET /api/connections/x/start
    if (pathname === "/api/connections/x/start") {
      if (request.method !== "GET") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const clientId = env.X_CLIENT_ID?.trim();
      if (!clientId) {
        return jsonError(501, "X OAuth is not configured (X_CLIENT_ID missing)");
      }
      const stateSecret = resolveStateSecret(env);
      if (!stateSecret) {
        return jsonError(500, "OAuth state signing secret is not configured");
      }

      const returnTo = sanitizeReturnTo(url.searchParams.get("returnTo"), env, url);
      const codeVerifier = generateCodeVerifier();
      const challenge = await codeChallenge(codeVerifier);
      const state = await sealOAuthState(
        {
          channel: "x",
          workspaceId: auth.workspaceId,
          userId: auth.userId,
          codeVerifier,
          returnTo,
          exp: nowMs + OAUTH_STATE_TTL_MS,
        },
        stateSecret,
      );
      const authorizeUrl = xAuthorizeUrl(clientId, workerBaseUrl, state, challenge);
      if (wantsJsonResponse(request, url)) {
        return Response.json({ authorizeUrl });
      }
      return Response.redirect(authorizeUrl, 302);
    }

    // 4. GET /api/connections/x/callback
    if (pathname === "/api/connections/x/callback") {
      if (request.method !== "GET") {
        return jsonError(405, "Method not allowed");
      }
      const fallbackReturn = sanitizeReturnTo(null, env, url);
      const stateSecret = resolveStateSecret(env);
      let statePayload: OAuthStatePayload;
      try {
        statePayload = await openOAuthState(url.searchParams.get("state"), "x", stateSecret, nowMs);
      } catch (err) {
        return errorRedirect(
          fallbackReturn,
          err instanceof Error ? err.message : "Invalid or expired OAuth state",
        );
      }

      const returnTo = sanitizeReturnTo(statePayload.returnTo, env, url);
      const oauthError = url.searchParams.get("error");
      if (oauthError) {
        const desc = url.searchParams.get("error_description") || oauthError;
        return errorRedirect(returnTo, desc);
      }
      const code = url.searchParams.get("code")?.trim();
      if (!code || !statePayload.codeVerifier) {
        return errorRedirect(returnTo, "X OAuth callback missing authorization code");
      }
      const clientId = env.X_CLIENT_ID?.trim();
      if (!clientId) {
        return errorRedirect(returnTo, "X OAuth is not configured on the server");
      }

      try {
        const exchanged = await xExchangeCode(
          {
            clientId,
            clientSecret: env.X_CLIENT_SECRET?.trim() || undefined,
            code,
            codeVerifier: statePayload.codeVerifier,
            appUrl: workerBaseUrl,
          },
          env.fetchImpl,
        );
        await bridge.upsertChannelConnection({
          workspaceId: statePayload.workspaceId,
          provider: "x",
          transport: "direct",
          status: "connected",
          handle: exchanged.handle ?? null,
          displayName: exchanged.displayName ?? exchanged.handle ?? "X",
          avatarUrl: exchanged.avatarUrl ?? null,
          scopes: exchanged.scopes ?? [],
          expiresAt: exchanged.expiresAt ? new Date(exchanged.expiresAt).toISOString() : null,
          matchBy: exchanged.xUserId ? { metaKey: "xUserId", metaValue: exchanged.xUserId } : undefined,
          metaJson: {
            ...(exchanged.xUserId ? { xUserId: exchanged.xUserId } : {}),
            ...(exchanged.xSubscription ? { xSubscription: exchanged.xSubscription } : {}),
            ...(exchanged.maxCharacters ? { maxCharacters: exchanged.maxCharacters } : {}),
            clientId,
          },
          secrets: {
            accessToken: exchanged.accessToken,
            refreshToken: exchanged.refreshToken,
            ...(env.X_CLIENT_SECRET?.trim()
              ? { clientSecret: env.X_CLIENT_SECRET.trim() }
              : {}),
          },
        });
        return Response.redirect(appendQueryParam(returnTo, "connected", "x"), 302);
      } catch (err) {
        return errorRedirect(returnTo, err instanceof Error ? err.message : "X connection failed");
      }
    }

    // 5. GET /api/connections/threads/start
    if (pathname === "/api/connections/threads/start") {
      if (request.method !== "GET") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const appId = env.THREADS_APP_ID?.trim();
      const appSecret = env.THREADS_APP_SECRET?.trim();
      if (!appId || !appSecret) {
        return jsonError(501, "Threads OAuth is not configured (THREADS_APP_ID/SECRET missing)");
      }
      const stateSecret = resolveStateSecret(env);
      if (!stateSecret) {
        return jsonError(500, "OAuth state signing secret is not configured");
      }

      const returnTo = sanitizeReturnTo(url.searchParams.get("returnTo"), env, url);
      const state = await sealOAuthState(
        {
          channel: "threads",
          workspaceId: auth.workspaceId,
          userId: auth.userId,
          returnTo,
          exp: nowMs + OAUTH_STATE_TTL_MS,
        },
        stateSecret,
      );
      const authorizeUrl = threadsAuthorizeUrl(appId, workerBaseUrl, state);
      if (wantsJsonResponse(request, url)) {
        return Response.json({ authorizeUrl });
      }
      return Response.redirect(authorizeUrl, 302);
    }

    // 6. GET /api/connections/threads/callback
    if (pathname === "/api/connections/threads/callback") {
      if (request.method !== "GET") {
        return jsonError(405, "Method not allowed");
      }
      const fallbackReturn = sanitizeReturnTo(null, env, url);
      const stateSecret = resolveStateSecret(env);
      let statePayload: OAuthStatePayload;
      try {
        statePayload = await openOAuthState(
          url.searchParams.get("state"),
          "threads",
          stateSecret,
          nowMs,
        );
      } catch (err) {
        return errorRedirect(
          fallbackReturn,
          err instanceof Error ? err.message : "Invalid or expired OAuth state",
        );
      }

      const returnTo = sanitizeReturnTo(statePayload.returnTo, env, url);
      const oauthError = url.searchParams.get("error");
      if (oauthError) {
        const desc = url.searchParams.get("error_description") || oauthError;
        return errorRedirect(returnTo, desc);
      }
      const code = url.searchParams.get("code")?.trim();
      if (!code) {
        return errorRedirect(returnTo, "Threads OAuth callback missing authorization code");
      }
      const appId = env.THREADS_APP_ID?.trim();
      const appSecret = env.THREADS_APP_SECRET?.trim();
      if (!appId || !appSecret) {
        return errorRedirect(returnTo, "Threads OAuth is not configured on the server");
      }

      try {
        const exchanged = await threadsExchangeCode(
          {
            appId,
            appSecret,
            code,
            appUrl: workerBaseUrl,
          },
          env.fetchImpl,
        );
        await bridge.upsertChannelConnection({
          workspaceId: statePayload.workspaceId,
          provider: "threads",
          transport: "direct",
          status: "connected",
          handle: exchanged.handle ?? null,
          displayName: exchanged.displayName ?? exchanged.handle ?? "Threads",
          avatarUrl: exchanged.avatarUrl ?? null,
          scopes: exchanged.scopes ?? [],
          expiresAt: exchanged.expiresAt ? new Date(exchanged.expiresAt).toISOString() : null,
          matchBy: exchanged.threadsUserId
            ? { metaKey: "threadsUserId", metaValue: exchanged.threadsUserId }
            : undefined,
          metaJson: {
            ...(exchanged.threadsUserId ? { threadsUserId: exchanged.threadsUserId } : {}),
            maxCharacters: exchanged.maxCharacters ?? 500,
            clientId: appId,
          },
          secrets: {
            accessToken: exchanged.accessToken,
          },
        });
        return Response.redirect(appendQueryParam(returnTo, "connected", "threads"), 302);
      } catch (err) {
        return errorRedirect(
          returnTo,
          err instanceof Error ? err.message : "Threads connection failed",
        );
      }
    }

    // 7. POST /api/connections/mastodon/start (and GET /api/connections/mastodon/start)
    if (pathname === "/api/connections/mastodon/start") {
      if (request.method !== "POST" && request.method !== "GET") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const stateSecret = resolveStateSecret(env);
      if (!stateSecret) {
        return jsonError(500, "OAuth state signing secret is not configured");
      }

      let rawInstanceUrl = "";
      let rawReturnTo: string | null | undefined = null;

      if (request.method === "POST") {
        const body = await readJsonBody<{
          workspaceId?: string;
          instanceUrl?: string;
          returnTo?: string;
        }>(request);
        if (!body) {
          return jsonError(400, "Invalid JSON body");
        }
        rawInstanceUrl = typeof body.instanceUrl === "string" ? body.instanceUrl.trim() : "";
        rawReturnTo = typeof body.returnTo === "string" ? body.returnTo : null;
      } else {
        rawInstanceUrl = url.searchParams.get("instanceUrl")?.trim() ?? "";
        rawReturnTo = url.searchParams.get("returnTo");
      }

      if (!rawInstanceUrl) {
        return jsonError(400, "instanceUrl is required");
      }

      let normalizedInstance: string;
      try {
        normalizedInstance = sanitizeMastodonInstanceUrl(rawInstanceUrl, false);
      } catch (err) {
        return jsonError(400, err instanceof Error ? err.message : "Invalid Mastodon instance URL");
      }

      let app: { clientId: string; clientSecret: string; instanceUrl: string };
      try {
        app = await mastodonRegisterApp(normalizedInstance, workerBaseUrl, env.fetchImpl, false);
      } catch (err) {
        return jsonError(
          400,
          err instanceof Error ? err.message : "Failed to register Mastodon app",
        );
      }

      const returnTo = sanitizeReturnTo(rawReturnTo, env, url);
      const state = await sealOAuthState(
        {
          channel: "mastodon",
          workspaceId: auth.workspaceId,
          userId: auth.userId,
          instanceUrl: app.instanceUrl,
          clientId: app.clientId,
          clientSecret: app.clientSecret,
          returnTo,
          exp: nowMs + OAUTH_STATE_TTL_MS,
        },
        stateSecret,
      );
      const authorizeUrl = mastodonAuthorizeUrl(
        app.instanceUrl,
        app.clientId,
        workerBaseUrl,
        state,
        false,
      );
      if (request.method === "POST" || wantsJsonResponse(request, url)) {
        return Response.json({ authorizeUrl });
      }
      return Response.redirect(authorizeUrl, 302);
    }

    // 8. GET /api/connections/mastodon/callback
    if (pathname === "/api/connections/mastodon/callback") {
      if (request.method !== "GET") {
        return jsonError(405, "Method not allowed");
      }
      const fallbackReturn = sanitizeReturnTo(null, env, url);
      const stateSecret = resolveStateSecret(env);
      let statePayload: OAuthStatePayload;
      try {
        statePayload = await openOAuthState(
          url.searchParams.get("state"),
          "mastodon",
          stateSecret,
          nowMs,
        );
      } catch (err) {
        return errorRedirect(
          fallbackReturn,
          err instanceof Error ? err.message : "Invalid or expired OAuth state",
        );
      }

      const returnTo = sanitizeReturnTo(statePayload.returnTo, env, url);
      const oauthError = url.searchParams.get("error");
      if (oauthError) {
        const desc = url.searchParams.get("error_description") || oauthError;
        return errorRedirect(returnTo, desc);
      }
      const code = url.searchParams.get("code")?.trim();
      if (
        !code ||
        !statePayload.instanceUrl ||
        !statePayload.clientId ||
        !statePayload.clientSecret
      ) {
        return errorRedirect(returnTo, "Mastodon OAuth callback missing required parameters");
      }

      try {
        const safeInstance = sanitizeMastodonInstanceUrl(statePayload.instanceUrl, false);
        const exchanged = await mastodonExchangeCode(
          safeInstance,
          statePayload.clientId,
          statePayload.clientSecret,
          code,
          workerBaseUrl,
          env.fetchImpl,
          false,
        );
        await bridge.upsertChannelConnection({
          workspaceId: statePayload.workspaceId,
          provider: "mastodon",
          transport: "direct",
          status: "connected",
          handle: exchanged.handle ?? null,
          displayName: exchanged.displayName ?? exchanged.handle ?? "Mastodon",
          avatarUrl: exchanged.avatarUrl ?? null,
          instanceUrl: exchanged.instanceUrl ?? safeInstance,
          scopes: ["read", "write:statuses", "write:media"],
          matchBy: {
            instanceUrl: exchanged.instanceUrl ?? safeInstance,
          },
          metaJson: {
            clientId: exchanged.clientId ?? statePayload.clientId,
            maxCharacters: exchanged.maxCharacters ?? 500,
            ...(exchanged.videoSizeLimit !== undefined
              ? { videoSizeLimit: exchanged.videoSizeLimit }
              : {}),
            ...(exchanged.videoMatrixLimit !== undefined
              ? { videoMatrixLimit: exchanged.videoMatrixLimit }
              : {}),
            ...(exchanged.videoFrameRateLimit !== undefined
              ? { videoFrameRateLimit: exchanged.videoFrameRateLimit }
              : {}),
          },
          secrets: {
            accessToken: exchanged.accessToken,
            clientSecret: exchanged.clientSecret ?? statePayload.clientSecret,
          },
        });
        return Response.redirect(appendQueryParam(returnTo, "connected", "mastodon"), 302);
      } catch (err) {
        return errorRedirect(
          returnTo,
          err instanceof Error ? err.message : "Mastodon connection failed",
        );
      }
    }

    // 9. GET /api/connections/zernio/accounts
    if (pathname === "/api/connections/zernio/accounts") {
      if (request.method !== "GET") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const apiKey = await bridge.getZernioApiKey(auth.workspaceId, env.ZERNIO_API_KEY);
      if (!apiKey) {
        return Response.json({ hasKey: false, profiles: [], accounts: [] });
      }

      try {
        const [profiles, zernioAccounts, existingConnections] = await Promise.all([
          listProfiles({ apiKey, fetchImpl: env.fetchImpl }),
          listAccounts({ apiKey, fetchImpl: env.fetchImpl }),
          bridge.listConnections(auth.workspaceId),
          probePublishAccess({ apiKey, fetchImpl: env.fetchImpl }),
        ]);

        const importedIds = new Set(
          existingConnections
            .filter((c) => c.transport === "zernio" && c.status !== "revoked")
            .map((c) =>
              typeof c.metaJson.zernioAccountId === "string" ? c.metaJson.zernioAccountId : "",
            )
            .filter(Boolean),
        );

        const accounts = zernioAccounts
          .map((acc) => toImportableZernioAccount(acc, importedIds))
          .filter((acc): acc is ImportableZernioAccount => acc !== null);

        return Response.json({
          hasKey: true,
          profiles: profiles.map((p) => ({ id: p._id, name: p.name })),
          accounts,
        });
      } catch (err) {
        const problem = zernioKeyProblemResponse(err);
        if (problem) return problem;
        throw err;
      }
    }

    // 10. POST /api/connections/zernio/key
    if (pathname === "/api/connections/zernio/key") {
      if (request.method !== "POST") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const body = await readJsonBody<{ workspaceId?: string; apiKey?: string }>(request);
      if (!body) {
        return jsonError(400, "Invalid JSON body");
      }
      const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
      if (!apiKey) {
        return jsonError(400, "A Zernio API key is required");
      }

      try {
        await listProfiles({ apiKey, fetchImpl: env.fetchImpl });
        await probePublishAccess({ apiKey, fetchImpl: env.fetchImpl });
      } catch (err) {
        const problem = zernioKeyProblemResponse(err);
        if (problem) return problem;
        return jsonError(400, err instanceof Error ? err.message : "Failed to validate Zernio API key");
      }

      await bridge.saveZernioApiKey(auth.workspaceId, apiKey);
      return Response.json({ ok: true });
    }

    // 11. POST /api/connections/zernio/connect
    if (pathname === "/api/connections/zernio/connect") {
      if (request.method !== "POST") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const body = await readJsonBody<{
        workspaceId?: string;
        channel?: string;
        platform?: string;
        profileId?: string;
        apiKey?: string;
        returnTo?: string;
      }>(request);
      if (!body) {
        return jsonError(400, "Invalid JSON body");
      }

      const channel = (
        typeof body.channel === "string"
          ? body.channel
          : typeof body.platform === "string"
            ? body.platform
            : ""
      ).trim();
      const zernioPlatform = isPlatformId(channel) ? toZernioPlatform(channel) : null;
      if (!zernioPlatform) {
        return jsonError(400, "That channel cannot be connected through Zernio");
      }
      if (channel === "bluesky") {
        return jsonError(
          400,
          "Bluesky cannot be connected via Zernio OAuth from here: connect it in Zernio and import, or connect directly with an App Password",
        );
      }

      const givenKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
      const apiKey = givenKey || (await bridge.getZernioApiKey(auth.workspaceId, env.ZERNIO_API_KEY));
      if (!apiKey) {
        return jsonError(400, "A Zernio API key is required");
      }

      const stateSecret = resolveStateSecret(env);
      if (!stateSecret) {
        return jsonError(500, "OAuth state signing secret is not configured");
      }

      try {
        let profileId = typeof body.profileId === "string" ? body.profileId.trim() : "";
        if (!profileId) {
          const profiles = await listProfiles({ apiKey, fetchImpl: env.fetchImpl });
          profileId = profiles.find((p) => p.isDefault)?._id ?? profiles[0]?._id ?? "";
        }
        if (!profileId) {
          return jsonError(400, "No Zernio profile found for this API key");
        }

        const returnTo = sanitizeReturnTo(body.returnTo, env, url);
        const state = await sealOAuthState(
          {
            channel: "zernio",
            targetChannel: channel as PlatformId,
            workspaceId: auth.workspaceId,
            userId: auth.userId,
            profileId,
            returnTo,
            exp: nowMs + OAUTH_STATE_TTL_MS,
          },
          stateSecret,
        );
        const redirectUrl = `${workerBaseUrl}/api/connections/zernio/callback?pending=${encodeURIComponent(
          state,
        )}`;
        const authorizeUrl = await connectUrl({
          apiKey,
          platform: zernioPlatform,
          profileId,
          redirectUrl,
          fetchImpl: env.fetchImpl,
        });
        return Response.json({ authorizeUrl });
      } catch (err) {
        const problem = zernioKeyProblemResponse(err);
        if (problem) return problem;
        throw err;
      }
    }

    // 12. GET /api/connections/zernio/callback
    if (pathname === "/api/connections/zernio/callback") {
      if (request.method !== "GET") {
        return jsonError(405, "Method not allowed");
      }
      const fallbackReturn = sanitizeReturnTo(null, env, url);
      const stateSecret = resolveStateSecret(env);
      const rawState = url.searchParams.get("pending") ?? url.searchParams.get("state");
      let statePayload: OAuthStatePayload;
      try {
        statePayload = await openOAuthState(rawState, "zernio", stateSecret, nowMs);
      } catch (err) {
        return errorRedirect(
          fallbackReturn,
          err instanceof Error ? err.message : "Invalid or expired Zernio OAuth state",
        );
      }

      const returnTo = sanitizeReturnTo(statePayload.returnTo, env, url);
      const failure = url.searchParams.get("error");
      if (failure) {
        const message = url.searchParams.get("error_message") || failure;
        return errorRedirect(returnTo, message);
      }

      try {
        const apiKey = await bridge.getZernioApiKey(statePayload.workspaceId, env.ZERNIO_API_KEY);
        if (!apiKey) {
          return errorRedirect(returnTo, "Zernio API key is no longer configured");
        }
        const accountId = url.searchParams.get("accountId")?.trim() ?? "";
        const accounts = await listAccounts({
          apiKey,
          profileId: statePayload.profileId,
          fetchImpl: env.fetchImpl,
        });
        const account = accountId ? accounts.find((a) => a._id === accountId) : undefined;
        if (!account) {
          return errorRedirect(returnTo, "Zernio did not report the connected account");
        }
        const platform = fromZernioPlatform(account.platform);
        if (!platform) {
          return errorRedirect(returnTo, `Unsupported Zernio platform ${account.platform}`);
        }
        await upsertZernioAccountConnection({
          bridge,
          workspaceId: statePayload.workspaceId,
          apiKey,
          account,
        });
        return Response.redirect(appendQueryParam(returnTo, "connected", "zernio"), 302);
      } catch (err) {
        return errorRedirect(returnTo, zernioApiMessage(err));
      }
    }

    // 13. POST /api/connections/zernio/import
    if (pathname === "/api/connections/zernio/import") {
      if (request.method !== "POST") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const body =
        (await readJsonBody<{
          workspaceId?: string;
          accountIds?: unknown;
          apiKey?: string;
        }>(request)) ?? {};

      const givenKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
      const apiKey = givenKey || (await bridge.getZernioApiKey(auth.workspaceId, env.ZERNIO_API_KEY));
      if (!apiKey) {
        return jsonError(400, "A Zernio API key is required");
      }

      try {
        const accounts = await listAccounts({ apiKey, fetchImpl: env.fetchImpl });
        if (givenKey) {
          await bridge.saveZernioApiKey(auth.workspaceId, givenKey);
        }

        let selectedAccounts: ZernioAccount[];
        if (body.accountIds !== undefined && body.accountIds !== null) {
          if (!Array.isArray(body.accountIds)) {
            return jsonError(400, "accountIds must be an array");
          }
          const ids = body.accountIds.filter(
            (id): id is string => typeof id === "string" && id.trim().length > 0,
          );
          if (ids.length === 0) {
            return jsonError(400, "Pick at least one account to import");
          }
          const byId = new Map(accounts.map((acc) => [acc._id, acc]));
          const missing = ids.filter((id) => !byId.has(id));
          if (missing.length > 0) {
            return jsonError(400, `Zernio has no account ${missing.join(", ")} on this key`);
          }
          const unsupported = ids.filter(
            (id) => toImportableZernioAccount(byId.get(id)!, new Set()) === null,
          );
          if (unsupported.length > 0) {
            return jsonError(
              400,
              `Unsupported platform(s): ${unsupported.map((id) => byId.get(id)!.platform).join(", ")}`,
            );
          }
          selectedAccounts = ids.map((id) => byId.get(id)!);
        } else {
          selectedAccounts = accounts.filter(
            (acc) => toImportableZernioAccount(acc, new Set()) !== null,
          );
        }

        const connections: PublicChannelConnection[] = [];
        for (const account of selectedAccounts) {
          connections.push(
            await upsertZernioAccountConnection({
              bridge,
              workspaceId: auth.workspaceId,
              apiKey,
              account,
            }),
          );
        }
        return Response.json({ importedCount: connections.length, connections });
      } catch (err) {
        const problem = zernioKeyProblemResponse(err);
        if (problem) return problem;
        throw err;
      }
    }

    // 14. DELETE /api/connections/:id
    const deleteMatch = /^\/api\/connections\/([^/]+)$/.exec(pathname);
    if (deleteMatch) {
      if (request.method !== "DELETE") {
        return jsonError(405, "Method not allowed");
      }
      const auth = await authenticateWorkspaceUser(request, env);
      const connectionId = decodeURIComponent(deleteMatch[1]!);
      const removed = await bridge.disconnectConnection(auth.workspaceId, connectionId);
      if (!removed) {
        return jsonError(404, "Connection not found");
      }
      return Response.json({ ok: true });
    }

    return jsonError(404, "Not found");
  } catch (err) {
    if (isHttpAuthError(err)) {
      return jsonError(err.status, err.message, err.code);
    }
    const message = err instanceof Error ? err.message : "Internal server error";
    const status =
      typeof (err as { status?: unknown })?.status === "number" &&
      (err as { status: number }).status >= 400 &&
      (err as { status: number }).status < 600
        ? (err as { status: number }).status
        : 500;
    return jsonError(status, message);
  }
}
