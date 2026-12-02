import { describe, expect, it, vi } from "vitest";
import {
  consumePublishTargetById,
  executeClaimedTarget,
  runDeliveryTick,
  SubrequestBudget,
} from "../src/delivery.js";
import { memoryMediaStore } from "../src/media-store.js";
import {
  createSupabaseBridge,
  type ContentItemRow,
  type IntegrationConnectionRow,
  type PublishTargetCheckpoint,
  type PublishTargetRow,
  type SupabaseBridge,
  type TargetExecutionContext,
} from "../src/supabase-bridge.js";

function createMockBridge(opts: {
  target: PublishTargetRow;
  contentItem: ContentItemRow;
  connection: IntegrationConnectionRow;
  accessToken?: string;
  refreshToken?: string;
}) {
  const target = structuredClone(opts.target);
  const contentItem = structuredClone(opts.contentItem);
  const connection = structuredClone(opts.connection);
  const checkpoints: PublishTargetCheckpoint[] = [];
  const failedUpdates: Array<{
    status: string;
    nextRetryAt: string | null;
    errorCode: string | null;
    errorMessage: string;
    checkpointJson: PublishTargetCheckpoint;
    attemptCount?: number;
  }> = [];
  const publishedUpdates: Array<{ remotePostId: string | null; remoteUrl: string | null }> = [];
  const connectionStatusUpdates: string[] = [];
  const heartbeats: Array<{ workerId: string; overdueCount: number }> = [];

  const bridge: SupabaseBridge = {
    async claimDueTargets({ now }) {
      target.status = "publishing";
      target.claim_id = "claim-1";
      target.claimed_at = now.toISOString();
      target.attempt_count += 1;
      return [structuredClone(target)];
    },
    async claimTargetById({ now }) {
      target.status = "publishing";
      target.claim_id = "claim-1";
      target.claimed_at = now.toISOString();
      target.attempt_count += 1;
      return structuredClone(target);
    },
    async getTargetContext(workspaceId, targetId): Promise<TargetExecutionContext | null> {
      if (workspaceId !== target.workspace_id || targetId !== target.id) return null;
      return {
        target: structuredClone(target),
        contentItem: structuredClone(contentItem),
        variant: null,
        media: [],
        connection: structuredClone(connection),
        credentials: {
          accessToken: opts.accessToken ?? "li-token",
          refreshToken: opts.refreshToken ?? "li-refresh",
          expiresAt: Date.now() + 3600_000,
          personUrn: "urn:li:person:abc123",
        },
      };
    },
    async renewClaimLease() {},
    async updateCheckpoint(_ws, _id, _claim, checkpoint) {
      checkpoints.push(checkpoint);
      target.checkpoint_json = checkpoint;
    },
    async markTargetPublished(_ws, _id, _claim, result) {
      target.status = "published";
      target.remote_post_id = result.remotePostId;
      target.remote_url = result.remoteUrl;
      target.checkpoint_json = result.checkpointJson;
      publishedUpdates.push({
        remotePostId: result.remotePostId,
        remoteUrl: result.remoteUrl,
      });
      return true;
    },
    async markTargetFailed(_ws, _id, _claim, update) {
      target.status = update.status;
      target.next_retry_at = update.nextRetryAt;
      target.error_code = update.errorCode;
      target.error_message = update.errorMessage;
      target.checkpoint_json = update.checkpointJson;
      if (update.attemptCount !== undefined) target.attempt_count = update.attemptCount;
      failedUpdates.push(update);
      return true;
    },
    async updateConnectionStatus(_ws, _connId, status) {
      connection.status = status;
      connectionStatusUpdates.push(status);
    },
    async coordinateOAuthRefresh({ currentCreds, refresh }) {
      return refresh(currentCreds);
    },
    async writeHeartbeat(hb) {
      heartbeats.push({ workerId: hb.workerId, overdueCount: hb.overdueCount });
    },
    async getMediaMetaByKey() {
      return null;
    },
    async authenticateApiKey() {
      return null;
    },
    createMcpBackend() {
      throw new Error("not used");
    },
  };

  return {
    bridge,
    target,
    checkpoints,
    failedUpdates,
    publishedUpdates,
    connectionStatusUpdates,
    heartbeats,
  };
}

