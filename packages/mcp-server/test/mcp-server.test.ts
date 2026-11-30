import { describe, expect, it } from "vitest";
import {
  createMcpHandler,
  MCP_SCOPES,
  McpOperationError,
  type McpAuthContext,
  type McpBackendPort,
  type McpConnection,
  type McpDraft,
  type McpQueueTarget,
  type McpScope,
  type McpTarget,
} from "../src/index.js";

function makeInMemoryBackend(): {
  backend: McpBackendPort;
  drafts: Map<string, McpDraft>;
  connections: Map<string, McpConnection>;
  targets: Map<string, McpTarget>;
} {
  const now = "2026-11-29T12:00:00.000Z";
  const connections = new Map<string, McpConnection>([
    [
      "conn-a-1",
      {
        id: "conn-a-1",
        workspaceId: "ws-a",
        platform: "linkedin",
        displayName: "Alice A",
        handle: "alice-a",
        avatarUrl: null,
        instanceUrl: null,
        status: "connected",
        metaJson: {},
        createdAt: now,
      },
    ],
    [
      "conn-b-1",
      {
        id: "conn-b-1",
        workspaceId: "ws-b",
        platform: "x",
        displayName: "Bob B",
        handle: "@bob",
        avatarUrl: null,
        instanceUrl: null,
        status: "connected",
        metaJson: {},
        createdAt: now,
      },
    ],
  ]);

  const drafts = new Map<string, McpDraft>([
    [
      "draft-a-unapproved",
      {
        id: "draft-a-unapproved",
        workspaceId: "ws-a",
        userId: "user-a",
        title: "Unapproved Draft",
        baseBody: "Draft body waiting for human approval.",
        selectedConnectionIds: ["conn-a-1"],
        status: "draft",
        gateStatus: "pending",
        createdAt: now,
        updatedAt: now,
        variants: [],
        media: [],
        targets: [],
      },
    ],
    [
      "draft-a-approved",
      {
        id: "draft-a-approved",
        workspaceId: "ws-a",
        userId: "user-a",
        title: "Approved Post",
        baseBody: "Human-approved LinkedIn post ready to publish.",
        selectedConnectionIds: ["conn-a-1"],
        status: "approved",
        gateStatus: "approved",
        createdAt: now,
        updatedAt: now,
        variants: [],
        media: [],
        targets: [],
      },
    ],
    [
      "draft-b-approved",
      {
        id: "draft-b-approved",
        workspaceId: "ws-b",
        userId: "user-b",
        title: "Workspace B Secret",
        baseBody: "Belongs to workspace B only.",
        selectedConnectionIds: ["conn-b-1"],
        status: "approved",
        gateStatus: "approved",
        createdAt: now,
        updatedAt: now,
        variants: [],
        media: [],
        targets: [],
      },
    ],
  ]);

  const targets = new Map<string, McpTarget>([
    [
      "target-a-1",
      {
        id: "target-a-1",
        workspaceId: "ws-a",
        draftId: "draft-a-approved",
        connectionId: "conn-a-1",
        variantId: null,
        status: "scheduled",
        scheduledFor: "2026-12-01T10:00:00.000Z",
        remotePostId: null,
        remoteUrl: null,
        errorMessage: null,
        attemptCount: 0,
        jobId: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      "target-b-1",
      {
        id: "target-b-1",
        workspaceId: "ws-b",
        draftId: "draft-b-approved",
        connectionId: "conn-b-1",
        variantId: null,
        status: "scheduled",
        scheduledFor: "2026-12-01T10:00:00.000Z",
        remotePostId: null,
        remoteUrl: null,
        errorMessage: null,
        attemptCount: 0,
        jobId: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      "target-a-ambiguous",
      {
        id: "target-a-ambiguous",
        workspaceId: "ws-a",
        draftId: "draft-a-approved",
        connectionId: "conn-a-1",
        variantId: null,
        status: "ambiguous",
        scheduledFor: null,
        remotePostId: null,
        remoteUrl: null,
        errorMessage: "Timeout during publish",
        attemptCount: 1,
        jobId: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      "target-a-unapproved",
      {
        id: "target-a-unapproved",
        workspaceId: "ws-a",
        draftId: "draft-a-unapproved",
        connectionId: "conn-a-1",
        variantId: null,
        status: "failed",
        scheduledFor: null,
        remotePostId: null,
        remoteUrl: null,
        errorMessage: "Failed earlier",
        attemptCount: 1,
        jobId: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
  ]);

  let seq = 1;
  const backend: McpBackendPort = {
    async listConnections(ctx) {
      return {
        connections: [...connections.values()].filter((c) => c.workspaceId === ctx.workspaceId),
        configured: { linkedin: true, threads: false, x: true },
        appUrl: "https://app.ghostprofile.test",
      };
    },
    async listDrafts(ctx, limit) {
      const list = [...drafts.values()].filter((d) => d.workspaceId === ctx.workspaceId);
      return { drafts: list.slice(0, limit), hasMore: list.length > limit };
    },
    async getDraft(ctx, draftId) {
      const found = drafts.get(draftId);
      if (!found || found.workspaceId !== ctx.workspaceId) return null;
      return { draft: found };
    },
    async createDraft(ctx, input) {
      const id = `draft-new-${seq++}`;
      const draft: McpDraft = {
        id,
        workspaceId: ctx.workspaceId,
        userId: ctx.actorUserId ?? "system",
        title: input.title ?? null,
        baseBody: input.baseBody ?? "",
        selectedConnectionIds: input.selectedConnectionIds ?? null,
        status: "draft",
        gateStatus: "pending",
        createdAt: now,
        updatedAt: now,
        variants: [],
        media: [],
        targets: [],
      };
      drafts.set(id, draft);
      return { draft };
    },
    async updateDraft(ctx, draftId, patch) {
      const found = drafts.get(draftId);
      if (!found || found.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      if (patch.title !== undefined) found.title = patch.title;
      if (patch.baseBody !== undefined) found.baseBody = patch.baseBody;
      if (patch.selectedConnectionIds !== undefined) {
        found.selectedConnectionIds = patch.selectedConnectionIds;
      }
      return { ok: true };
    },
    async duplicateDraft(ctx, draftId) {
      const found = drafts.get(draftId);
      if (!found || found.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      const copy: McpDraft = {
        ...structuredClone(found),
        id: `draft-copy-${seq++}`,
        status: "draft",
        gateStatus: "pending",
        targets: [],
      };
      drafts.set(copy.id, copy);
      return { draft: copy };
    },
    async deleteDraft(ctx, draftId) {
      const found = drafts.get(draftId);
      if (!found || found.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      drafts.delete(draftId);
      return { ok: true };
    },
    async setDraftVariant(ctx, draftId, input) {
      const found = drafts.get(draftId);
      if (!found || found.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      const variant = {
        id: `var-${seq++}`,
        workspaceId: ctx.workspaceId,
        draftId,
        platform: input.platform,
        body: input.body ?? null,
        optionsJson: (input.options ?? {}) as Record<string, unknown>,
        createdAt: now,
        updatedAt: now,
      };
      found.variants = [
        ...found.variants.filter((v) => v.platform !== input.platform),
        variant,
      ];
      return { variant };
    },
    async deleteDraftVariant(ctx, draftId, platform) {
      const found = drafts.get(draftId);
      if (!found || found.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      found.variants = found.variants.filter((v) => v.platform !== platform);
      return { ok: true };
    },
    async publishDraft(ctx, draftId, input) {
      const found = drafts.get(draftId);
      if (!found || found.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      const results = input.connectionIds.map((connectionId) => {
        const conn = connections.get(connectionId);
        if (!conn || conn.workspaceId !== ctx.workspaceId) {
          throw new McpOperationError("Connection not found", 404);
        }
        return {
          targetId: `target-pub-${seq++}`,
          connectionId: conn.id,
          platform: conn.platform,
          handle: conn.handle,
          displayName: conn.displayName,
          status: "published",
          permalink: "https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A1/",
          error: null,
          skipped: false,
        };
      });
      found.status = "published";
      return { results, draft: found };
    },
    async scheduleDraft(ctx, draftId, input) {
      const found = drafts.get(draftId);
      if (!found || found.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      const created: McpTarget[] = input.connectionIds.map((connectionId) => {
        const conn = connections.get(connectionId);
        if (!conn || conn.workspaceId !== ctx.workspaceId) {
          throw new McpOperationError("Connection not found", 404);
        }
        const target: McpTarget = {
          id: `target-sched-${seq++}`,
          workspaceId: ctx.workspaceId,
          draftId,
          connectionId,
          variantId: null,
          status: "scheduled",
          scheduledFor: input.runAt,
          remotePostId: null,
          remoteUrl: null,
          errorMessage: null,
          attemptCount: 0,
          jobId: null,
          createdAt: now,
          updatedAt: now,
        };
        targets.set(target.id, target);
        return target;
      });
      found.status = "scheduled";
      return { targets: created, scheduledFor: input.runAt };
    },
    async listQueue(ctx, limit) {
      const list: McpQueueTarget[] = [...targets.values()]
        .filter((t) => t.workspaceId === ctx.workspaceId)
        .slice(0, limit)
        .map((t) => {
          const d = drafts.get(t.draftId)!;
          const c = connections.get(t.connectionId)!;
          return {
            id: t.id,
            workspaceId: t.workspaceId,
            status: t.status,
            scheduledFor: t.scheduledFor,
            updatedAt: t.updatedAt,
            remoteUrl: t.remoteUrl,
            errorMessage: t.errorMessage,
            draft: {
              id: d.id,
              title: d.title,
              baseBody: d.baseBody,
              status: d.status,
              media: d.media,
            },
            connection: {
              id: c.id,
              platform: c.platform,
              handle: c.handle,
              displayName: c.displayName,
              avatarUrl: c.avatarUrl,
              status: c.status,
            },
          };
        });
      return { targets: list, hasMore: false };
    },
    async getTarget(ctx, targetId) {
      const target = targets.get(targetId);
      if (!target || target.workspaceId !== ctx.workspaceId) return null;
      return { target };
    },
    async cancelDelivery(ctx, targetId) {
      const target = targets.get(targetId);
      if (!target || target.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      target.status = "canceled";
      target.scheduledFor = null;
      return { target };
    },
    async retryDelivery(ctx, targetId) {
      const target = targets.get(targetId);
      if (!target || target.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      target.status = "published";
      target.remotePostId = "urn:li:share:999";
      return { status: "published", remotePostId: "urn:li:share:999" };
    },
    async rescheduleDelivery(ctx, targetId, input) {
      const target = targets.get(targetId);
      if (!target || target.workspaceId !== ctx.workspaceId) {
        throw new McpOperationError("Not found", 404);
      }
      target.scheduledFor = input.runAt;
      target.status = "scheduled";
      return { ok: true, scheduledFor: input.runAt };
    },
  };

  return { backend, drafts, connections, targets };
}

function ctxFor(workspaceId: string, scopes: readonly McpScope[] = MCP_SCOPES): McpAuthContext {
  return { workspaceId, actorUserId: `user-${workspaceId}`, scopes };
}

async function rpcPost(
  handler: ReturnType<typeof createMcpHandler>,
  ctx: McpAuthContext,
  body: unknown,
) {
  const req = new Request("https://worker.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const res = await handler.handleRequest(req, ctx);
  const json = res.status === 202 ? null : ((await res.json()) as Record<string, unknown>);
  return { status: res.status, json };
}

describe("@ghost/mcp-server", () => {
  it("handles JSON-RPC handshake, notifications, subscriptions/listen and rejects GET/DELETE", async () => {
    const { backend } = makeInMemoryBackend();
    const handler = createMcpHandler({ backend });
    const ctx = ctxFor("ws-a");

    const getRes = await handler.handleRequest(
      new Request("https://worker.example/mcp", { method: "GET" }),
      ctx,
    );
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toBe("POST");

    const delRes = await handler.handleRequest(
      new Request("https://worker.example/mcp", { method: "DELETE" }),
      ctx,
    );
    expect(delRes.status).toBe(405);

    const init = await rpcPost(handler, ctx, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });
    expect(init.status).toBe(200);
    expect(init.json).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: { listChanged: false } },
      },
    });

    const notif = await rpcPost(handler, ctx, {
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    expect(notif.status).toBe(202);
    expect(notif.json).toBeNull();

    const sub = await rpcPost(handler, ctx, {
      jsonrpc: "2.0",
      id: 2,
      method: "subscriptions/listen",
    });
    expect(sub.status).toBe(200);
    expect(sub.json).toMatchObject({
      jsonrpc: "2.0",
      id: 2,
      error: { code: -32601 },
    });
  });

  it("lists all 16 tools in tools/list with JSON schemas", async () => {
    const { backend } = makeInMemoryBackend();
    const handler = createMcpHandler({ backend });
    const res = await rpcPost(handler, ctxFor("ws-a", ["read"]), {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/list",
    });

    expect(res.status).toBe(200);
    const tools = (res.json?.result as { tools: Array<{ name: string; inputSchema: unknown }> })
      .tools;
    expect(tools.map((t) => t.name)).toEqual([
      "list_connections",
      "list_drafts",
      "get_draft",
      "create_draft",
      "update_draft",
      "duplicate_draft",
      "delete_draft",
      "set_draft_variant",
      "delete_draft_variant",
      "validate_post",
      "publish_draft",
      "schedule_draft",
      "list_queue",
      "cancel_delivery",
      "retry_delivery",
      "reschedule_delivery",
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema).toMatchObject({ type: "object" });
    }
  });

  it("executes all 16 tools end-to-end inside the workspace", async () => {
    const { backend, drafts } = makeInMemoryBackend();
    const handler = createMcpHandler({ backend });
    const ctx = ctxFor("ws-a");

    const callTool = async (name: string, args: Record<string, unknown> = {}) => {
      const res = await rpcPost(handler, ctx, {
        jsonrpc: "2.0",
        id: name,
        method: "tools/call",
        params: { name, arguments: args },
      });
      return res.json?.result as {
        isError?: boolean;
        structuredContent: Record<string, unknown>;
      };
    };

    const conns = await callTool("list_connections");
    expect(conns.isError).toBeUndefined();
    expect((conns.structuredContent.connections as Array<{ id: string }>).map((c) => c.id)).toEqual([
      "conn-a-1",
    ]);

    const list = await callTool("list_drafts", { limit: 10 });
    expect((list.structuredContent.drafts as unknown[]).length).toBe(2);

    const got = await callTool("get_draft", { draftId: "draft-a-approved" });
    expect((got.structuredContent.draft as { id: string }).id).toBe("draft-a-approved");

    const created = await callTool("create_draft", {
      title: "New Topic",
      baseBody: "Hello LinkedIn",
    });
    const newId = (created.structuredContent.draft as { id: string }).id;
    expect(newId).toBeTruthy();

    const updated = await callTool("update_draft", {
      draftId: newId,
      title: "Updated Topic",
    });
    expect(updated.structuredContent).toEqual({ ok: true });

    const variant = await callTool("set_draft_variant", {
      draftId: newId,
      platform: "x",
      body: "Short X post",
      options: { threadSegments: ["Short X post"] },
    });
    expect((variant.structuredContent.variant as { platform: string }).platform).toBe("x");

    const delVariant = await callTool("delete_draft_variant", {
      draftId: newId,
      platform: "x",
    });
    expect(delVariant.structuredContent).toEqual({ ok: true });

    const dup = await callTool("duplicate_draft", { draftId: newId });
    const dupId = (dup.structuredContent.draft as { id: string }).id;
    expect(dupId).not.toBe(newId);

    const del = await callTool("delete_draft", { draftId: dupId });
    expect(del.structuredContent).toEqual({ ok: true });
    expect(drafts.has(dupId)).toBe(false);

    const val = await callTool("validate_post", {
      text: "Hello world",
      platform: "linkedin",
    });
    expect(val.structuredContent.graphemes).toBe(11);
    expect(val.structuredContent.linkedin).toMatchObject({ ok: true });

    const sched = await callTool("schedule_draft", {
      draftId: "draft-a-approved",
      connectionIds: ["conn-a-1"],
      runAt: "2026-12-02T09:00:00.000Z",
      confirmed: true,
    });
    expect(sched.isError).toBeUndefined();
    expect((sched.structuredContent.targets as unknown[]).length).toBe(1);

    const queue = await callTool("list_queue", { limit: 10 });
    expect((queue.structuredContent.targets as unknown[]).length).toBeGreaterThanOrEqual(1);

    const resched = await callTool("reschedule_delivery", {
      targetId: "target-a-1",
      runAt: "2026-12-03T12:00:00.000Z",
    });
    expect(resched.structuredContent).toEqual({
      ok: true,
      scheduledFor: "2026-12-03T12:00:00.000Z",
    });

    const cancelled = await callTool("cancel_delivery", { targetId: "target-a-1" });
    expect((cancelled.structuredContent.target as { status: string }).status).toBe("canceled");

    const retried = await callTool("retry_delivery", {
      targetId: "target-a-1",
      confirmed: true,
    });
    expect(retried.structuredContent.status).toBe("published");

    const published = await callTool("publish_draft", {
      draftId: "draft-a-approved",
      connectionIds: ["conn-a-1"],
      confirmed: true,
    });
    expect(published.isError).toBeUndefined();
    expect(
      (published.structuredContent.results as Array<{ status: string }>)[0]?.status,
    ).toBe("published");
  });

  it("enforces strict workspaceId isolation across tenants", async () => {
    const { backend } = makeInMemoryBackend();
    const handler = createMcpHandler({ backend });
    const ctxA = ctxFor("ws-a");

    const getB = await rpcPost(handler, ctxA, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_draft", arguments: { draftId: "draft-b-approved" } },
    });
    expect(getB.json?.result).toMatchObject({
      isError: true,
      structuredContent: { status: 404 },
    });

    const pubB = await rpcPost(handler, ctxA, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "publish_draft",
        arguments: { draftId: "draft-b-approved", connectionIds: ["conn-b-1"], confirmed: true },
      },
    });
    expect(pubB.json?.result).toMatchObject({
      isError: true,
      structuredContent: { status: 404 },
    });

    const cancelB = await rpcPost(handler, ctxA, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "cancel_delivery", arguments: { targetId: "target-b-1" } },
    });
    expect(cancelB.json?.result).toMatchObject({
      isError: true,
      structuredContent: { status: 404 },
    });
  });

  it("rejects calls missing the required scope with 403", async () => {
    const { backend } = makeInMemoryBackend();
    const handler = createMcpHandler({ backend });

    const writeWithReadOnly = await rpcPost(handler, ctxFor("ws-a", ["read"]), {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "create_draft", arguments: { title: "Blocked" } },
    });
    expect(writeWithReadOnly.json?.result).toMatchObject({
      isError: true,
      structuredContent: { status: 403, requiredScope: "draft:write" },
    });

    const publishWithScheduleScope = await rpcPost(
      handler,
      ctxFor("ws-a", ["read", "draft:write", "schedule:write"]),
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "publish_draft",
          arguments: { draftId: "draft-a-approved", connectionIds: ["conn-a-1"], confirmed: true },
        },
      },
    );
    expect(publishWithScheduleScope.json?.result).toMatchObject({
      isError: true,
      structuredContent: { status: 403, requiredScope: "publish:approved" },
    });

    const retryWithScheduleScope = await rpcPost(
      handler,
      ctxFor("ws-a", ["read", "draft:write", "schedule:write"]),
      {
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: {
          name: "retry_delivery",
          arguments: { targetId: "target-a-1", confirmed: true },
        },
      },
    );
    expect(retryWithScheduleScope.json?.result).toMatchObject({
      isError: true,
      structuredContent: { status: 403, requiredScope: "publish:approved" },
    });

    const scheduleWithDraftScope = await rpcPost(
      handler,
      ctxFor("ws-a", ["read", "draft:write"]),
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "schedule_draft",
          arguments: {
            draftId: "draft-a-approved",
            connectionIds: ["conn-a-1"],
            runAt: "2026-12-01T10:00:00.000Z",
            confirmed: true,
          },
        },
      },
    );
    expect(scheduleWithDraftScope.json?.result).toMatchObject({
      isError: true,
      structuredContent: { status: 403, requiredScope: "schedule:write" },
    });
  });

  it("blocks publishing or scheduling unapproved drafts with 409 RF-05", async () => {
    const { backend } = makeInMemoryBackend();
    const handler = createMcpHandler({ backend });
    const ctx = ctxFor("ws-a");

    const pub = await rpcPost(handler, ctx, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "publish_draft",
        arguments: { draftId: "draft-a-unapproved", connectionIds: ["conn-a-1"], confirmed: true },
      },
    });
    expect(pub.json?.result).toMatchObject({
      isError: true,
      structuredContent: {
        status: 409,
        code: "RF05_APPROVAL_REQUIRED",
        draftStatus: "draft",
      },
    });
    expect(
      ((pub.json?.result as { content: Array<{ text: string }> }).content[0]?.text ?? ""),
    ).toContain("RF-05");

    const sched = await rpcPost(handler, ctx, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "schedule_draft",
        arguments: {
          draftId: "draft-a-unapproved",
          connectionIds: ["conn-a-1"],
          runAt: "2026-12-01T10:00:00.000Z",
          confirmed: true,
        },
      },
    });
    expect(sched.json?.result).toMatchObject({
      isError: true,
      structuredContent: {
        status: 409,
        code: "RF05_APPROVAL_REQUIRED",
      },
    });
  });

  it("requires confirmed: true for publish_draft, schedule_draft, and retry_delivery", async () => {
    const { backend } = makeInMemoryBackend();
    const handler = createMcpHandler({ backend });
    const ctx = ctxFor("ws-a");

    for (const [name, args] of [
      ["publish_draft", { draftId: "draft-a-approved", connectionIds: ["conn-a-1"] }],
      ["publish_draft", { draftId: "draft-a-approved", connectionIds: ["conn-a-1"], confirmed: false }],
      [
        "schedule_draft",
        {
          draftId: "draft-a-approved",
          connectionIds: ["conn-a-1"],
          runAt: "2026-12-01T10:00:00.000Z",
        },
      ],
      [
        "schedule_draft",
        {
          draftId: "draft-a-approved",
          connectionIds: ["conn-a-1"],
          runAt: "2026-12-01T10:00:00.000Z",
          confirmed: false,
        },
      ],
      ["retry_delivery", { targetId: "target-a-1" }],
      ["retry_delivery", { targetId: "target-a-1", confirmed: false }],
    ] as const) {
      const res = await rpcPost(handler, ctx, {
        jsonrpc: "2.0",
        id: name,
        method: "tools/call",
        params: { name, arguments: args },
      });
      expect(res.json?.result, `${name} should reject missing/false confirmed`).toMatchObject({
        isError: true,
        structuredContent: { status: 400 },
      });
    }
  });

  it("blocks retry_delivery on ambiguous targets and unapproved or gate-failed drafts", async () => {
    const { backend, drafts } = makeInMemoryBackend();
    const handler = createMcpHandler({ backend });
    const ctx = ctxFor("ws-a");

    const ambigRes = await rpcPost(handler, ctx, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "retry_delivery",
        arguments: { targetId: "target-a-ambiguous", confirmed: true },
      },
    });
    expect(ambigRes.json?.result).toMatchObject({
      isError: true,
      structuredContent: {
        status: 409,
        code: "AMBIGUOUS_TARGET",
        targetId: "target-a-ambiguous",
      },
    });

    const unapprovedRes = await rpcPost(handler, ctx, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "retry_delivery",
        arguments: { targetId: "target-a-unapproved", confirmed: true },
      },
    });
    expect(unapprovedRes.json?.result).toMatchObject({
      isError: true,
      structuredContent: {
        status: 409,
        code: "RF05_APPROVAL_REQUIRED",
      },
    });

    // Gate failed on an otherwise approved-status draft must also block retry_delivery and publish_draft
    const approvedDraft = drafts.get("draft-a-approved")!;
    approvedDraft.gateStatus = "failed";

    const gateBlockedRetry = await rpcPost(handler, ctx, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "retry_delivery",
        arguments: { targetId: "target-a-1", confirmed: true },
      },
    });
    expect(gateBlockedRetry.json?.result).toMatchObject({
      isError: true,
      structuredContent: {
        status: 409,
        code: "CONTENT_GATE_REQUIRED",
        gateStatus: "failed",
      },
    });
  });
});
