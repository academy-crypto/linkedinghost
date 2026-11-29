import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as authService from "./authService";
import { useAppStore } from "./appState";
import {
  cancelPublishTarget,
  computeDeliveryInsights,
  confirmAmbiguousTargetPublished,
  createWorkspaceApiKey,
  disconnectChannelConnection,
  generateRawApiKey,
  hashApiKey,
  listChannelConnections,
  listPublishTargets,
  listWorkspaceApiKeys,
  reschedulePublishTarget,
  resetMultichannelMemoryStore,
  retryPublishTarget,
  revokeWorkspaceApiKey,
  seedMemoryPublishTargets,
  upsertChannelConnection,
  type PublishTargetRecord,
} from "./multichannelService";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

function makeTarget(overrides: Partial<PublishTargetRecord> = {}): PublishTargetRecord {
  const now = "2026-11-29T12:00:00.000Z";
  return {
    id: crypto.randomUUID(),
    workspaceId: WS_ID,
    contentItemId: "22222222-2222-4222-8222-222222222222",
    calendarEntryId: null,
    connectionId: "33333333-3333-4333-8333-333333333333",
    variantId: null,
    platform: "x",
    transport: "direct",
    handle: "@ana_tech",
    displayName: "Ana Tech",
    contentTopic: "Arquitetura assíncrona",
    contentBody: "Publicação de teste sobre sistemas resilientes.",
    status: "scheduled",
    scheduledFor: "2026-11-30T09:00:00.000Z",
    nextRetryAt: null,
    attemptCount: 0,
    remotePostId: null,
    remoteUrl: null,
    errorCode: null,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("multichannelService", () => {
  beforeEach(() => {
    resetMultichannelMemoryStore();
    useAppStore.setState({ user: { id: USER_ID, email: "owner@teste.pt", demo: true } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("API Keys", () => {
    it("gera chave bruta no formato gp_live_<32 hex> e calcula hash SHA-256 hex", async () => {
      const k1 = generateRawApiKey();
      const k2 = generateRawApiKey();

      expect(k1).toMatch(/^gp_live_[0-9a-f]{32}$/);
      expect(k2).toMatch(/^gp_live_[0-9a-f]{32}$/);
      expect(k1).not.toBe(k2);

      const h1 = await hashApiKey(k1);
      const h1Repeat = await hashApiKey(k1);
      const h2 = await hashApiKey(k2);

      expect(h1).toMatch(/^[0-9a-f]{64}$/);
      expect(h1).toBe(h1Repeat);
      expect(h1).not.toBe(h2);
    });

    it("cria, lista (sem expor hash) e revoga workspace_api_keys em modo memória", async () => {
      const created = await createWorkspaceApiKey(WS_ID, USER_ID, {
        name: "Claude Desktop",
        scopes: ["read", "draft:write"],
      });

      expect(created.rawKey).toMatch(/^gp_live_[0-9a-f]{32}$/);
      expect(created.apiKey.prefix).toBe(created.rawKey.slice(0, 16));
      expect(created.apiKey.scopes).toEqual(["read", "draft:write"]);
      expect(created.apiKey.revokedAt).toBeNull();
      expect("keyHash" in created.apiKey).toBe(false);

      const listed = await listWorkspaceApiKeys(WS_ID);
      expect(listed).toHaveLength(1);
      expect(listed[0]?.name).toBe("Claude Desktop");
      expect("keyHash" in (listed[0] ?? {})).toBe(false);

      await revokeWorkspaceApiKey(WS_ID, created.apiKey.id);
      const afterRevoke = await listWorkspaceApiKeys(WS_ID);
      expect(afterRevoke[0]?.revokedAt).not.toBeNull();
    });

    it("grava apenas key_hash e prefix no Supabase quando cloud está ativo", async () => {
      useAppStore.setState({ user: { id: USER_ID, email: "owner@teste.pt", demo: false } });
      const insertPayloads: Array<Record<string, unknown>> = [];

      const fakeSingle = vi.fn().mockResolvedValue({
        data: {
          id: "key-cloud-1",
          workspace_id: WS_ID,
          created_by: USER_ID,
          name: "Cursor MCP",
          prefix: "gp_live_00112233",
          scopes: ["read", "schedule:write"],
          last_used_at: null,
          revoked_at: null,
          created_at: "2026-11-29T12:00:00.000Z",
        },
        error: null,
      });
      const fakeSelect = vi.fn().mockReturnValue({ single: fakeSingle });
      const fakeInsert = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
        insertPayloads.push(payload);
        return { select: fakeSelect };
      });
      const fakeFrom = vi.fn().mockReturnValue({ insert: fakeInsert });

      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        from: fakeFrom,
      } as unknown as SupabaseClient);

      const result = await createWorkspaceApiKey(WS_ID, USER_ID, {
        name: "Cursor MCP",
        scopes: ["read", "schedule:write"],
      });

      expect(fakeFrom).toHaveBeenCalledWith("workspace_api_keys");
      expect(insertPayloads).toHaveLength(1);
      const sent = insertPayloads[0]!;
      expect(sent.key_hash).toBe(await hashApiKey(result.rawKey));
      expect(sent.prefix).toBe(result.rawKey.slice(0, 16));
      expect("raw_key" in sent).toBe(false);
    });
  });

  describe("Ligações Multi-Canal", () => {
    it("cria, lista, atualiza e desliga ligações de múltiplos canais e transportes", async () => {
      const xConn = await upsertChannelConnection(WS_ID, {
        provider: "x",
        transport: "direct",
        handle: "@ana_exec",
        displayName: "Ana Exec",
      });
      const threadsConn = await upsertChannelConnection(WS_ID, {
        provider: "threads",
        transport: "zernio",
        handle: "@ana.threads",
      });
      const mastodonConn = await upsertChannelConnection(WS_ID, {
        provider: "mastodon",
        transport: "direct",
        handle: "@ana",
        instanceUrl: "mastodon.social",
      });

      expect(xConn.status).toBe("connected");
      expect(threadsConn.transport).toBe("zernio");
      expect(mastodonConn.instanceUrl).toBe("https://mastodon.social");

      const all = await listChannelConnections(WS_ID);
      expect(all).toHaveLength(3);

      await disconnectChannelConnection(WS_ID, xConn.id);
      const afterDisconnect = await listChannelConnections(WS_ID);
      expect(afterDisconnect.find((c) => c.id === xConn.id)?.status).toBe("revoked");
    });

    it("rejeita instância Mastodon privada ou sem HTTPS no transporte direto", async () => {
      await expect(
        upsertChannelConnection(WS_ID, {
          provider: "mastodon",
          transport: "direct",
          handle: "@ana",
          instanceUrl: "http://127.0.0.1:3000",
        }),
      ).rejects.toThrow(/HTTPS|não permitido/i);
    });
  });

  describe("Fila de Entregas & Delivery Insights", () => {
    it("filtra, reagenda, tenta novamente, cancela e confirma publicação ambígua", async () => {
      const tScheduled = makeTarget({ id: "t-1", status: "scheduled", platform: "linkedin" });
      const tFailed = makeTarget({
        id: "t-2",
        status: "failed",
        platform: "x",
        errorCode: "rate_limit",
        errorMessage: "429 Too Many Requests",
      });
      const tAmbiguous = makeTarget({
        id: "t-3",
        status: "ambiguous",
        platform: "threads",
        errorCode: "timeout",
        errorMessage: "Timeout após envio do pedido",
      });
      const tPublished = makeTarget({ id: "t-4", status: "published", platform: "bluesky" });

      seedMemoryPublishTargets([tScheduled, tFailed, tAmbiguous, tPublished]);

      expect(await listPublishTargets(WS_ID, "all")).toHaveLength(4);
      expect(await listPublishTargets(WS_ID, "failed")).toHaveLength(1);
      expect(await listPublishTargets(WS_ID, "ambiguous")).toHaveLength(1);
      expect(await listPublishTargets(WS_ID, "published")).toHaveLength(1);

      const rescheduled = await reschedulePublishTarget(WS_ID, "t-1", "2026-12-05T10:30:00.000Z");
      expect(rescheduled.scheduledFor).toBe("2026-12-05T10:30:00.000Z");
      expect(rescheduled.status).toBe("scheduled");

      const retried = await retryPublishTarget(WS_ID, "t-2");
      expect(retried.status).toBe("scheduled");
      expect(retried.errorCode).toBeNull();

      const confirmed = await confirmAmbiguousTargetPublished(WS_ID, "t-3");
      expect(confirmed.status).toBe("published");

      const canceled = await cancelPublishTarget(WS_ID, "t-1");
      expect(canceled.status).toBe("canceled");
    });

    it("calcula Delivery Insights com contagens, taxa de sucesso e principais causas de falha", () => {
      const insights = computeDeliveryInsights([
        makeTarget({ status: "published" }),
        makeTarget({ status: "published" }),
        makeTarget({ status: "published" }),
        makeTarget({ status: "scheduled" }),
        makeTarget({ status: "processing_media" }),
        makeTarget({ status: "failed", errorCode: "rate_limit", errorMessage: "429" }),
        makeTarget({ status: "failed", errorCode: "rate_limit", errorMessage: "429" }),
        makeTarget({ status: "ambiguous", errorCode: "timeout", errorMessage: "Gateway timeout" }),
      ]);

      expect(insights.total).toBe(8);
      expect(insights.published).toBe(3);
      expect(insights.scheduled).toBe(1);
      expect(insights.inProgress).toBe(1);
      expect(insights.failed).toBe(2);
      expect(insights.ambiguous).toBe(1);
      // 3 published out of (3 + 2 + 1 = 6 resolved) = 50%
      expect(insights.successRatePercent).toBe(50);
      expect(insights.topFailureCauses).toEqual([
        { cause: "rate_limit", count: 2 },
        { cause: "timeout", count: 1 },
      ]);
    });
  });
});
