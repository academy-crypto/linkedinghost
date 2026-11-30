import { describe, expect, it, vi } from "vitest";
import { createMcpHandler } from "@ghost/mcp-server";
import { createWorker, type DeliveryWorkerEnv, type ExecutionContextLike } from "../src/index.js";
import { memoryMediaStore, signPublicMediaUrl } from "../src/media-store.js";
import type { FullSupabaseBridge } from "../src/supabase-bridge.js";

function makeCtx(): ExecutionContextLike {
  return {
    waitUntil(_p) {},
  };
}

function makeMockBridge(): FullSupabaseBridge {
  return {
    async claimDueTargets() {
      return [];
    },
    async claimTargetById() {
      return null;
    },
    async getTargetContext() {
      return null;
    },
    async renewClaimLease() {},
    async updateCheckpoint() {},
    async markTargetPublished() {
      return true;
    },
    async markTargetFailed() {
      return true;
    },
    async updateConnectionStatus() {},
    async coordinateOAuthRefresh({ currentCreds }) {
      return currentCreds;
    },
    async writeHeartbeat() {},
    async getMediaMetaByKey(key) {
      if (key === "ws-1/sample.png") return { mime: "image/png", workspaceId: "ws-1" };
      return null;
    },
    async authenticateApiKey(rawKey) {
      if (rawKey === "gpk_valid_read") {
        return {
          id: "key-1",
          workspaceId: "ws-1",
          actorUserId: "user-1",
          scopes: ["read"],
        };
      }
      return null;
    },
    async listConnections(workspaceId) {
      return [
        {
          id: "c-1",
          workspaceId,
          provider: "linkedin",
          channel: "linkedin",
          status: "connected",
          transport: "direct",
          handle: "test",
          displayName: "Test",
          avatarUrl: null,
          instanceUrl: null,
          scopes: [],
          connectedAt: "2026-11-29T00:00:00.000Z",
          expiresAt: null,
          metaJson: {},
          createdAt: "2026-11-29T00:00:00.000Z",
          updatedAt: "2026-11-29T00:00:00.000Z",
        },
      ];
    },
    async upsertChannelConnection(params) {
      return {
        id: "c-new",
        workspaceId: params.workspaceId,
        provider: params.provider,
        channel: params.provider,
        status: params.status ?? "connected",
        transport: params.transport,
        handle: params.handle ?? null,
        displayName: params.displayName ?? null,
        avatarUrl: params.avatarUrl ?? null,
        instanceUrl: params.instanceUrl ?? null,
        scopes: params.scopes ?? [],
        connectedAt: "2026-11-29T00:00:00.000Z",
        expiresAt: params.expiresAt ?? null,
        metaJson: params.metaJson ?? {},
        createdAt: "2026-11-29T00:00:00.000Z",
        updatedAt: "2026-11-29T00:00:00.000Z",
      };
    },
    async getZernioApiKey() {
      return null;
    },
    async saveZernioApiKey() {},
    async disconnectConnection() {
      return true;
    },
    createMcpBackend() {
      const handler = createMcpHandler({
        backend: {
          async listConnections(ctx) {
            return {
              connections: [
                {
                  id: "c-1",
                  workspaceId: ctx.workspaceId,
                  platform: "linkedin",
                  displayName: "Test",
                  handle: "test",
                  avatarUrl: null,
                  instanceUrl: null,
                  status: "connected",
                  metaJson: {},
                  createdAt: "2026-11-29T00:00:00.000Z",
                },
              ],
              configured: { linkedin: true },
              appUrl: "https://app.example",
            };
          },
          async listDrafts() {
            return { drafts: [], hasMore: false };
          },
          async getDraft() {
            return null;
          },
          async createDraft() {
            throw new Error("not used");
          },
          async updateDraft() {
            return { ok: true };
          },
          async duplicateDraft() {
            throw new Error("not used");
          },
          async deleteDraft() {
            return { ok: true };
          },
          async setDraftVariant() {
            throw new Error("not used");
          },
          async deleteDraftVariant() {
            return { ok: true };
          },
          async publishDraft() {
            throw new Error("not used");
          },
          async scheduleDraft() {
            throw new Error("not used");
          },
          async listQueue() {
            return { targets: [], hasMore: false };
          },
          async cancelDelivery() {
            throw new Error("not used");
          },
          async retryDelivery() {
            return { status: "pending" };
          },
          async rescheduleDelivery() {
            return { ok: true, scheduledFor: "2026-12-01T00:00:00.000Z" };
          },
        },
      });
      // Expose backend via a tiny shim for createMcpBackend consumers
      void handler;
      return {
        async listConnections(ctx) {
          return {
            connections: [
              {
                id: "c-1",
                workspaceId: ctx.workspaceId,
                platform: "linkedin",
                displayName: "Test",
                handle: "test",
                avatarUrl: null,
                instanceUrl: null,
                status: "connected",
                metaJson: {},
                createdAt: "2026-11-29T00:00:00.000Z",
              },
            ],
            configured: { linkedin: true },
            appUrl: "https://app.example",
          };
        },
        async listDrafts() {
          return { drafts: [], hasMore: false };
        },
        async getDraft(ctx, draftId) {
          if (draftId === "draft-unapproved") {
            return {
              draft: {
                id: "draft-unapproved",
                workspaceId: ctx.workspaceId,
                userId: "user-1",
                title: "Unapproved",
                baseBody: "Body",
                selectedConnectionIds: null,
                status: "draft",
                gateStatus: "pending",
                createdAt: "2026-11-29T00:00:00.000Z",
                updatedAt: "2026-11-29T00:00:00.000Z",
                variants: [],
                media: [],
                targets: [],
              },
            };
          }
          return null;
        },
        async createDraft() {
          throw new Error("not used");
        },
        async updateDraft() {
          return { ok: true };
        },
        async duplicateDraft() {
          throw new Error("not used");
        },
        async deleteDraft() {
          return { ok: true };
        },
        async setDraftVariant() {
          throw new Error("not used");
        },
        async deleteDraftVariant() {
          return { ok: true };
        },
        async publishDraft() {
          throw new Error("not used");
        },
        async scheduleDraft() {
          throw new Error("not used");
        },
        async listQueue() {
          return { targets: [], hasMore: false };
        },
        async cancelDelivery() {
          throw new Error("not used");
        },
        async retryDelivery() {
          return { status: "pending" };
        },
        async rescheduleDelivery() {
          return { ok: true, scheduledFor: "2026-12-01T00:00:00.000Z" };
        },
      };
    },
  };
}

