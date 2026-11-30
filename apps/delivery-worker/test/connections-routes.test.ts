import { describe, expect, it } from "vitest";
import {
  handleConnectionsRoute,
  openOAuthState,
  sealOAuthState,
  type ConnectionsEnv,
} from "../src/connections-routes.js";
import {
  createSupabaseBridge,
  type IntegrationConnectionRow,
} from "../src/supabase-bridge.js";

interface MockSupabaseState {
  connections: IntegrationConnectionRow[];
  vault: Map<string, string>;
  usersByToken: Map<string, { id: string }>;
  memberships: Array<{ user_id: string; workspace_id: string; role: string }>;
}

function createMockSupabaseFetch(
  state: MockSupabaseState,
  externalFetch: (url: string, init?: RequestInit) => Promise<Response>,
): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url);

    // Supabase Auth: /auth/v1/user
    if (url.startsWith("https://supabase.test/auth/v1/user")) {
      const auth = new Headers(init?.headers).get("Authorization") ?? "";
      const token = auth.replace(/^Bearer\s+/i, "").trim();
      const user = state.usersByToken.get(token);
      if (!user) return Response.json({ error: "Invalid JWT" }, { status: 401 });
      return Response.json(user);
    }

    // Supabase REST: workspace_members
    if (url.startsWith("https://supabase.test/rest/v1/workspace_members")) {
      const userFilter = parsed.searchParams.get("user_id")?.replace(/^eq\./, "") ?? "";
      const wsFilter = parsed.searchParams.get("workspace_id")?.replace(/^eq\./, "") ?? null;
      const matches = state.memberships.filter(
        (m) => m.user_id === userFilter && (!wsFilter || m.workspace_id === wsFilter),
      );
      return Response.json(matches);
    }

    // Supabase Vault RPCs
    if (url === "https://supabase.test/rest/v1/rpc/vault_upsert_secret") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { name: string; secret: string };
      state.vault.set(body.name, body.secret);
      return Response.json("vault-secret-uuid");
    }
    if (url === "https://supabase.test/rest/v1/rpc/get_vault_secret") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { secret_name: string };
      return Response.json(state.vault.get(body.secret_name) ?? null);
    }

    // Supabase REST: integration_connections
    if (url.startsWith("https://supabase.test/rest/v1/integration_connections")) {
      const method = (init?.method ?? "GET").toUpperCase();
      const idFilter = parsed.searchParams.get("id")?.replace(/^eq\./, "") ?? null;
      const wsFilter = parsed.searchParams.get("workspace_id")?.replace(/^eq\./, "") ?? null;
      const providerFilter = parsed.searchParams.get("provider")?.replace(/^eq\./, "") ?? null;

      const matches = state.connections.filter(
        (row) =>
          (!idFilter || row.id === idFilter) &&
          (!wsFilter || row.workspace_id === wsFilter) &&
          (!providerFilter || row.provider === providerFilter),
      );

      if (method === "GET") {
        return Response.json(matches);
      }

      if (method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Partial<IntegrationConnectionRow>;
        const nowIso = new Date().toISOString();
        const created: IntegrationConnectionRow = {
          id: body.id ?? crypto.randomUUID(),
          workspace_id: body.workspace_id ?? "",
          provider: body.provider ?? "linkedin",
          status: body.status ?? "connected",
          transport: body.transport ?? "direct",
          handle: body.handle ?? null,
          display_name: body.display_name ?? null,
          avatar_url: body.avatar_url ?? null,
          instance_url: body.instance_url ?? null,
          scopes: body.scopes ?? [],
          meta_json: body.meta_json ?? {},
          token_ref: body.token_ref ?? null,
          connected_at: body.connected_at ?? null,
          expires_at: body.expires_at ?? null,
          created_at: body.created_at ?? nowIso,
          updated_at: body.updated_at ?? nowIso,
        };
        state.connections.push(created);
        return Response.json([created], { status: 201 });
      }

      if (method === "PATCH") {
        const patch = JSON.parse(String(init?.body ?? "{}")) as Partial<IntegrationConnectionRow>;
        const updated: IntegrationConnectionRow[] = [];
        for (const row of matches) {
          Object.assign(row, patch);
          updated.push(row);
        }
        return Response.json(updated);
      }
    }

    return externalFetch(url, init);
  };
}

