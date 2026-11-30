/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import type { z } from "zod";
import {
  countGraphemes,
  getProvider,
  humanizedCause,
  isPlatformId,
  mastodonWeightedLength,
  validateBlueskyText,
  validateLinkedinText,
  validateMastodonText,
  validateThreadsText,
  validateXText,
} from "@ghost/publishers";
import {
  mcpInputSchemas,
  toolAnnotations,
  zodToJsonSchema,
  type JsonSchema,
} from "./schemas.js";
import {
  McpOperationError,
  type McpAuthContext,
  type McpBackendPort,
  type McpDraft,
  type McpScope,
  type McpValidatePostResult,
} from "./types.js";

const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const DEFAULT_SERVER_INFO = { name: "ghost-profile-mcp", version: "0.1.0" };
const PUBLISHABLE_DRAFT_STATUSES = new Set(["approved", "scheduled"]);

export interface McpToolDefinition {
  name: string;
  description: string;
  scope: McpScope;
  inputSchema: JsonSchema;
  annotations: (typeof toolAnnotations)[keyof typeof toolAnnotations];
}

interface InternalToolSpec<T extends z.ZodTypeAny = z.ZodTypeAny> {
  name: keyof typeof mcpInputSchemas;
  scope: McpScope;
  description: string;
  inputSchema: T;
  annotations: (typeof toolAnnotations)[keyof typeof toolAnnotations];
  run: (
    input: z.infer<T>,
    ctx: McpAuthContext,
    backend: McpBackendPort,
  ) => Promise<Record<string, unknown>> | Record<string, unknown>;
}

function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return mime === "application/json" || mime.endsWith("+json");
}

function requireAuth(ctx: McpAuthContext): void {
  if (!ctx || typeof ctx.workspaceId !== "string" || !ctx.workspaceId.trim()) {
    throw new McpOperationError("Unauthorized: missing workspace context", 401);
  }
}

function requireScope(ctx: McpAuthContext, scope: McpScope): void {
  if (!ctx.scopes.includes(scope)) {
    throw new McpOperationError(`Forbidden: missing required scope '${scope}'`, 403, {
      code: "INSUFFICIENT_SCOPE",
      requiredScope: scope,
    });
  }
}

function assertWorkspaceMatch(
  entityWorkspaceId: string | undefined,
  expectedWorkspaceId: string,
): void {
  if (entityWorkspaceId && entityWorkspaceId !== expectedWorkspaceId) {
    throw new McpOperationError("Not found", 404);
  }
}

function assertConfirmed(confirmed: unknown, action: string): void {
  if (confirmed !== true) {
    throw new McpOperationError(
      `RF-05 blocked ${action}: explicit confirmation (confirmed: true) is required.`,
      400,
      { code: "RF05_CONFIRMATION_REQUIRED" },
    );
  }
}

function assertRf05Publishable(draft: McpDraft, action: "publish" | "schedule"): void {
  if (!PUBLISHABLE_DRAFT_STATUSES.has(draft.status)) {
    throw new McpOperationError(
      `RF-05 / Content Gate blocked ${action}: draft '${draft.id}' has status '${draft.status}', ` +
        "but human approval is required ('approved' or 'scheduled').",
      409,
      {
        code: "RF05_APPROVAL_REQUIRED",
        draftId: draft.id,
        draftStatus: draft.status,
      },
    );
  }
  if (draft.gateStatus !== "approved") {
    const gateStatus = draft.gateStatus ?? "pending";
    throw new McpOperationError(
      `RF-05 / Content Gate blocked ${action}: Content Gate status is '${gateStatus}' (must be 'approved').`,
      409,
      {
        code: "CONTENT_GATE_REQUIRED",
        draftId: draft.id,
        gateStatus,
      },
    );
  }
}

function defaultValidatePost(input: {
  text: string;
  platform?: string;
  maxCharacters?: number;
}): McpValidatePostResult {
  const text = input.text ?? "";
  const graphemes = countGraphemes(text);
  const mastodonLength = mastodonWeightedLength(text);
  const bluesky = validateBlueskyText(text);
  const mastodon = validateMastodonText(text, input.maxCharacters ?? 500);
  const linkedin = validateLinkedinText(text);
  const threads = validateThreadsText(text);
  const x = validateXText(text);
  const issues =
    input.platform && isPlatformId(input.platform)
      ? getProvider(input.platform).validate({ text }, { maxCharacters: input.maxCharacters })
      : [];
  return {
    graphemes,
    mastodonLength,
    bluesky,
    mastodon,
    linkedin,
    threads,
    x,
    issues,
  };
}