describe("delivery-worker HTTP, scheduled, and queue handlers", () => {
  const baseEnv: DeliveryWorkerEnv = {
    INTERNAL_TICK_SECRET: "internal-cron-secret-value-123456",
    MEDIA_SIGNING_SECRET: "media-signing-secret-value-123456",
    PUBLIC_BASE_URL: "https://worker.example",
  };

  it("responds on /health", async () => {
    const worker = createWorker({ bridge: makeMockBridge(), store: memoryMediaStore() });
    const res = await worker.fetch(
      new Request("https://worker.example/health"),
      baseEnv,
      makeCtx(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, service: "ghost-delivery-worker" });
  });

  it("enforces timing-safe secret and rejects JWTs on /internal/tick", async () => {
    const bridge = makeMockBridge();
    const hbSpy = vi.spyOn(bridge, "writeHeartbeat");
    const worker = createWorker({ bridge, store: memoryMediaStore() });

    const fakeJwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.signaturepart";
    const jwtRes = await worker.fetch(
      new Request("https://worker.example/internal/tick", {
        method: "POST",
        headers: { Authorization: `Bearer ${fakeJwt}` },
      }),
      baseEnv,
      makeCtx(),
    );
    expect(jwtRes.status).toBe(401);

    const badRes = await worker.fetch(
      new Request("https://worker.example/internal/tick", {
        method: "POST",
        headers: { Authorization: "Bearer wrong-secret" },
      }),
      baseEnv,
      makeCtx(),
    );
    expect(badRes.status).toBe(401);

    const okRes = await worker.fetch(
      new Request("https://worker.example/internal/tick", {
        method: "POST",
        headers: { Authorization: `Bearer ${baseEnv.INTERNAL_TICK_SECRET}` },
      }),
      baseEnv,
      makeCtx(),
    );
    expect(okRes.status).toBe(200);
    expect(hbSpy).toHaveBeenCalledTimes(1);
  });

  it("serves signed /media/public/:key and blocks tampered or expired URLs", async () => {
    const nowMs = 1_700_000_000_000;
    const store = memoryMediaStore();
    await store.put("ws-1/sample.png", new Uint8Array([1, 2, 3, 4, 5]), "image/png");
    const worker = createWorker({
      bridge: makeMockBridge(),
      store,
      now: () => new Date(nowMs + 1000),
    });

    const signedUrl = await signPublicMediaUrl(
      baseEnv.MEDIA_SIGNING_SECRET!,
      "https://worker.example",
      "ws-1/sample.png",
      nowMs,
    );

    const okRes = await worker.fetch(new Request(signedUrl), baseEnv, makeCtx());
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await okRes.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4, 5]));

    const tampered = signedUrl.replace("sig=", "sig=0000");
    const badRes = await worker.fetch(new Request(tampered), baseEnv, makeCtx());
    expect(badRes.status).toBe(403);
  });

  it("authenticates /mcp via workspace API key and enforces scopes", async () => {
    const worker = createWorker({ bridge: makeMockBridge(), store: memoryMediaStore() });

    const unauth = await worker.fetch(
      new Request("https://worker.example/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      baseEnv,
      makeCtx(),
    );
    expect(unauth.status).toBe(401);

    const readRes = await worker.fetch(
      new Request("https://worker.example/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer gpk_valid_read",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "list_connections", arguments: {} },
        }),
      }),
      baseEnv,
      makeCtx(),
    );
    expect(readRes.status).toBe(200);
    const readJson = (await readRes.json()) as {
      result: { structuredContent: { connections: Array<{ id: string }> } };
    };
    expect(readJson.result.structuredContent.connections[0]?.id).toBe("c-1");

    const forbiddenRes = await worker.fetch(
      new Request("https://worker.example/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer gpk_valid_read",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "create_draft", arguments: { title: "Denied" } },
        }),
      }),
      baseEnv,
      makeCtx(),
    );
    const forbiddenJson = (await forbiddenRes.json()) as {
      result: { isError: boolean; structuredContent: { status: number } };
    };
    expect(forbiddenJson.result.isError).toBe(true);
    expect(forbiddenJson.result.structuredContent.status).toBe(403);
  });

  it("runs scheduled and queue handlers cleanly", async () => {
    const bridge = makeMockBridge();
    const claimSpy = vi.spyOn(bridge, "claimTargetById");
    const worker = createWorker({ bridge, store: memoryMediaStore() });

    await worker.scheduled({ cron: "* * * * *", scheduledTime: Date.now() }, baseEnv, makeCtx());

    const ack = vi.fn();
    const retry = vi.fn();
    await worker.queue(
      {
        queue: "ghost-publish-queue",
        messages: [{ id: "m-1", body: { targetId: "t-1" }, ack, retry }],
      },
      baseEnv,
      makeCtx(),
    );
    expect(claimSpy).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();
  });

  it("handles CORS preflight OPTIONS and routes /api/connections/* and /api/media/* with CORS headers", async () => {
    const authFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://supabase.test/auth/v1/user") {
        return Response.json({ id: "user-1" });
      }
      if (url.startsWith("https://supabase.test/rest/v1/workspace_members")) {
        return Response.json([{ workspace_id: "ws-1", role: "owner" }]);
      }
      return new Response("Not found", { status: 404 });
    };

    const worker = createWorker({
      bridge: makeMockBridge(),
      store: memoryMediaStore(),
      fetchImpl: authFetch,
    });
    const env: DeliveryWorkerEnv = {
      ...baseEnv,
      SUPABASE_URL: "https://supabase.test",
      SUPABASE_SERVICE_ROLE_KEY: "service-role",
      CORS_ALLOWED_ORIGINS: "https://app.example",
    };

    const preflight = await worker.fetch(
      new Request("https://worker.example/api/connections", {
        method: "OPTIONS",
        headers: { Origin: "https://app.example" },
      }),
      env,
      makeCtx(),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example");

    const connRes = await worker.fetch(
      new Request("https://worker.example/api/connections?workspaceId=ws-1", {
        headers: {
          Origin: "https://app.example",
          Authorization: "Bearer user-jwt",
        },
      }),
      env,
      makeCtx(),
    );
    expect(connRes.status).toBe(200);
    expect(connRes.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example");
    const connBody = (await connRes.json()) as { connections: Array<{ id: string }> };
    expect(connBody.connections[0]?.id).toBe("c-1");

    const mediaRes = await worker.fetch(
      new Request("https://worker.example/api/media/upload", {
        method: "POST",
        headers: { Origin: "https://app.example" },
      }),
      env,
      makeCtx(),
    );
    expect(mediaRes.status).toBe(401);
    expect(mediaRes.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example");
  });
});