function makeTestHarness(
  externalFetch: (url: string, init?: RequestInit) => Promise<Response> = async () =>
    new Response("Unhandled external fetch", { status: 500 }),
  nowMs = 1_750_000_000_000,
) {
  const state: MockSupabaseState = {
    connections: [],
    vault: new Map(),
    usersByToken: new Map([
      ["jwt-user-1", { id: "user-1" }],
      ["jwt-admin-1", { id: "user-admin" }],
      ["jwt-member-1", { id: "user-member" }],
      ["jwt-outsider", { id: "user-2" }],
    ]),
    memberships: [
      { user_id: "user-1", workspace_id: "ws-1", role: "owner" },
      { user_id: "user-admin", workspace_id: "ws-1", role: "admin" },
      { user_id: "user-member", workspace_id: "ws-1", role: "member" },
    ],
  };

  const fetchImpl = createMockSupabaseFetch(state, externalFetch);

  const env: ConnectionsEnv = {
    SUPABASE_URL: "https://supabase.test",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-secret",
    MEDIA_SIGNING_SECRET: "signing-secret-0123456789abcdef",
    API_KEY_HMAC_SECRET: "hmac-secret-0123456789abcdef",
    PUBLIC_BASE_URL: "https://worker.example",
    PUBLIC_APP_URL: "https://app.example",
    X_CLIENT_ID: "x-client-id",
    X_CLIENT_SECRET: "x-client-secret",
    THREADS_APP_ID: "threads-app-id",
    THREADS_APP_SECRET: "threads-app-secret",
    fetchImpl,
    now: () => nowMs,
  };

  const bridge = createSupabaseBridge({
    supabaseUrl: env.SUPABASE_URL!,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY!,
    apiKeyHmacSecret: env.API_KEY_HMAC_SECRET!,
    fetchImpl,
  });

  const call = (path: string, init?: RequestInit) => {
    const req = new Request(`https://worker.example${path}`, init);
    return handleConnectionsRoute(req, env, new URL(req.url), bridge);
  };

  return { state, env, bridge, call };
}

