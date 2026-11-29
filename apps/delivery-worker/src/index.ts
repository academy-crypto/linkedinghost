/**
 * Derived in part from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { createMcpHandler } from "@ghost/mcp-server";
import type { MediaStore } from "@ghost/publishers";
import {
  consumePublishTargetById,
  parseSubrequestLimit,
  runDeliveryTick,
  SubrequestBudget,
  type QueueProducerLike,
} from "./delivery.js";
import {
  assertSafeStorageKey,
  memoryMediaStore,
  r2MediaStore,
  serveMediaBytes,
  timingSafeEqualStrings,
  verifyPublicMediaSig,
  type R2BucketLike,
} from "./media-store.js";
import { createSupabaseBridge, type SupabaseBridge } from "./supabase-bridge.js";

export interface DeliveryWorkerEnv {
  MEDIA?: R2BucketLike;
  PUBLISH_QUEUE?: QueueProducerLike;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  INTERNAL_TICK_SECRET?: string;
  MEDIA_SIGNING_SECRET?: string;
  API_KEY_HMAC_SECRET?: string;
  MEDIA_PUBLIC_BASE_URL?: string;
  PUBLIC_BASE_URL?: string;
  SUBREQUEST_LIMIT?: string | number;
  WORKER_ID?: string;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

export interface ScheduledControllerLike {
  cron: string;
  scheduledTime: number;
}

export interface QueueMessageLike<T = unknown> {
  id: string;
  body: T;
  ack(): void;
  retry(): void;
}

export interface MessageBatchLike<T = unknown> {
  queue: string;
  messages: readonly QueueMessageLike<T>[];
}

export interface WorkerOverrides {
  bridge?: SupabaseBridge;
  store?: MediaStore;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

const JWT_LIKE_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function extractBearerToken(req: Request): string | null {
  const auth = req.headers.get("Authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim() || null;
  }
  return null;
}

function isAuthorizedTickToken(req: Request, expectedSecret: string | undefined): boolean {
  if (!expectedSecret || expectedSecret.length < 16) return false;
  const token = extractBearerToken(req) ?? req.headers.get("X-Internal-Secret")?.trim() ?? null;
  if (!token) return false;
  // Never accept user JWTs on internal cron routes.
  if (JWT_LIKE_RE.test(token)) return false;
  return timingSafeEqualStrings(token, expectedSecret);
}

function resolveBridge(env: DeliveryWorkerEnv, overrides?: WorkerOverrides): SupabaseBridge {
  if (overrides?.bridge) return overrides.bridge;
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured");
  }
  return createSupabaseBridge({
    supabaseUrl: env.SUPABASE_URL,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    apiKeyHmacSecret: env.API_KEY_HMAC_SECRET ?? env.MEDIA_SIGNING_SECRET ?? "",
    fetchImpl: overrides?.fetchImpl,
  });
}

function resolveStore(env: DeliveryWorkerEnv, overrides?: WorkerOverrides): MediaStore {
  if (overrides?.store) return overrides.store;
  if (env.MEDIA) return r2MediaStore(env.MEDIA);
  return memoryMediaStore();
}

export function createWorker(overrides?: WorkerOverrides) {
  const getNow = overrides?.now ?? (() => new Date());

  return {
    async fetch(
      req: Request,
      env: DeliveryWorkerEnv,
      ctx: ExecutionContextLike,
    ): Promise<Response> {
      const url = new URL(req.url);
      const pathname = url.pathname;

      if (pathname === "/health" && req.method === "GET") {
        return Response.json({
          ok: true,
          service: "ghost-delivery-worker",
          hasMediaBinding: Boolean(env.MEDIA || overrides?.store),
          hasQueueBinding: Boolean(env.PUBLISH_QUEUE),
        });
      }

      if (pathname === "/internal/tick") {
        if (req.method !== "POST") {
          return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
        }
        if (!isAuthorizedTickToken(req, env.INTERNAL_TICK_SECRET)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        const bridge = resolveBridge(env, overrides);
        const store = resolveStore(env, overrides);
        const budget = new SubrequestBudget(parseSubrequestLimit(env.SUBREQUEST_LIMIT));
        const task = runDeliveryTick(
          {
            bridge,
            store,
            fetchImpl: overrides?.fetchImpl,
            env: {
              mediaSigningSecret: env.MEDIA_SIGNING_SECRET ?? "",
              publicBaseUrl: env.PUBLIC_BASE_URL ?? url.origin,
              mediaPublicBaseUrl: env.MEDIA_PUBLIC_BASE_URL,
              workerId: env.WORKER_ID,
            },
          },
          {
            now: getNow(),
            budget,
            queue: env.PUBLISH_QUEUE ?? null,
          },
        );
        ctx.waitUntil(task.then(() => undefined).catch(() => undefined));
        const result = await task;
        return Response.json({ ok: true, ...result });
      }

      if (pathname.startsWith("/media/public/")) {
        if (req.method !== "GET" && req.method !== "HEAD") {
          return new Response("Method not allowed", {
            status: 405,
            headers: { Allow: "GET, HEAD" },
          });
        }
        const rawKey = pathname.slice("/media/public/".length);
        let key: string;
        try {
          key = assertSafeStorageKey(decodeURIComponent(rawKey));
        } catch {
          return Response.json({ error: "Invalid key" }, { status: 400 });
        }

        const exp = Number(url.searchParams.get("exp"));
        const sig = url.searchParams.get("sig") ?? "";
        const verified = await verifyPublicMediaSig(
          env.MEDIA_SIGNING_SECRET ?? "",
          key,
          exp,
          sig,
          getNow().getTime(),
        );
        if (!verified.ok) {
          return Response.json({ error: verified.error }, { status: 403 });
        }

        const bridge = resolveBridge(env, overrides);
        const mediaMeta = await bridge.getMediaMetaByKey(key);
        if (!mediaMeta) {
          return Response.json({ error: "Not found" }, { status: 404 });
        }

        const store = resolveStore(env, overrides);
        return serveMediaBytes(store, key, req, {
          mime: mediaMeta.mime,
          cacheControl: "no-store",
        });
      }

      if (pathname === "/mcp") {
        const bridge = resolveBridge(env, overrides);
        const store = resolveStore(env, overrides);
        const mcpHandler = createMcpHandler({
          backend: bridge.createMcpBackend({
            appUrl: env.PUBLIC_BASE_URL ?? url.origin,
            onScheduleOrPublishTarget: async (targetId) => {
              if (env.PUBLISH_QUEUE) {
                await env.PUBLISH_QUEUE.send({ targetId, workspaceId: "" });
                return;
              }
              const budget = new SubrequestBudget(parseSubrequestLimit(env.SUBREQUEST_LIMIT));
              await consumePublishTargetById(
                {
                  bridge,
                  store,
                  fetchImpl: overrides?.fetchImpl,
                  env: {
                    mediaSigningSecret: env.MEDIA_SIGNING_SECRET ?? "",
                    publicBaseUrl: env.PUBLIC_BASE_URL ?? url.origin,
                    mediaPublicBaseUrl: env.MEDIA_PUBLIC_BASE_URL,
                    workerId: env.WORKER_ID,
                  },
                },
                targetId,
                { now: getNow(), budget },
              );
            },
          }),
        });

        if (req.method === "GET" || req.method === "DELETE") {
          return mcpHandler.handleRequest(req, {
            workspaceId: "",
            actorUserId: null,
            scopes: [],
          });
        }

        const rawApiKey =
          extractBearerToken(req) ?? req.headers.get("X-API-Key")?.trim() ?? "";
        if (!rawApiKey || JWT_LIKE_RE.test(rawApiKey)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        const auth = await bridge.authenticateApiKey(rawApiKey);
        if (!auth) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        return mcpHandler.handleRequest(req, {
          workspaceId: auth.workspaceId,
          actorUserId: auth.actorUserId,
          scopes: auth.scopes,
        });
      }

      return Response.json({ error: "Not found" }, { status: 404 });
    },

    async scheduled(
      _controller: ScheduledControllerLike,
      env: DeliveryWorkerEnv,
      ctx: ExecutionContextLike,
    ): Promise<void> {
      const bridge = resolveBridge(env, overrides);
      const store = resolveStore(env, overrides);
      const budget = new SubrequestBudget(parseSubrequestLimit(env.SUBREQUEST_LIMIT));
      const task = runDeliveryTick(
        {
          bridge,
          store,
          fetchImpl: overrides?.fetchImpl,
          env: {
            mediaSigningSecret: env.MEDIA_SIGNING_SECRET ?? "",
            publicBaseUrl: env.PUBLIC_BASE_URL ?? "",
            mediaPublicBaseUrl: env.MEDIA_PUBLIC_BASE_URL,
            workerId: env.WORKER_ID,
          },
        },
        {
          now: getNow(),
          budget,
          queue: env.PUBLISH_QUEUE ?? null,
        },
      );
      ctx.waitUntil(task);
      await task;
    },

    async queue(
      batch: MessageBatchLike<{ targetId: string; workspaceId?: string }>,
      env: DeliveryWorkerEnv,
      _ctx: ExecutionContextLike,
    ): Promise<void> {
      const bridge = resolveBridge(env, overrides);
      const store = resolveStore(env, overrides);
      const budget = new SubrequestBudget(parseSubrequestLimit(env.SUBREQUEST_LIMIT));

      for (const message of batch.messages) {
        try {
          await consumePublishTargetById(
            {
              bridge,
              store,
              fetchImpl: overrides?.fetchImpl,
              env: {
                mediaSigningSecret: env.MEDIA_SIGNING_SECRET ?? "",
                publicBaseUrl: env.PUBLIC_BASE_URL ?? "",
                mediaPublicBaseUrl: env.MEDIA_PUBLIC_BASE_URL,
                workerId: env.WORKER_ID,
              },
            },
            message.body.targetId,
            { now: getNow(), budget },
          );
          message.ack();
        } catch {
          message.retry();
        }
      }
    },
  };
}

const defaultWorker = createWorker();

export default defaultWorker;