function baseRows() {
  const now = "2026-11-29T12:00:00.000Z";
  const target: PublishTargetRow = {
    id: "target-1",
    workspace_id: "ws-tenant-1",
    content_item_id: "item-1",
    calendar_entry_id: null,
    connection_id: "conn-1",
    variant_id: null,
    status: "scheduled",
    scheduled_for: now,
    next_retry_at: null,
    attempt_count: 0,
    claim_id: null,
    claimed_at: null,
    remote_post_id: null,
    remote_url: null,
    checkpoint_json: {},
    error_code: null,
    error_message: null,
    created_at: now,
    updated_at: now,
  };
  const contentItem: ContentItemRow = {
    id: "item-1",
    workspace_id: "ws-tenant-1",
    status: "approved",
    topic: "Test",
    body: "Publishing from Cloudflare delivery worker",
    scheduled_for: now,
    published_at: null,
    created_at: now,
    updated_at: now,
  };
  const connection: IntegrationConnectionRow = {
    id: "conn-1",
    workspace_id: "ws-tenant-1",
    provider: "linkedin",
    status: "connected",
    transport: "direct",
    handle: "alice",
    display_name: "Alice",
    avatar_url: null,
    instance_url: null,
    meta_json: {},
    token_ref: "linkedin_token_ws-tenant-1",
    expires_at: "2026-12-30T00:00:00.000Z",
    created_at: now,
    updated_at: now,
  };
  return { target, contentItem, connection };
}