describe("connections-routes + supabase-bridge", () => {
  it("enforces authentication and workspace membership on protected routes", async () => {
    const { call } = makeTestHarness();

    const unauth = await call("/api/connections?workspaceId=ws-1");
    expect(unauth?.status).toBe(401);

    const forbidden = await call("/api/connections?workspaceId=ws-1", {
      headers: { Authorization: "Bearer jwt-outsider" },
    });
    expect(forbidden?.status).toBe(403);

    const ok = await call("/api/connections?workspaceId=ws-1", {
      headers: { Authorization: "Bearer jwt-user-1" },
    });
    expect(ok?.status).toBe(200);
    expect(await ok?.json()).toEqual({ connections: [] });
  });

  it("connects Bluesky, stores secrets in Vault, and returns sanitized connection list", async () => {
    const { state, call, bridge } = makeTestHarness(async (url) => {
      if (url === "https://bsky.social/xrpc/com.atproto.server.createSession") {
        return Response.json({
          accessJwt: "bsky-access-jwt",
          refreshJwt: "bsky-refresh-jwt",
          did: "did:plc:alice123",
          handle: "alice.bsky.social",
        });
      }
      if (url.startsWith("https://bsky.social/xrpc/app.bsky.actor.getProfile")) {
        return Response.json({
          did: "did:plc:alice123",
          handle: "alice.bsky.social",
          displayName: "Alice",
          avatar: "https://cdn.bsky.app/alice.jpg",
        });
      }
      return new Response("Not found", { status: 404 });
    });

    const badReq = await call("/api/connections/bluesky", {
      method: "POST",
      headers: {
        Authorization: "Bearer jwt-user-1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ workspaceId: "ws-1", handle: "", appPassword: "" }),
    });
    expect(badReq?.status).toBe(400);

    const res = await call("/api/connections/bluesky", {
      method: "POST",
      headers: {
        Authorization: "Bearer jwt-user-1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        workspaceId: "ws-1",
        handle: "alice.bsky.social",
        appPassword: "abcd-efgh-ijkl-mnop",
      }),
    });
    expect(res?.status).toBe(200);
    const body = (await res?.json()) as {
      connection: {
        id: string;
        provider: string;
        channel: string;
        transport: string;
        status: string;
        handle: string;
        metaJson: Record<string, unknown>;
      };
    };
    expect(body.connection.provider).toBe("bluesky");
    expect(body.connection.channel).toBe("bluesky");
    expect(body.connection.transport).toBe("direct");
    expect(body.connection.status).toBe("connected");
    expect(body.connection.handle).toBe("alice.bsky.social");
    expect(JSON.stringify(body.connection)).not.toContain("abcd-efgh-ijkl-mnop");
    expect(JSON.stringify(body.connection)).not.toContain("bsky-access-jwt");
    expect(body.connection.metaJson.appPasswordRef).toBeUndefined();

    // Verify Vault holds secrets and bridge.listConnections stays sanitized
    const connId = body.connection.id;
    expect(state.vault.get(`channel_token_ws-1_${connId}`)).toBe("bsky-access-jwt");
    expect(state.vault.get(`channel_refresh_ws-1_${connId}`)).toBe("bsky-refresh-jwt");
    expect(state.vault.get(`channel_app_password_ws-1_${connId}`)).toBe("abcd-efgh-ijkl-mnop");

    const listed = await bridge.listConnections("ws-1");
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain("bsky-access-jwt");
    expect(JSON.stringify(listed)).not.toContain("abcd-efgh-ijkl-mnop");
  });

  it("handles X OAuth 2.0 PKCE start (JSON + 302), callback, and state verification", async () => {
    let seenCodeVerifier = "";
    const { state, call, env } = makeTestHarness(async (url, init) => {
      if (url === "https://api.x.com/2/oauth2/token") {
        const params = new URLSearchParams(String(init?.body ?? ""));
        seenCodeVerifier = params.get("code_verifier") ?? "";
        expect(params.get("redirect_uri")).toBe("https://worker.example/api/connections/x/callback");
        return Response.json({
          access_token: "x-access-123",
          refresh_token: "x-refresh-456",
          expires_in: 7200,
          scope: "tweet.read tweet.write users.read media.write offline.access",
          token_type: "Bearer",
        });
      }
      if (url.startsWith("https://api.x.com/2/users/me")) {
        return Response.json({
          data: {
            id: "x-user-99",
            username: "alice_x",
            name: "Alice on X",
            profile_image_url: "https://pbs.twimg.com/alice.png",
            subscription_type: "Premium",
          },
        });
      }
      return new Response("Not found", { status: 404 });
    });

    // JSON mode
    const startRes = await call(
      "/api/connections/x/start?workspaceId=ws-1&mode=json&returnTo=https%3A%2F%2Fapp.example%2Fsettings",
      { headers: { Authorization: "Bearer jwt-user-1" } },
    );
    expect(startRes?.status).toBe(200);
    const { authorizeUrl } = (await startRes?.json()) as { authorizeUrl: string };
    const authUrl = new URL(authorizeUrl);
    expect(authUrl.origin).toBe("https://x.com");
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("scope")).toContain("media.write");
    const oauthState = authUrl.searchParams.get("state")!;
    expect(oauthState).toBeTruthy();

    // 302 redirect mode + open redirect protection
    const redirectStart = await call(
      "/api/connections/x/start?workspaceId=ws-1&returnTo=https%3A%2F%2Fevil.attacker.test%2Fsteal",
      { headers: { Authorization: "Bearer jwt-user-1" } },
    );
    expect(redirectStart?.status).toBe(302);
    const evilBlockedState = new URL(redirectStart!.headers.get("Location")!).searchParams.get("state")!;
    const opened = await openOAuthState(evilBlockedState, "x", env.MEDIA_SIGNING_SECRET!, env.now!());
    expect(opened.returnTo).toBe("https://app.example/settings");

    // Tampered state rejected with oauth_error redirect
    const tamperedCallback = await call(
      `/api/connections/x/callback?code=abc&state=${encodeURIComponent(oauthState + "tamper")}`,
    );
    expect(tamperedCallback?.status).toBe(302);
    expect(tamperedCallback?.headers.get("Location")).toContain("oauth_error=");

    // Valid callback completes exchange and saves Vault secrets
    const cbRes = await call(
      `/api/connections/x/callback?code=auth-code-1&state=${encodeURIComponent(oauthState)}`,
    );
    expect(cbRes?.status).toBe(302);
    expect(cbRes?.headers.get("Location")).toBe("https://app.example/settings?connected=x");
    expect(seenCodeVerifier.length).toBeGreaterThan(20);
    expect(state.connections).toHaveLength(1);
    const saved = state.connections[0]!;
    expect(saved.provider).toBe("x");
    expect(saved.handle).toBe("@alice_x");
    expect(saved.status).toBe("connected");
    expect(state.vault.get(saved.token_ref!)).toBe("x-access-123");
    expect(state.vault.get(String(saved.meta_json.refreshTokenRef))).toBe("x-refresh-456");

    // Expired state rejected
    const expiredToken = await sealOAuthState(
      {
        channel: "x",
        workspaceId: "ws-1",
        userId: "user-1",
        codeVerifier: "verifier",
        returnTo: "https://app.example/settings",
        exp: env.now!() - 1000,
      },
      env.MEDIA_SIGNING_SECRET!,
    );
    const expiredRes = await call(
      `/api/connections/x/callback?code=abc&state=${encodeURIComponent(expiredToken)}`,
    );
    expect(expiredRes?.status).toBe(302);
    expect(expiredRes?.headers.get("Location")).toContain("oauth_error=");
  });

  it("handles Threads OAuth start and callback", async () => {
    const { state, call } = makeTestHarness(async (url) => {
      if (url === "https://graph.threads.net/oauth/access_token") {
        return Response.json({ access_token: "short-tok", user_id: "th-777" });
      }
      if (url.startsWith("https://graph.threads.net/access_token")) {
        return Response.json({ access_token: "long-threads-tok", expires_in: 5184000 });
      }
      if (url.startsWith("https://graph.threads.net/v1.0/th-777")) {
        return Response.json({
          id: "th-777",
          username: "alice.threads",
          name: "Alice Threads",
          threads_profile_picture_url: "https://threads.net/pic.jpg",
        });
      }
      return new Response("Not found", { status: 404 });
    });

    const startRes = await call("/api/connections/threads/start?workspaceId=ws-1&mode=json", {
      headers: { Authorization: "Bearer jwt-user-1" },
    });
    expect(startRes?.status).toBe(200);
    const { authorizeUrl } = (await startRes?.json()) as { authorizeUrl: string };
    const oauthState = new URL(authorizeUrl).searchParams.get("state")!;

    const cbRes = await call(
      `/api/connections/threads/callback?code=th-code&state=${encodeURIComponent(oauthState)}#_`,
    );
    expect(cbRes?.status).toBe(302);
    expect(cbRes?.headers.get("Location")).toBe("https://app.example/settings?connected=threads");
    expect(state.connections[0]?.provider).toBe("threads");
    expect(state.connections[0]?.handle).toBe("@alice.threads");
    expect(state.vault.get(state.connections[0]!.token_ref!)).toBe("long-threads-tok");
  });

  it("enforces HTTPS + SSRF rules on Mastodon and completes app register + callback", async () => {
    const { state, call } = makeTestHarness(async (url) => {
      if (url === "https://mastodon.social/api/v1/apps") {
        return Response.json({ client_id: "masto-cid", client_secret: "masto-csecret" });
      }
      if (url === "https://mastodon.social/oauth/token") {
        return Response.json({ access_token: "masto-access-tok" });
      }
      if (url === "https://mastodon.social/api/v1/accounts/verify_credentials") {
        return Response.json({
          username: "alice",
          acct: "alice@mastodon.social",
          display_name: "Alice Masto",
          avatar: "https://mastodon.social/avatar.png",
        });
      }
      if (url === "https://mastodon.social/api/v2/instance") {
        return Response.json({
          configuration: { statuses: { max_characters: 500 } },
        });
      }
      return new Response("Not found", { status: 404 });
    });

    // Rejects plain http://
    const httpErr = await call("/api/connections/mastodon/start", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "ws-1", instanceUrl: "http://mastodon.social" }),
    });
    expect(httpErr?.status).toBe(400);

    // Rejects localhost/private SSRF
    const ssrfErr = await call("/api/connections/mastodon/start", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "ws-1", instanceUrl: "https://127.0.0.1" }),
    });
    expect(ssrfErr?.status).toBe(400);

    // Valid HTTPS instance
    const startRes = await call("/api/connections/mastodon/start", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceId: "ws-1",
        instanceUrl: "https://mastodon.social",
        returnTo: "https://app.example/settings",
      }),
    });
    expect(startRes?.status).toBe(200);
    const { authorizeUrl } = (await startRes?.json()) as { authorizeUrl: string };
    const authUrl = new URL(authorizeUrl);
    expect(authUrl.origin).toBe("https://mastodon.social");
    const oauthState = authUrl.searchParams.get("state")!;
    // Encrypted state must not leak clientSecret in plain text
    expect(oauthState).not.toContain("masto-csecret");

    const cbRes = await call(
      `/api/connections/mastodon/callback?code=masto-code&state=${encodeURIComponent(oauthState)}`,
    );
    expect(cbRes?.status).toBe(302);
    expect(cbRes?.headers.get("Location")).toBe("https://app.example/settings?connected=mastodon");
    expect(state.connections[0]?.provider).toBe("mastodon");
    expect(state.connections[0]?.instance_url).toBe("https://mastodon.social");
    expect(state.vault.get(state.connections[0]!.token_ref!)).toBe("masto-access-tok");
  });

  it("handles Zernio key save, accounts listing, connect URL, import, and disconnect", async () => {
    const { state, call } = makeTestHarness(async (url, init) => {
      if (url === "https://zernio.com/api/v1/profiles") {
        const auth = new Headers(init?.headers).get("Authorization");
        if (auth !== "Bearer zernio-live-key") {
          return Response.json({ error: "Invalid API key" }, { status: 401 });
        }
        return Response.json({
          profiles: [{ _id: "prof-1", name: "Main Profile", isDefault: true }],
        });
      }
      if (url === "https://zernio.com/api/v1/posts") {
        return Response.json({ error: "platforms required" }, { status: 400 });
      }
      if (url.startsWith("https://zernio.com/api/v1/accounts")) {
        return Response.json({
          accounts: [
            {
              _id: "z-acc-1",
              platform: "twitter",
              profileId: "prof-1",
              username: "@alice_x",
              displayName: "Alice X",
              isActive: true,
            },
            {
              _id: "z-acc-2",
              platform: "threads",
              profileId: { _id: "prof-1", name: "Main Profile" },
              username: "alice_th",
              displayName: "Alice Threads",
              needsReconnection: false,
            },
            {
              _id: "z-acc-unsupported",
              platform: "tiktok",
              profileId: "prof-1",
              username: "alice_tt",
            },
          ],
        });
      }
      if (url.startsWith("https://zernio.com/api/v1/connect/threads")) {
        return Response.json({ authUrl: "https://zernio.com/oauth/threads?token=xyz" });
      }
      return new Response("Not found", { status: 404 });
    });

    // Without key -> hasKey: false
    const emptyAccounts = await call("/api/connections/zernio/accounts?workspaceId=ws-1", {
      headers: { Authorization: "Bearer jwt-user-1" },
    });
    expect(emptyAccounts?.status).toBe(200);
    expect(await emptyAccounts?.json()).toEqual({ hasKey: false, profiles: [], accounts: [] });

    // Invalid key rejected with 400
    const badKey = await call("/api/connections/zernio/key", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "ws-1", apiKey: "wrong-key" }),
    });
    expect(badKey?.status).toBe(400);

    // Save valid key in Vault
    const saveKey = await call("/api/connections/zernio/key", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "ws-1", apiKey: "zernio-live-key" }),
    });
    expect(saveKey?.status).toBe(200);
    expect(await saveKey?.json()).toEqual({ ok: true });
    expect(state.vault.get("zernio_api_key_ws-1")).toBe("zernio-live-key");

    // List accounts -> filters unsupported platforms, maps twitter -> x
    const accountsRes = await call("/api/connections/zernio/accounts?workspaceId=ws-1", {
      headers: { Authorization: "Bearer jwt-user-1" },
    });
    expect(accountsRes?.status).toBe(200);
    const accountsJson = (await accountsRes?.json()) as {
      hasKey: boolean;
      accounts: Array<{ accountId: string; channel: string; alreadyImported: boolean }>;
    };
    expect(accountsJson.hasKey).toBe(true);
    expect(accountsJson.accounts).toHaveLength(2);
    expect(accountsJson.accounts.map((a) => [a.accountId, a.channel, a.alreadyImported])).toEqual([
      ["z-acc-1", "x", false],
      ["z-acc-2", "threads", false],
    ]);

    // Connect URL via Zernio
    const connectRes = await call("/api/connections/zernio/connect", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "ws-1", channel: "threads" }),
    });
    expect(connectRes?.status).toBe(200);
    expect(await connectRes?.json()).toEqual({
      authorizeUrl: "https://zernio.com/oauth/threads?token=xyz",
    });

    // Import selected account
    const importRes = await call("/api/connections/zernio/import", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "ws-1", accountIds: ["z-acc-1"] }),
    });
    expect(importRes?.status).toBe(200);
    const imported = (await importRes?.json()) as {
      importedCount: number;
      connections: Array<{ id: string; provider: string; transport: string; metaJson: Record<string, unknown> }>;
    };
    expect(imported.importedCount).toBe(1);
    expect(imported.connections[0]?.provider).toBe("x");
    expect(imported.connections[0]?.transport).toBe("zernio");
    expect(imported.connections[0]?.metaJson.zernioAccountId).toBe("z-acc-1");
    expect(JSON.stringify(imported.connections)).not.toContain("zernio-live-key");

    // Re-listing marks z-acc-1 as alreadyImported: true
    const afterImport = await call("/api/connections/zernio/accounts?workspaceId=ws-1", {
      headers: { Authorization: "Bearer jwt-user-1" },
    });
    const afterJson = (await afterImport?.json()) as {
      accounts: Array<{ accountId: string; alreadyImported: boolean }>;
    };
    expect(afterJson.accounts.find((a) => a.accountId === "z-acc-1")?.alreadyImported).toBe(true);
    expect(afterJson.accounts.find((a) => a.accountId === "z-acc-2")?.alreadyImported).toBe(false);

    // Import all when accountIds omitted
    const importAll = await call("/api/connections/zernio/import", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "ws-1" }),
    });
    expect(importAll?.status).toBe(200);
    const importAllJson = (await importAll?.json()) as { importedCount: number };
    expect(importAllJson.importedCount).toBe(2);

    // Disconnect connection -> status revoked
    const connId = imported.connections[0]!.id;
    const delRes = await call(`/api/connections/${connId}?workspaceId=ws-1`, {
      method: "DELETE",
      headers: { Authorization: "Bearer jwt-user-1" },
    });
    expect(delRes?.status).toBe(200);
    expect(await delRes?.json()).toEqual({ ok: true });
    expect(state.connections.find((c) => c.id === connId)?.status).toBe("revoked");

    // Missing connection -> 404
    const missingDel = await call("/api/connections/non-existent?workspaceId=ws-1", {
      method: "DELETE",
      headers: { Authorization: "Bearer jwt-user-1" },
    });
    expect(missingDel?.status).toBe(404);
  });

  it("P0-5: never falls back to env.ZERNIO_API_KEY when workspace has no Vault key", async () => {
    const externalUrls: string[] = [];
    const { state, env, bridge } = makeTestHarness(async (url) => {
      externalUrls.push(url);
      return Response.json({ profiles: [], accounts: [] });
    });
    const envWithGlobalKey: ConnectionsEnv = {
      ...env,
      ZERNIO_API_KEY: "global-shared-zernio-key",
    };

    const callWithGlobalKey = (path: string, init?: RequestInit) => {
      const req = new Request(`https://worker.example${path}`, init);
      return handleConnectionsRoute(req, envWithGlobalKey, new URL(req.url), bridge);
    };

    // Another workspace has a key, ws-1 does not
    state.vault.set("zernio_api_key_ws-other", "other-ws-key");
    expect(await bridge.getZernioApiKey("ws-1")).toBeNull();

    const accountsRes = await callWithGlobalKey("/api/connections/zernio/accounts?workspaceId=ws-1", {
      headers: { Authorization: "Bearer jwt-user-1" },
    });
    expect(accountsRes?.status).toBe(200);
    expect(await accountsRes?.json()).toEqual({ hasKey: false, profiles: [], accounts: [] });

    const connectRes = await callWithGlobalKey("/api/connections/zernio/connect", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "ws-1", channel: "threads" }),
    });
    expect(connectRes?.status).toBe(400);
    expect(await connectRes?.json()).toEqual({ error: "A Zernio API key is required" });

    const importRes = await callWithGlobalKey("/api/connections/zernio/import", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-user-1", "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId: "ws-1" }),
    });
    expect(importRes?.status).toBe(400);
    expect(await importRes?.json()).toEqual({ error: "A Zernio API key is required" });

    const pendingState = await sealOAuthState(
      {
        channel: "zernio",
        targetChannel: "threads",
        workspaceId: "ws-1",
        userId: "user-1",
        profileId: "prof-1",
        returnTo: "https://app.example/settings",
        exp: env.now!() + 60_000,
      },
      env.MEDIA_SIGNING_SECRET!,
    );
    const cbRes = await callWithGlobalKey(
      `/api/connections/zernio/callback?accountId=z-1&pending=${encodeURIComponent(pendingState)}`,
    );
    expect(cbRes?.status).toBe(302);
    expect(cbRes?.headers.get("Location")).toContain("oauth_error=");
    expect(externalUrls).toEqual([]);
  });

  it("P1-7: allows member read routes, rejects member on mutable routes, and allows admin/owner", async () => {
    const { state, call } = makeTestHarness(async (url) => {
      if (url === "https://bsky.social/xrpc/com.atproto.server.createSession") {
        return Response.json({
          accessJwt: "bsky-access-jwt",
          refreshJwt: "bsky-refresh-jwt",
          did: "did:plc:admin123",
          handle: "admin.bsky.social",
        });
      }
      if (url.startsWith("https://bsky.social/xrpc/app.bsky.actor.getProfile")) {
        return Response.json({
          did: "did:plc:admin123",
          handle: "admin.bsky.social",
          displayName: "Admin",
        });
      }
      return new Response("Not found", { status: 404 });
    });

    // Member can read connections and zernio accounts
    const memberList = await call("/api/connections?workspaceId=ws-1", {
      headers: { Authorization: "Bearer jwt-member-1" },
    });
    expect(memberList?.status).toBe(200);

    const memberZernioAccounts = await call("/api/connections/zernio/accounts?workspaceId=ws-1", {
      headers: { Authorization: "Bearer jwt-member-1" },
    });
    expect(memberZernioAccounts?.status).toBe(200);

    // Member is blocked (403) on every mutable /api/connections/* route
    const mutableCalls: Array<Promise<Response | null>> = [
      call("/api/connections/bluesky", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-member-1", "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: "ws-1", handle: "a.bsky.social", appPassword: "pw" }),
      }),
      call("/api/connections/x/start?workspaceId=ws-1&mode=json", {
        headers: { Authorization: "Bearer jwt-member-1" },
      }),
      call("/api/connections/threads/start?workspaceId=ws-1&mode=json", {
        headers: { Authorization: "Bearer jwt-member-1" },
      }),
      call("/api/connections/mastodon/start", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-member-1", "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: "ws-1", instanceUrl: "https://mastodon.social" }),
      }),
      call(
        "/api/connections/mastodon/start?workspaceId=ws-1&instanceUrl=https%3A%2F%2Fmastodon.social",
        {
          headers: { Authorization: "Bearer jwt-member-1" },
        },
      ),
      call("/api/connections/zernio/key", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-member-1", "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: "ws-1", apiKey: "k" }),
      }),
      call("/api/connections/zernio/connect", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-member-1", "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: "ws-1", channel: "threads" }),
      }),
      call("/api/connections/zernio/import", {
        method: "POST",
        headers: { Authorization: "Bearer jwt-member-1", "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: "ws-1" }),
      }),
      call("/api/connections/conn-1?workspaceId=ws-1", {
        method: "DELETE",
        headers: { Authorization: "Bearer jwt-member-1" },
      }),
    ];

    const memberResponses = await Promise.all(mutableCalls);
    for (const res of memberResponses) {
      expect(res?.status).toBe(403);
      expect(await res?.json()).toMatchObject({ code: "forbidden" });
    }

    // Admin is allowed on mutable routes
    const adminBsky = await call("/api/connections/bluesky", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-admin-1", "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceId: "ws-1",
        handle: "admin.bsky.social",
        appPassword: "abcd-efgh-ijkl-mnop",
      }),
    });
    expect(adminBsky?.status).toBe(200);
    const connId = state.connections[0]!.id;

    const adminXStart = await call("/api/connections/x/start?workspaceId=ws-1&mode=json", {
      headers: { Authorization: "Bearer jwt-admin-1" },
    });
    expect(adminXStart?.status).toBe(200);

    const adminDelete = await call(`/api/connections/${connId}?workspaceId=ws-1`, {
      method: "DELETE",
      headers: { Authorization: "Bearer jwt-admin-1" },
    });
    expect(adminDelete?.status).toBe(200);
  });
});