function conciseSummary(name: string, result: Record<string, unknown>): string {
  const draft = result.draft as { id?: string; title?: string | null } | undefined;
  switch (name) {
    case "list_drafts":
      return `${Array.isArray(result.drafts) ? result.drafts.length : 0} drafts${
        result.hasMore ? " (more available)" : ""
      }`;
    case "list_connections":
      return `${Array.isArray(result.connections) ? result.connections.length : 0} connections`;
    case "list_queue":
      return `${Array.isArray(result.targets) ? result.targets.length : 0} delivery targets${
        result.hasMore ? " (more available)" : ""
      }`;
    case "validate_post":
      return `Validated ${String(result.graphemes ?? 0)} graphemes; ${
        Array.isArray(result.issues) ? result.issues.length : 0
      } platform-specific issues`;
    case "publish_draft": {
      const results = Array.isArray(result.results) ? result.results : [];
      const succeeded = results.filter(
        (item) => (item as { status?: string }).status === "published",
      ).length;
      return `Published ${succeeded} of ${results.length} targets${
        result.stopped ? "; stopped early" : ""
      }`;
    }
    case "schedule_draft":
      return `Scheduled ${
        Array.isArray(result.targets) ? result.targets.length : 0
      } delivery targets for ${String(result.scheduledFor ?? "the requested time")}`;
    case "cancel_delivery": {
      const target = result.target as { status?: string } | undefined;
      return `cancel_delivery: ${target?.status ?? "done"}`;
    }
    case "retry_delivery":
      return `retry_delivery: ${String(result.status ?? "started")}${
        result.skipped ? " (already published)" : ""
      }`;
    case "reschedule_delivery":
      return `reschedule_delivery: scheduled for ${String(
        result.scheduledFor ?? "the requested time",
      )}`;
    case "get_draft":
    case "create_draft":
    case "duplicate_draft":
      return `${name}: ${draft?.title || "Draft"} (${draft?.id ?? "saved"})`;
    case "set_draft_variant":
      return "set_draft_variant: variant saved";
    default:
      return `${name}: ${result.ok === true ? "done" : "completed"}`;
  }
}

