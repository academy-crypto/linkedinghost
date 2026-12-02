import { describe, expect, it, vi } from "vitest";
import { createSupabaseBridge } from "../src/supabase-bridge.js";

const ctx = {
  workspaceId: "ws-1",
  actorUserId: "user-1",
  scopes: ["read", "draft:write", "schedule:write", "publish:approved"] as const,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("supabase-bridge P1-3, P1-1 & P2-3", () => {
  it("P2-3: getMediaMetaByKey queries or=(storage_key.eq.<key>,cover_storage_key.eq.<key>)", async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("post_media?")) {
        return jsonResponse([
          {
            workspace_id: "ws-1",
            storage_key: "ws-1/video.mp4",
            cover_storage_key: "ws-1/cover.png",
            media_items: { mime: "video/mp4" },
          },
        ]);
      }
      return jsonResponse([]);
    });

    const bridge = createSupabaseBridge({
      supabaseUrl: "https://sb.example",
      serviceRoleKey: "srk",
      apiKeyHmacSecret: "hmac",
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    const coverMeta = await bridge.getMediaMetaByKey("ws-1/cover.png");
    expect(coverMeta).toEqual({ workspaceId: "ws-1", mime: "image/png" });
    const calledUrl = String(fetchSpy.mock.calls[0]?.[0]);
    expect(calledUrl).toContain(
      "or=(storage_key.eq.ws-1%2Fcover.png,cover_storage_key.eq.ws-1%2Fcover.png)",
    );

    const videoMeta = await bridge.getMediaMetaByKey("ws-1/video.mp4");
    expect(videoMeta).toEqual({ workspaceId: "ws-1", mime: "video/mp4" });
  });

  it("P1-3: toMcpDraft populates gateStatus from content_gate_results", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("content_items?")) {
        return jsonResponse([
          {
            id: "draft-1",
            workspace_id: "ws-1",
            status: "approved",
            topic: "Topic",
            body: "Body",
            last_gate_result_id: "gate-1",
            scheduled_for: null,
            published_at: null,
            created_at: "2026-11-30T00:00:00Z",
            updated_at: "2026-11-30T00:00:00Z",
          },
        ]);
      }
      if (url.includes("content_gate_results?")) {
        return jsonResponse([
          {
            id: "gate-1",
            content_item_id: "draft-1",
            status: "failed",
            created_at: "2026-11-30T00:00:00Z",
          },
        ]);
      }
      return jsonResponse([]);
    });

    const bridge = createSupabaseBridge({
      supabaseUrl: "https://sb.example",
      serviceRoleKey: "srk",
      apiKeyHmacSecret: "hmac",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const mcp = bridge.createMcpBackend();
    const res = await mcp.getDraft(ctx, "draft-1");
    expect(res?.draft.gateStatus).toBe("failed");
  });

  it("P1-3: updateDraft and setDraftVariant reset content_items.status to draft", async () => {
    const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ url, method, body });

      if (url.includes("content_items?") && method === "PATCH") {
        return jsonResponse([{ id: "draft-1", status: "draft" }]);
      }
      if (url.includes("content_variants") && method === "POST") {
        return jsonResponse([
          {
            id: "var-1",
            workspace_id: "ws-1",
            content_item_id: "draft-1",
            platform: "x",
            body: "Updated X",
            options_json: {},
            created_at: "2026-11-30T00:00:00Z",
            updated_at: "2026-11-30T00:00:00Z",
          },
        ]);
      }
      return jsonResponse([]);
    });

    const bridge = createSupabaseBridge({
      supabaseUrl: "https://sb.example",
      serviceRoleKey: "srk",
      apiKeyHmacSecret: "hmac",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const mcp = bridge.createMcpBackend();

    await mcp.updateDraft(ctx, "draft-1", { baseBody: "Edited body" });
    const updatePatch = calls.find((c) => c.url.includes("content_items?") && c.method === "PATCH");
    expect(updatePatch?.body?.status).toBe("draft");
    expect(updatePatch?.body?.last_gate_result_id).toBeNull();

    calls.length = 0;
    await mcp.setDraftVariant(ctx, "draft-1", { platform: "x", body: "Edited variant" });
    const variantItemPatch = calls.find(
      (c) => c.url.includes("content_items?") && c.method === "PATCH",
    );
    expect(variantItemPatch?.body?.status).toBe("draft");
    expect(variantItemPatch?.body?.last_gate_result_id).toBeNull();
  });

  it("P1-3: publishDraft and scheduleDraft reuse existing manual target instead of duplicating", async () => {
    const targetRows: Array<Record<string, unknown>> = [
      {
        id: "target-existing",
        workspace_id: "ws-1",
        content_item_id: "draft-1",
        calendar_entry_id: null,
        connection_id: "conn-1",
        variant_id: null,
        status: "pending",
        scheduled_for: null,
        next_retry_at: null,
        attempt_count: 0,
        claim_id: null,
        claimed_at: null,
        remote_post_id: null,
        remote_url: null,
        checkpoint_json: {},
        error_code: null,
        error_message: null,
        created_at: "2026-11-30T00:00:00Z",
        updated_at: "2026-11-30T00:00:00Z",
      },
    ];
    let postInserts = 0;

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("integration_connections?")) {
        return jsonResponse([
          {
            id: "conn-1",
            workspace_id: "ws-1",
            provider: "linkedin",
            status: "connected",
            transport: "direct",
            handle: "alice",
            display_name: "Alice",
            avatar_url: null,
            instance_url: null,
            meta_json: {},
            token_ref: "ref",
            expires_at: null,
            created_at: "2026-11-30T00:00:00Z",
            updated_at: "2026-11-30T00:00:00Z",
          },
        ]);
      }
      if (url.includes("publish_targets") && method === "POST") {
        postInserts += 1;
        return jsonResponse(targetRows);
      }
      if (url.includes("publish_targets") && method === "PATCH") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        Object.assign(targetRows[0]!, body);
        return jsonResponse([targetRows[0]]);
      }
      if (url.includes("publish_targets?")) {
        return jsonResponse([targetRows[0]]);
      }
      if (url.includes("content_items?")) {
        return jsonResponse([
          {
            id: "draft-1",
            workspace_id: "ws-1",
            status: "approved",
            topic: "Topic",
            body: "Body",
            created_at: "2026-11-30T00:00:00Z",
            updated_at: "2026-11-30T00:00:00Z",
          },
        ]);
      }
      if (url.includes("content_gate_results?")) {
        return jsonResponse([
          {
            id: "gate-1",
            content_item_id: "draft-1",
            status: "approved",
            created_at: "2026-11-30T00:00:00Z",
          },
        ]);
      }
      return jsonResponse([]);
    });

    const bridge = createSupabaseBridge({
      supabaseUrl: "https://sb.example",
      serviceRoleKey: "srk",
      apiKeyHmacSecret: "hmac",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const mcp = bridge.createMcpBackend();

    const sched = await mcp.scheduleDraft(ctx, "draft-1", {
      connectionIds: ["conn-1", "conn-1"],
      runAt: "2026-12-01T10:00:00.000Z",
    });
    expect(postInserts).toBe(0);
    expect(sched.targets).toHaveLength(1);
    expect(sched.targets[0]?.id).toBe("target-existing");
    expect(sched.targets[0]?.status).toBe("scheduled");

    const pub = await mcp.publishDraft(ctx, "draft-1", { connectionIds: ["conn-1"] });
    expect(postInserts).toBe(0);
    expect(pub.results[0]?.targetId).toBe("target-existing");
    expect(pub.results[0]?.skipped).toBe(false);

    // Once published, calling publishDraft again skips without creating a duplicate.
    targetRows[0]!.status = "published";
    targetRows[0]!.remote_post_id = "urn:li:share:123";
    const pubAgain = await mcp.publishDraft(ctx, "draft-1", { connectionIds: ["conn-1"] });
    expect(postInserts).toBe(0);
    expect(pubAgain.results[0]?.skipped).toBe(true);
    expect(pubAgain.results[0]?.status).toBe("published");
  });

  it("P1-1: retryDelivery rejects ambiguous targets in supabase-bridge", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("publish_targets?")) {
        return jsonResponse([
          {
            id: "target-amb",
            workspace_id: "ws-1",
            content_item_id: "draft-1",
            calendar_entry_id: null,
            connection_id: "conn-1",
            variant_id: null,
            status: "ambiguous",
            scheduled_for: null,
            next_retry_at: null,
            attempt_count: 1,
            claim_id: null,
            claimed_at: null,
            remote_post_id: null,
            remote_url: null,
            checkpoint_json: {},
            error_code: null,
            error_message: "Timeout",
            created_at: "2026-11-30T00:00:00Z",
            updated_at: "2026-11-30T00:00:00Z",
          },
        ]);
      }
      return jsonResponse([]);
    });

    const bridge = createSupabaseBridge({
      supabaseUrl: "https://sb.example",
      serviceRoleKey: "srk",
      apiKeyHmacSecret: "hmac",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const mcp = bridge.createMcpBackend();

    await expect(mcp.retryDelivery(ctx, "target-amb")).rejects.toMatchObject({
      status: 409,
      details: { code: "AMBIGUOUS_TARGET" },
    });
  });

  it("P2-6: authenticateApiKey recusa chave expirada e aceita chave com expires_at futuro", async () => {
    let mockedExpiresAt: string | null = new Date(Date.now() - 60_000).toISOString();
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("workspace_api_keys?")) {
        const match = url.match(/key_hash=eq\.([^&]+)/);
        const keyHash = match ? decodeURIComponent(match[1]!) : "";
        return jsonResponse([
          {
            id: "key-1",
            workspace_id: "ws-1",
            created_by: "user-1",
            key_hash: keyHash,
            scopes: ["read"],
            expires_at: mockedExpiresAt,
          },
        ]);
      }
      return jsonResponse([]);
    });

    const bridge = createSupabaseBridge({
      supabaseUrl: "https://sb.example",
      serviceRoleKey: "srk",
      apiKeyHmacSecret: "hmac",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const expiredAuth = await bridge.authenticateApiKey("gp_live_testkey");
    expect(expiredAuth).toBeNull();

    mockedExpiresAt = new Date(Date.now() + 86_400_000).toISOString();
    const validAuth = await bridge.authenticateApiKey("gp_live_testkey");
    expect(validAuth?.id).toBe("key-1");
    expect(validAuth?.workspaceId).toBe("ws-1");
  });
});