describe("delivery execution", () => {
  it("publishes approved target using @ghost/publishers and persists checkpoint + heartbeat", async () => {
    const rows = baseRows();
    const mock = createMockBridge(rows);
    const fetchMock = vi.fn(async () => {
      return new Response("{}", {
        status: 201,
        headers: { "x-restli-id": "urn:li:share:777" },
      });
    });

    const tick = await runDeliveryTick(
      {
        bridge: mock.bridge,
        store: memoryMediaStore(),
        fetchImpl: fetchMock as unknown as typeof fetch,
        env: {
          mediaSigningSecret: "secret-1234567890123456",
          publicBaseUrl: "https://worker.example",
        },
      },
      { now: new Date("2026-11-29T12:01:00.000Z") },
    );

    expect(tick.claimed).toBe(1);
    expect(tick.processed).toBe(1);
    expect(mock.publishedUpdates).toEqual([
      {
        remotePostId: "urn:li:share:777",
        remoteUrl: "https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A777/",
      },
    ]);
    expect(mock.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(mock.heartbeats.length).toBe(1);
  });

  it("blocks unapproved content items under RF-05", async () => {
    const rows = baseRows();
    rows.contentItem.status = "draft";
    const mock = createMockBridge(rows);

    const outcome = await executeClaimedTarget(
      {
        bridge: mock.bridge,
        store: memoryMediaStore(),
        env: {
          mediaSigningSecret: "secret-1234567890123456",
          publicBaseUrl: "https://worker.example",
        },
      },
      { ...rows.target, status: "publishing", claim_id: "claim-1", attempt_count: 1 },
    );

    expect(outcome.status).toBe("failed");
    expect(mock.failedUpdates[0]?.errorCode).toBe("rf05_blocked");
  });

  it("marks unconfirmed/network-post errors as ambiguous without auto-retry", async () => {
    const rows = baseRows();
    const mock = createMockBridge(rows);
    const fetchMock = vi.fn(async () => {
      throw new Error("socket hang up");
    });

    const outcome = await executeClaimedTarget(
      {
        bridge: mock.bridge,
        store: memoryMediaStore(),
        fetchImpl: fetchMock as unknown as typeof fetch,
        env: {
          mediaSigningSecret: "secret-1234567890123456",
          publicBaseUrl: "https://worker.example",
        },
      },
      { ...rows.target, status: "publishing", claim_id: "claim-1", attempt_count: 1 },
      { now: new Date("2026-11-29T12:00:00.000Z") },
    );

    expect(outcome.status).toBe("ambiguous");
    expect(mock.failedUpdates[0]).toMatchObject({
      status: "ambiguous",
      nextRetryAt: null,
      errorCode: "unconfirmed",
    });
  });

  it("reschedules retryable 429/500 responses with exponential backoff", async () => {
    const rows = baseRows();
    const mock = createMockBridge(rows);
    const fetchMock = vi.fn(async () => new Response("rate limited", { status: 429 }));
    const now = new Date("2026-11-29T12:00:00.000Z");

    const outcome = await executeClaimedTarget(
      {
        bridge: mock.bridge,
        store: memoryMediaStore(),
        fetchImpl: fetchMock as unknown as typeof fetch,
        env: {
          mediaSigningSecret: "secret-1234567890123456",
          publicBaseUrl: "https://worker.example",
        },
      },
      { ...rows.target, status: "publishing", claim_id: "claim-1", attempt_count: 2 },
      { now },
    );

    expect(outcome.status).toBe("scheduled");
    expect(mock.failedUpdates[0]?.status).toBe("scheduled");
    expect(mock.failedUpdates[0]?.nextRetryAt).toBe(
      new Date(now.getTime() + 120_000).toISOString(),
    );
  });

  it("marks connection expired and target failed on 401 auth failure", async () => {
    const rows = baseRows();
    const mock = createMockBridge(rows);
    const fetchMock = vi.fn(async () => new Response("invalid token", { status: 401 }));

    const outcome = await executeClaimedTarget(
      {
        bridge: mock.bridge,
        store: memoryMediaStore(),
        fetchImpl: fetchMock as unknown as typeof fetch,
        env: {
          mediaSigningSecret: "secret-1234567890123456",
          publicBaseUrl: "https://worker.example",
        },
      },
      { ...rows.target, status: "publishing", claim_id: "claim-1", attempt_count: 1 },
    );

    expect(outcome.status).toBe("failed");
    expect(mock.connectionStatusUpdates).toContain("expired");
    expect(mock.failedUpdates[0]?.nextRetryAt).toBeNull();
  });

  it("parks video processing in processing_media and resumes without burning attempt_count", async () => {
    const rows = baseRows();
    const store = memoryMediaStore();
    await store.put("ws-tenant-1/clip.mp4", new Uint8Array(80_000), "video/mp4");

    const mock = createMockBridge(rows);
    mock.bridge.getTargetContext = async () => ({
      target: structuredClone(mock.target),
      contentItem: structuredClone(rows.contentItem),
      variant: null,
      media: [
        {
          id: "pm-1",
          workspace_id: "ws-tenant-1",
          post_id: "item-1",
          media_id: "m-1",
          position: 0,
          segment_index: 0,
          alt_text: null,
          width: 1280,
          height: 720,
          storage_provider: "r2",
          storage_key: "ws-tenant-1/clip.mp4",
          cover_storage_key: null,
          video_meta_json: {
            durationMs: 10_000,
            videoCodec: "avc",
            audioCodec: "aac",
            fps: 30,
            faststart: true,
          },
          created_at: rows.target.created_at,
          media_items: { mime: "video/mp4", size: 80_000, remote_url: null },
        },
      ],
      connection: structuredClone(rows.connection),
      credentials: {
        accessToken: "li-token",
        personUrn: "urn:li:person:abc123",
      },
    });

    let pollCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("action=initializeUpload")) {
        return Response.json({
          value: {
            video: "urn:li:video:v1",
            uploadToken: "tok-1",
            uploadInstructions: [
              { uploadUrl: "https://upload.example/part1", firstByte: 0, lastByte: 79_999 },
            ],
          },
        });
      }
      if (url.startsWith("https://upload.example/part1")) {
        return new Response(null, { status: 200, headers: { ETag: '"etag-1"' } });
      }
      if (url.includes("action=finalizeUpload")) {
        return new Response(null, { status: 200 });
      }
      if (url.includes("/rest/videos/")) {
        pollCount += 1;
        // First run returns PROCESSING -> parks; second run returns AVAILABLE.
        const status = pollCount === 1 ? "PROCESSING" : "AVAILABLE";
        return Response.json({ status });
      }
      if (url.includes("/rest/posts")) {
        return new Response("{}", {
          status: 201,
          headers: { "x-restli-id": "urn:li:share:video-ok" },
        });
      }
      return new Response("unexpected", { status: 500 });
    });

    const firstOutcome = await executeClaimedTarget(
      {
        bridge: mock.bridge,
        store,
        fetchImpl: fetchMock as unknown as typeof fetch,
        env: {
          mediaSigningSecret: "secret-1234567890123456",
          publicBaseUrl: "https://worker.example",
        },
      },
      { ...rows.target, status: "publishing", claim_id: "claim-1", attempt_count: 1 },
      {
        now: new Date("2026-11-29T12:00:00.000Z"),
        budget: new SubrequestBudget(20),
        deadline: Date.now() + 500,
      },
    );

    expect(firstOutcome.status).toBe("processing_media");
    expect(mock.target.attempt_count).toBe(0);
    expect(mock.target.checkpoint_json.pending).toBeDefined();

    mock.target.status = "publishing";
    mock.target.claim_id = "claim-2";
    mock.target.attempt_count = 1;

    const secondOutcome = await executeClaimedTarget(
      {
        bridge: mock.bridge,
        store,
        fetchImpl: fetchMock as unknown as typeof fetch,
        env: {
          mediaSigningSecret: "secret-1234567890123456",
          publicBaseUrl: "https://worker.example",
        },
      },
      structuredClone(mock.target),
      { now: new Date("2026-11-29T12:01:00.000Z") },
    );

    expect(secondOutcome.status).toBe("published");
    expect(secondOutcome.remotePostId).toBe("urn:li:share:video-ok");
  });

  it("P1-1: claimTargetById explicitly rejects ambiguous targets and never republishes them", async () => {
    const rows = baseRows();
    const targets = new Map<string, PublishTargetRow>([
      [
        "target-ambiguous",
        {
          ...rows.target,
          id: "target-ambiguous",
          status: "ambiguous",
          error_code: "unconfirmed",
          error_message: "network timeout during POST",
        },
      ],
      [
        "target-scheduled",
        {
          ...rows.target,
          id: "target-scheduled",
          status: "scheduled",
        },
      ],
    ]);
    const patchCalls: string[] = [];

    const supabaseFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const parsed = new URL(url);
      const method = (init?.method ?? "GET").toUpperCase();

      if (parsed.pathname === "/rest/v1/publish_targets") {
        const idFilter = parsed.searchParams.get("id")?.replace(/^eq\./, "") ?? "";
        const target = targets.get(idFilter);
        if (method === "GET") {
          return Response.json(target ? [structuredClone(target)] : []);
        }
        if (method === "PATCH") {
          patchCalls.push(url);
          if (!target) return Response.json([]);
          const patch = JSON.parse(String(init?.body ?? "{}")) as Partial<PublishTargetRow>;
          Object.assign(target, patch);
          return Response.json([structuredClone(target)]);
        }
      }
      return new Response("Unexpected fetch", { status: 500 });
    };

    const bridge = createSupabaseBridge({
      supabaseUrl: "https://supabase.test",
      serviceRoleKey: "service-role",
      apiKeyHmacSecret: "hmac-secret-1234567890",
      fetchImpl: supabaseFetch,
    });

    const claimedAmbiguous = await bridge.claimTargetById({
      targetId: "target-ambiguous",
      now: new Date("2026-11-29T12:05:00.000Z"),
      staleClaimMs: 60_000,
    });
    expect(claimedAmbiguous).toBeNull();
    expect(patchCalls).toEqual([]);
    expect(targets.get("target-ambiguous")?.status).toBe("ambiguous");

    const externalPublishFetch = vi.fn(async () => new Response("should not publish", { status: 500 }));
    const outcome = await consumePublishTargetById(
      {
        bridge,
        store: memoryMediaStore(),
        fetchImpl: externalPublishFetch as unknown as typeof fetch,
        env: {
          mediaSigningSecret: "secret-1234567890123456",
          publicBaseUrl: "https://worker.example",
        },
      },
      "target-ambiguous",
      { now: new Date("2026-11-29T12:05:00.000Z") },
    );
    expect(outcome).toEqual({
      targetId: "target-ambiguous",
      workspaceId: "",
      status: "skipped",
      skipped: true,
    });
    expect(externalPublishFetch).not.toHaveBeenCalled();

    // Sanity check: claimable scheduled target still succeeds
    const claimedScheduled = await bridge.claimTargetById({
      targetId: "target-scheduled",
      now: new Date("2026-11-29T12:05:00.000Z"),
      staleClaimMs: 60_000,
    });
    expect(claimedScheduled?.status).toBe("publishing");
    expect(patchCalls).toHaveLength(1);
  });

  it("bloqueia publicação multicanal quando texto contém termo confidencial sob NDA ativo", async () => {
    const baseTarget: PublishTargetRow = {
      id: "t-nda-1",
      workspace_id: "ws-nda",
      content_item_id: "c-nda-1",
      calendar_entry_id: null,
      connection_id: "conn-nda-1",
      variant_id: null,
      status: "publishing",
      scheduled_for: null,
      claim_id: "claim-nda-1",
      claimed_at: "2026-12-02T10:00:00.000Z",
      attempt_count: 1,
      next_retry_at: null,
      remote_post_id: null,
      remote_url: null,
      error_code: null,
      error_message: null,
      checkpoint_json: {},
      created_at: "2026-12-02T09:50:00.000Z",
      updated_at: "2026-12-02T10:00:00.000Z",
    };
    const mock = createMockBridge({
      target: baseTarget,
      contentItem: {
        id: "c-nda-1",
        workspace_id: "ws-nda",
        topic: "Post NDA",
        body: "Fechámos acordo confidencial com Banco Atlântico Secreto.",
        status: "approved",
        scheduled_for: null,
        published_at: null,
        created_at: "2026-12-02T09:00:00.000Z",
        updated_at: "2026-12-02T09:00:00.000Z",
      },
      connection: {
        id: "conn-nda-1",
        workspace_id: "ws-nda",
        provider: "linkedin",
        status: "connected",
        transport: "direct",
        handle: "ana",
        display_name: "Ana",
        avatar_url: null,
        instance_url: null,
        meta_json: {},
        token_ref: "li-tok",
        expires_at: null,
        created_at: "2026-12-02T09:00:00.000Z",
        updated_at: "2026-12-02T09:00:00.000Z",
      },
    });
    mock.bridge.listRedactionRules = async () => [
      { forbidden_term: "Banco Atlântico Secreto", substitute_term: "[Instituição]", is_active: true },
    ];
    const providerFetchSpy = vi.fn(async () => new Response("ok", { status: 200 }));

    const outcome = await executeClaimedTarget(
      {
        bridge: mock.bridge,
        store: memoryMediaStore(),
        fetchImpl: providerFetchSpy as unknown as typeof fetch,
        env: { mediaSigningSecret: "secret-1234567890", publicBaseUrl: "https://worker.example" },
      },
      baseTarget,
      { now: new Date("2026-12-02T10:01:00.000Z") },
    );

    expect(outcome.status).toBe("failed");
    expect(outcome.error).toContain("NDA");
    expect(providerFetchSpy).not.toHaveBeenCalled();
    expect(mock.failedUpdates[0]?.errorCode).toBe("nda_redaction_blocked");
    expect(mock.failedUpdates[0]?.errorMessage).not.toContain("Banco Atlântico Secreto");
  });
});