function buildToolSpecs(): InternalToolSpec[] {
  return [
    {
      name: "list_connections",
      scope: "read",
      annotations: toolAnnotations.read,
      description: "List connected social accounts and provider configuration for the workspace.",
      inputSchema: mcpInputSchemas.list_connections,
      run: async (_input, ctx, backend) => {
        const res = await backend.listConnections(ctx);
        return {
          ...res,
          connections: res.connections.filter((c) => c.workspaceId === ctx.workspaceId),
        };
      },
    },
    {
      name: "list_drafts",
      scope: "read",
      annotations: toolAnnotations.read,
      description: "List workspace content drafts, newest updated first.",
      inputSchema: mcpInputSchemas.list_drafts,
      run: async (input, ctx, backend) => {
        const res = await backend.listDrafts(ctx, input.limit);
        return {
          ...res,
          drafts: res.drafts.filter((d) => d.workspaceId === ctx.workspaceId),
        };
      },
    },
    {
      name: "get_draft",
      scope: "read",
      annotations: toolAnnotations.read,
      description: "Get one workspace draft with its variants, media, and delivery targets.",
      inputSchema: mcpInputSchemas.get_draft,
      run: async (input, ctx, backend) => {
        const res = await backend.getDraft(ctx, input.draftId);
        if (!res) throw new McpOperationError("Not found", 404);
        assertWorkspaceMatch(res.draft.workspaceId, ctx.workspaceId);
        return res;
      },
    },
    {
      name: "create_draft",
      scope: "draft:write",
      annotations: toolAnnotations.create,
      description: "Create a new draft in the workspace.",
      inputSchema: mcpInputSchemas.create_draft,
      run: async (input, ctx, backend) => {
        const res = await backend.createDraft(ctx, input);
        assertWorkspaceMatch(res.draft.workspaceId, ctx.workspaceId);
        return res;
      },
    },
    {
      name: "update_draft",
      scope: "draft:write",
      annotations: toolAnnotations.update,
      description: "Update a workspace draft.",
      inputSchema: mcpInputSchemas.update_draft,
      run: async (input, ctx, backend) => {
        const { draftId, ...patch } = input;
        const existing = await backend.getDraft(ctx, draftId);
        if (!existing) throw new McpOperationError("Not found", 404);
        assertWorkspaceMatch(existing.draft.workspaceId, ctx.workspaceId);
        return backend.updateDraft(ctx, draftId, patch);
      },
    },
    {
      name: "duplicate_draft",
      scope: "draft:write",
      annotations: toolAnnotations.create,
      description: "Duplicate a workspace draft and its supported media and variants.",
      inputSchema: mcpInputSchemas.duplicate_draft,
      run: async (input, ctx, backend) => {
        const existing = await backend.getDraft(ctx, input.draftId);
        if (!existing) throw new McpOperationError("Not found", 404);
        assertWorkspaceMatch(existing.draft.workspaceId, ctx.workspaceId);
        const res = await backend.duplicateDraft(ctx, input.draftId);
        assertWorkspaceMatch(res.draft.workspaceId, ctx.workspaceId);
        return res;
      },
    },
    {
      name: "delete_draft",
      scope: "draft:write",
      annotations: toolAnnotations.delete,
      description: "Delete a workspace draft.",
      inputSchema: mcpInputSchemas.delete_draft,
      run: async (input, ctx, backend) => {
        const existing = await backend.getDraft(ctx, input.draftId);
        if (!existing) throw new McpOperationError("Not found", 404);
        assertWorkspaceMatch(existing.draft.workspaceId, ctx.workspaceId);
        return backend.deleteDraft(ctx, input.draftId);
      },
    },
    {
      name: "set_draft_variant",
      scope: "draft:write",
      annotations: toolAnnotations.update,
      description: "Create or update a platform-specific draft variant.",
      inputSchema: mcpInputSchemas.set_draft_variant,
      run: async (input, ctx, backend) => {
        const existing = await backend.getDraft(ctx, input.draftId);
        if (!existing) throw new McpOperationError("Not found", 404);
        assertWorkspaceMatch(existing.draft.workspaceId, ctx.workspaceId);
        const { draftId, ...variantInput } = input;
        return backend.setDraftVariant(ctx, draftId, variantInput);
      },
    },
    {
      name: "delete_draft_variant",
      scope: "draft:write",
      annotations: toolAnnotations.delete,
      description: "Delete a platform-specific draft variant.",
      inputSchema: mcpInputSchemas.delete_draft_variant,
      run: async (input, ctx, backend) => {
        const existing = await backend.getDraft(ctx, input.draftId);
        if (!existing) throw new McpOperationError("Not found", 404);
        assertWorkspaceMatch(existing.draft.workspaceId, ctx.workspaceId);
        return backend.deleteDraftVariant(ctx, input.draftId, input.platform);
      },
    },
    {
      name: "validate_post",
      scope: "read",
      annotations: toolAnnotations.read,
      description: "Validate post text against supported platform limits.",
      inputSchema: mcpInputSchemas.validate_post,
      run: async (input, _ctx, backend) => {
        const result = backend.validatePost
          ? await backend.validatePost(input)
          : defaultValidatePost(input);
        return result as unknown as Record<string, unknown>;
      },
    },
    {
      name: "publish_draft",
      scope: "publish:approved",
      annotations: toolAnnotations.publish,
      description:
        "Publish an RF-05 approved draft to selected connected accounts in the workspace.",
      inputSchema: mcpInputSchemas.publish_draft,
      run: async (input, ctx, backend) => {
        assertConfirmed(input.confirmed, "publish_draft");
        const existing = await backend.getDraft(ctx, input.draftId);
        if (!existing) throw new McpOperationError("Not found", 404);
        assertWorkspaceMatch(existing.draft.workspaceId, ctx.workspaceId);
        assertRf05Publishable(existing.draft, "publish");
        return backend.publishDraft(ctx, input.draftId, {
          connectionIds: input.connectionIds,
        });
      },
    },
    {
      name: "schedule_draft",
      scope: "schedule:write",
      annotations: toolAnnotations.update,
      description:
        "Schedule an RF-05 approved draft for selected connected accounts in the workspace.",
      inputSchema: mcpInputSchemas.schedule_draft,
      run: async (input, ctx, backend) => {
        assertConfirmed(input.confirmed, "schedule_draft");
        const existing = await backend.getDraft(ctx, input.draftId);
        if (!existing) throw new McpOperationError("Not found", 404);
        assertWorkspaceMatch(existing.draft.workspaceId, ctx.workspaceId);
        assertRf05Publishable(existing.draft, "schedule");
        return backend.scheduleDraft(ctx, input.draftId, {
          connectionIds: input.connectionIds,
          runAt: input.runAt,
          cancelOthers: input.cancelOthers,
        });
      },
    },
    {
      name: "list_queue",
      scope: "read",
      annotations: toolAnnotations.read,
      description: "List scheduled and recent delivery targets for the workspace.",
      inputSchema: mcpInputSchemas.list_queue,
      run: async (input, ctx, backend) => {
        const res = await backend.listQueue(ctx, input.limit);
        return {
          ...res,
          targets: res.targets.filter(
            (t) => !t.workspaceId || t.workspaceId === ctx.workspaceId,
          ),
        };
      },
    },
    {
      name: "cancel_delivery",
      scope: "schedule:write",
      annotations: toolAnnotations.delete,
      description: "Cancel a pending delivery target in the workspace.",
      inputSchema: mcpInputSchemas.cancel_delivery,
      run: async (input, ctx, backend) => {
        const res = await backend.cancelDelivery(ctx, input.targetId);
        assertWorkspaceMatch(res.target.workspaceId, ctx.workspaceId);
        return res;
      },
    },
    {
      name: "retry_delivery",
      scope: "publish:approved",
      annotations: toolAnnotations.publish,
      description: "Retry a failed or canceled delivery target in the workspace (RF-05 guarded).",
      inputSchema: mcpInputSchemas.retry_delivery,
      run: async (input, ctx, backend) => {
        assertConfirmed(input.confirmed, "retry_delivery");

        let targetWorkspaceId: string | undefined;
        let targetStatus: string;
        let draftId: string;

        if (backend.getTarget) {
          const found = await backend.getTarget(ctx, input.targetId);
          if (!found) throw new McpOperationError("Not found", 404);
          targetWorkspaceId = found.target.workspaceId;
          targetStatus = found.target.status;
          draftId = found.target.draftId;
        } else {
          const queue = await backend.listQueue(ctx, 100);
          const found = queue.targets.find((t) => t.id === input.targetId);
          if (!found) throw new McpOperationError("Not found", 404);
          targetWorkspaceId = found.workspaceId;
          targetStatus = found.status;
          draftId = found.draft.id;
        }

        assertWorkspaceMatch(targetWorkspaceId, ctx.workspaceId);

        if (targetStatus === "ambiguous") {
          throw new McpOperationError(
            "Cannot retry delivery target in 'ambiguous' state: manual verification is required to avoid duplicate posts.",
            409,
            {
              code: "AMBIGUOUS_TARGET",
              targetId: input.targetId,
              targetStatus,
            },
          );
        }

        const existingDraft = await backend.getDraft(ctx, draftId);
        if (!existingDraft) throw new McpOperationError("Not found", 404);
        assertWorkspaceMatch(existingDraft.draft.workspaceId, ctx.workspaceId);
        assertRf05Publishable(existingDraft.draft, "publish");

        return backend.retryDelivery(ctx, input.targetId);
      },
    },
    {
      name: "reschedule_delivery",
      scope: "schedule:write",
      annotations: toolAnnotations.update,
      description: "Change a delivery target scheduled time in the workspace.",
      inputSchema: mcpInputSchemas.reschedule_delivery,
      run: async (input, ctx, backend) =>
        backend.rescheduleDelivery(ctx, input.targetId, { runAt: input.runAt }),
    },
  ];
}

