// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "./appState";
import * as authService from "./authService";
import {
  ChannelOAuthError,
  connectBluesky,
  deleteLiveConnection,
  getDeliveryWorkerUrl,
  importZernioAccounts,
  isDeliveryWorkerConfigured,
  listLiveConnections,
  listZernioAccounts,
  openOAuthAuthorizeUrl,
  resolveOAuthAccessToken,
  saveZernioApiKey,
  startMastodonOAuth,
  startOAuthConnection,
  startZernioConnect,
} from "./channelOAuthService";

const WORKER_URL = "https://delivery.example.workers.dev";
const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("channelOAuthService", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_DELIVERY_WORKER_URL", `${WORKER_URL}/`);
    useAppStore.setState({
      user: { id: USER_ID, email: "owner@teste.pt", demo: false, accessToken: "jwt-real-123" },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe("configuração e token", () => {
    it("verifica isDeliveryWorkerConfigured e normaliza barra final", () => {
      expect(isDeliveryWorkerConfigured()).toBe(true);
      expect(getDeliveryWorkerUrl()).toBe(WORKER_URL);

      vi.stubEnv("VITE_DELIVERY_WORKER_URL", "");
      expect(isDeliveryWorkerConfigured()).toBe(false);
      expect(getDeliveryWorkerUrl()).toBeNull();

      vi.stubEnv("VITE_DELIVERY_WORKER_URL", "ftp://invalid.example");
      expect(isDeliveryWorkerConfigured()).toBe(false);
    });

    it("resolveOAuthAccessToken devolve null em modo demo e resolve via Supabase se necessário", async () => {
      useAppStore.setState({
        user: { id: USER_ID, email: "demo@teste.pt", demo: true, accessToken: "ignored" },
      });
      expect(await resolveOAuthAccessToken()).toBeNull();

      useAppStore.setState({
        user: { id: USER_ID, email: "real@teste.pt", demo: false },
      });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        auth: {
          getSession: vi.fn().mockResolvedValue({
            data: { session: { access_token: "jwt-from-supabase" } },
          }),
        },
      } as unknown as ReturnType<typeof authService.getSupabaseClient>);

      expect(await resolveOAuthAccessToken()).toBe("jwt-from-supabase");
    });

    it("rejeita chamadas quando VITE_DELIVERY_WORKER_URL ou sessão estão ausentes", async () => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", "");
      await expect(listLiveConnections(WS_ID)).rejects.toMatchObject({
        name: "ChannelOAuthError",
        code: "not_configured",
      });

      vi.stubEnv("VITE_DELIVERY_WORKER_URL", WORKER_URL);
      useAppStore.setState({ user: { id: USER_ID, email: "demo@teste.pt", demo: true } });
      await expect(listLiveConnections(WS_ID)).rejects.toMatchObject({
        name: "ChannelOAuthError",
        code: "unauthenticated",
        status: 401,
      });
    });
  });

  describe("rotas REST do delivery-worker", () => {
    it("listLiveConnections faz GET /api/connections?workspaceId=... e normaliza linhas", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          connections: [
            {
              id: "conn-1",
              workspace_id: WS_ID,
              provider: "x",
              status: "connected",
              transport: "direct",
              handle: "@ana_exec",
              display_name: "Ana Exec",
              scopes: ["tweet.read", "tweet.write"],
              created_at: "2026-11-30T08:00:00Z",
              updated_at: "2026-11-30T08:00:00Z",
            },
          ],
        }),
      );

      const list = await listLiveConnections(WS_ID, { fetchImpl: fetchMock });
      expect(fetchMock).toHaveBeenCalledWith(
        `${WORKER_URL}/api/connections?workspaceId=${WS_ID}`,
        expect.objectContaining({
          method: "GET",
          headers: { Authorization: "Bearer jwt-real-123" },
        }),
      );
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        id: "conn-1",
        workspaceId: WS_ID,
        provider: "x",
        status: "connected",
        transport: "direct",
        handle: "@ana_exec",
        displayName: "Ana Exec",
      });
    });

    it("connectBluesky envia POST /api/connections/bluesky e valida campos obrigatórios", async () => {
      await expect(connectBluesky({ workspaceId: WS_ID, handle: "", appPassword: "secret" })).rejects.toThrow(
        /handle/i,
      );
      await expect(
        connectBluesky({ workspaceId: WS_ID, handle: "ana.bsky.social", appPassword: " " }),
      ).rejects.toThrow(/App Password/i);

      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          connection: {
            id: "conn-bsky",
            workspaceId: WS_ID,
            provider: "bluesky",
            status: "connected",
            transport: "direct",
            handle: "ana.bsky.social",
            displayName: "Ana",
          },
        }),
      );

      const conn = await connectBluesky(
        { workspaceId: WS_ID, handle: "ana.bsky.social", appPassword: "xxxx-yyyy-zzzz-wwww" },
        { fetchImpl: fetchMock },
      );

      expect(fetchMock).toHaveBeenCalledWith(
        `${WORKER_URL}/api/connections/bluesky`,
        expect.objectContaining({
          method: "POST",
          headers: {
            Authorization: "Bearer jwt-real-123",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            workspaceId: WS_ID,
            handle: "ana.bsky.social",
            appPassword: "xxxx-yyyy-zzzz-wwww",
          }),
        }),
      );
      expect(conn.provider).toBe("bluesky");
      expect(conn.handle).toBe("ana.bsky.social");
    });

    it("startOAuthConnection chama /api/connections/{x|threads}/start com mode=json", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({ authorizeUrl: "https://twitter.com/i/oauth2/authorize?state=abc" }),
      );

      const res = await startOAuthConnection(
        "x",
        { workspaceId: WS_ID, returnTo: "https://app.ghost.pt/settings" },
        { fetchImpl: fetchMock },
      );

      expect(res.authorizeUrl).toBe("https://twitter.com/i/oauth2/authorize?state=abc");
      const calledUrl = new URL(fetchMock.mock.calls[0]![0] as string);
      expect(calledUrl.pathname).toBe("/api/connections/x/start");
      expect(calledUrl.searchParams.get("workspaceId")).toBe(WS_ID);
      expect(calledUrl.searchParams.get("returnTo")).toBe("https://app.ghost.pt/settings");
      expect(calledUrl.searchParams.get("mode")).toBe("json");
    });

    it("startMastodonOAuth valida instância HTTPS pública e chama POST /api/connections/mastodon/start", async () => {
      await expect(
        startMastodonOAuth({ workspaceId: WS_ID, instanceUrl: "http://127.0.0.1:3000" }),
      ).rejects.toThrow(/HTTPS|não permitido/i);

      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({ authorizeUrl: "https://mastodon.social/oauth/authorize?client_id=1" }),
      );

      const res = await startMastodonOAuth(
        {
          workspaceId: WS_ID,
          instanceUrl: "mastodon.social",
          returnTo: "https://app.ghost.pt/settings",
        },
        { fetchImpl: fetchMock },
      );

      expect(res.authorizeUrl).toBe("https://mastodon.social/oauth/authorize?client_id=1");
      expect(fetchMock).toHaveBeenCalledWith(
        `${WORKER_URL}/api/connections/mastodon/start`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            workspaceId: WS_ID,
            instanceUrl: "https://mastodon.social",
            returnTo: "https://app.ghost.pt/settings",
          }),
        }),
      );
    });

    it("suporta todas as rotas Zernio (accounts, key, connect, import) e deleteLiveConnection", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse({
            hasKey: true,
            accounts: [
              {
                accountId: "acc-1",
                channel: "x",
                handle: "@ana_x",
                displayName: "Ana X",
                alreadyImported: false,
              },
            ],
          }),
        )
        .mockResolvedValueOnce(jsonResponse({ ok: true }))
        .mockResolvedValueOnce(jsonResponse({ authorizeUrl: "https://zernio.com/connect/threads" }))
        .mockResolvedValueOnce(
          jsonResponse({
            importedCount: 1,
            connections: [
              {
                id: "conn-z1",
                workspaceId: WS_ID,
                provider: "x",
                status: "connected",
                transport: "zernio",
                handle: "@ana_x",
              },
            ],
          }),
        )
        .mockResolvedValueOnce(jsonResponse({ ok: true }));

      const accountsRes = await listZernioAccounts(WS_ID, { fetchImpl: fetchMock });
      expect(accountsRes.hasKey).toBe(true);
      expect(accountsRes.accounts[0]?.accountId).toBe("acc-1");

      const keyRes = await saveZernioApiKey(
        { workspaceId: WS_ID, apiKey: "zn_live_secret_123" },
        { fetchImpl: fetchMock },
      );
      expect(keyRes.ok).toBe(true);

      const connectRes = await startZernioConnect(
        { workspaceId: WS_ID, channel: "threads" },
        { fetchImpl: fetchMock },
      );
      expect(connectRes.authorizeUrl).toBe("https://zernio.com/connect/threads");

      const importRes = await importZernioAccounts(
        { workspaceId: WS_ID, accountIds: ["acc-1"] },
        { fetchImpl: fetchMock },
      );
      expect(importRes.importedCount).toBe(1);
      expect(importRes.connections[0]?.transport).toBe("zernio");

      const delRes = await deleteLiveConnection("conn-z1", WS_ID, { fetchImpl: fetchMock });
      expect(delRes.ok).toBe(true);
      expect(fetchMock).toHaveBeenNthCalledWith(
        5,
        `${WORKER_URL}/api/connections/conn-z1?workspaceId=${WS_ID}`,
        expect.objectContaining({ method: "DELETE" }),
      );
    });
  });

  describe("erros HTTP/rede e abertura segura de URL", () => {
    it("propaga erros HTTP e falhas de rede como ChannelOAuthError", async () => {
      const httpFail = vi.fn().mockResolvedValue(
        jsonResponse({ error: "Credenciais Bluesky inválidas", code: "invalid_credentials" }, 401),
      );
      await expect(
        connectBluesky(
          { workspaceId: WS_ID, handle: "ana.bsky.social", appPassword: "wrong" },
          { fetchImpl: httpFail },
        ),
      ).rejects.toEqual(
        expect.objectContaining({
          name: "ChannelOAuthError",
          message: "Credenciais Bluesky inválidas",
          status: 401,
          code: "invalid_credentials",
        }),
      );

      const networkFail = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      await expect(listLiveConnections(WS_ID, { fetchImpl: networkFail })).rejects.toBeInstanceOf(
        ChannelOAuthError,
      );
    });

    it("openOAuthAuthorizeUrl usa assign ou open com noopener e bloqueia esquemas inseguros", () => {
      const assignSpy = vi.fn();
      const openSpy = vi.fn().mockReturnValue(null);
      vi.stubGlobal("location", {
        ...window.location,
        assign: assignSpy,
      });
      vi.spyOn(window, "open").mockImplementation(openSpy);

      openOAuthAuthorizeUrl("https://threads.net/oauth/authorize?client_id=9");
      expect(assignSpy).toHaveBeenCalledWith("https://threads.net/oauth/authorize?client_id=9");

      openOAuthAuthorizeUrl("https://threads.net/oauth/authorize?client_id=9", {
        target: "popup",
        windowName: "threads-oauth",
      });
      expect(openSpy).toHaveBeenCalledWith(
        "https://threads.net/oauth/authorize?client_id=9",
        "threads-oauth",
        "width=620,height=740,noopener,noreferrer",
      );

      expect(() => openOAuthAuthorizeUrl("javascript:alert(1)")).toThrow(/inválido|inseguro/i);
    });
  });
});