function toToolErrorResult(error: unknown) {
  const rawStatus = Number((error as { status?: unknown })?.status ?? 500);
  let status: number;
  if (rawStatus >= 400 && rawStatus < 600) status = rawStatus;
  else if (rawStatus < 500) status = 400;
  else status = 500;

  const message = error instanceof Error ? error.message : "Server error";
  let safeMessage = message;
  if (status === 401 && (!message || message === "Server error")) {
    safeMessage = "Unauthorized";
  } else if (status >= 500) {
    safeMessage = humanizedCause(message) ?? "Something went wrong on the server";
  }

  const details =
    error instanceof McpOperationError && status < 500 && status !== 401
      ? error.details
      : undefined;

  return {
    isError: true,
    content: [{ type: "text" as const, text: safeMessage }],
    structuredContent: { error: safeMessage, status, ...(details ?? {}) },
  };
}

function safeJsonRpcId(id: unknown): string | number | null {
  return typeof id === "string" || typeof id === "number" ? id : null;
}

export interface McpHandlerOptions {
  backend: McpBackendPort;
  serverInfo?: { name: string; version: string };
}

export interface McpJsonRpcResponse {
  status: number;
  body: Record<string, unknown> | null;
}

export function createMcpHandler(options: McpHandlerOptions) {
  const specs = buildToolSpecs();
  const specsByName = new Map(specs.map((spec) => [spec.name as string, spec]));
  const serverInfo = options.serverInfo ?? DEFAULT_SERVER_INFO;

  function listTools(): McpToolDefinition[] {
    return specs.map((spec) => ({
      name: spec.name,
      description: spec.description,
      scope: spec.scope,
      inputSchema: zodToJsonSchema(spec.inputSchema),
      annotations: spec.annotations,
    }));
  }

  async function handleJsonRpc(
    payload: unknown,
    ctx: McpAuthContext,
  ): Promise<McpJsonRpcResponse> {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return {
        status: 400,
        body: {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid Request" },
        },
      };
    }

    const req = payload as Record<string, unknown>;
    if (req.jsonrpc !== "2.0" || typeof req.method !== "string" || !req.method) {
      return {
        status: 400,
        body: {
          jsonrpc: "2.0",
          id: safeJsonRpcId(req.id),
          error: { code: -32600, message: "Invalid Request" },
        },
      };
    }

    const hasId = "id" in req && req.id !== undefined;
    const id = safeJsonRpcId(req.id);
    const method = req.method;
    const params =
      req.params && typeof req.params === "object" && !Array.isArray(req.params)
        ? (req.params as Record<string, unknown>)
        : {};

    if (method === "subscriptions/listen") {
      if (!hasId) return { status: 202, body: null };
      return {
        status: 200,
        body: {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: "Method not found" },
        },
      };
    }

    if (method === "notifications/initialized" || (!hasId && method.startsWith("notifications/"))) {
      return { status: 202, body: null };
    }

    if (method === "initialize") {
      const protocolVersion =
        typeof params.protocolVersion === "string" && params.protocolVersion.trim()
          ? params.protocolVersion
          : DEFAULT_PROTOCOL_VERSION;
      return {
        status: 200,
        body: {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo,
          },
        },
      };
    }

    if (method === "tools/list") {
      try {
        requireAuth(ctx);
      } catch (err) {
        return {
          status: 401,
          body: {
            jsonrpc: "2.0",
            id,
            error: {
              code: -32001,
              message: err instanceof Error ? err.message : "Unauthorized",
            },
          },
        };
      }
      return {
        status: 200,
        body: {
          jsonrpc: "2.0",
          id,
          result: {
            tools: listTools().map(({ scope: _scope, ...tool }) => tool),
          },
        },
      };
    }

    if (method === "tools/call") {
      const name = typeof params.name === "string" ? params.name : "";
      const spec = specsByName.get(name);
      if (!spec) {
        return {
          status: 200,
          body: {
            jsonrpc: "2.0",
            id,
            error: { code: -32602, message: `Unknown tool: ${name || "(missing)"}` },
          },
        };
      }

      let toolResult: Record<string, unknown>;
      try {
        requireAuth(ctx);
        requireScope(ctx, spec.scope);
        const parsed = spec.inputSchema.safeParse(params.arguments ?? {});
        if (!parsed.success) {
          const msg = parsed.error.issues
            .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
            .join("; ");
          throw new McpOperationError(msg || "Invalid tool arguments", 400);
        }
        const output = await spec.run(parsed.data, ctx, options.backend);
        toolResult = {
          content: [{ type: "text" as const, text: conciseSummary(name, output) }],
          structuredContent: output,
        };
      } catch (error) {
        toolResult = toToolErrorResult(error);
      }

      if (!hasId) return { status: 202, body: null };
      return {
        status: 200,
        body: {
          jsonrpc: "2.0",
          id,
          result: toolResult,
        },
      };
    }

    if (!hasId) return { status: 202, body: null };
    return {
      status: 200,
      body: {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: "Method not found" },
      },
    };
  }

  async function handleRequest(request: Request, ctx: McpAuthContext): Promise<Response> {
    if (request.method === "GET" || request.method === "DELETE") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "POST" },
      });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "POST" },
      });
    }
    if (!isJsonContentType(request.headers.get("content-type"))) {
      return Response.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Content-Type must be application/json" },
        },
        { status: 415 },
      );
    }

    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      return Response.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        },
        { status: 400 },
      );
    }

    const res = await handleJsonRpc(parsedBody, ctx);
    if (res.body === null) {
      return new Response(null, { status: res.status });
    }
    return Response.json(res.body, { status: res.status });
  }

  return {
    handleRequest,
    handleJsonRpc,
    listTools,
  };
}
