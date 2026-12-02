/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import {
  classifyProviderError,
  countGraphemes,
  estimateKeyFor,
  isAuthFailure,
  isFailureRetryable,
  LEASE_REFRESH_MS,
  MAX_PUBLISH_ATTEMPTS,
  parsePollConfig,
  PROCESSING_MARK,
  ProviderError,
  providerFor,
  providerFetch,
  PublishPartialError,
  resolvePublishSegments,
  retryDelayMs,
  safeHttpUrl,
  STALE_CLAIM_MS,
  statusAfterFailedPublish,
  targetRecordKey,
  UNCONFIRMED_POST_MARK,
  VIDEO_PROCESSING_DEADLINE_MS,
  type ConnectionMeta,
  type FetchLike,
  type MediaAttachment,
  type MediaReader,
  type MediaStore,
  type NormalizedPost,
  type PublishCheckpoint,
  type PublishPending,
  type PublishResult,
  type PublishResume,
} from "@ghost/publishers";
import { signPublicMediaUrl } from "./media-store.js";
import type {
  PostMediaRow,
  PublishTargetCheckpoint,
  PublishTargetRow,
  SupabaseBridge,
  TargetExecutionContext,
} from "./supabase-bridge.js";

export const FREE_PLAN_SUBREQUESTS = 50;
export const PUBLISH_RESERVE_CALLS = 6;
export const TICK_BATCH_LIMIT = 25;
export const INLINE_PUBLISH_MS = 20_000;

export class SubrequestBudget {
  used = 0;

  constructor(readonly limit: number = FREE_PLAN_SUBREQUESTS) {}

  count(n = 1): void {
    this.used += n;
  }

  get remaining(): number {
    return this.limit - this.used;
  }
}

export function parseSubrequestLimit(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return FREE_PLAN_SUBREQUESTS;
  const n = Number(String(raw).trim());
  return Number.isInteger(n) && n > 0 ? n : FREE_PLAN_SUBREQUESTS;
}

export function countingFetch(fetchImpl: FetchLike, budget: SubrequestBudget): FetchLike {
  return (input, init) => {
    budget.count();
    return fetchImpl(input, init);
  };
}

export function countingMediaStore(store: MediaStore, budget: SubrequestBudget): MediaStore {
  const counted: MediaStore = {
    get: (key) => {
      budget.count();
      return store.get(key);
    },
    put: (key, bytes, mime) => {
      budget.count();
      return store.put(key, bytes, mime);
    },
    delete: (key) => {
      budget.count();
      return store.delete(key);
    },
  };
  if (store.getRange) {
    const getRange = store.getRange.bind(store);
    counted.getRange = (key, start, end) => {
      budget.count();
      return getRange(key, start, end);
    };
  }
  if (store.size) {
    const size = store.size.bind(store);
    counted.size = (key) => {
      budget.count();
      return size(key);
    };
  }
  if (store.open) {
    const open = store.open.bind(store);
    counted.open = (key, range) => {
      budget.count();
      return open(key, range);
    };
  }
  return counted;
}

function mediaReaderFor(store: MediaStore): MediaReader | undefined {
  if (!store.getRange || !store.size || !store.open) return undefined;
  return {
    getRange: store.getRange.bind(store),
    size: store.size.bind(store),
    open: store.open.bind(store),
  };
}

function isVideoRow(row: PostMediaRow): boolean {
  return (row.media_items?.mime ?? "").toLowerCase().startsWith("video/");
}

function toMediaAttachment(row: PostMediaRow): MediaAttachment {
  const videoMeta = row.video_meta_json as MediaAttachment["video"] | null;
  return {
    storageKey: row.storage_key ?? undefined,
    mime: row.media_items?.mime ?? "application/octet-stream",
    size: row.media_items?.size ?? undefined,
    alt: row.alt_text ?? undefined,
    width: row.width ?? undefined,
    height: row.height ?? undefined,
    ...(isVideoRow(row) && videoMeta ? { video: videoMeta } : {}),
    ...(row.cover_storage_key ? { coverKey: row.cover_storage_key } : {}),
  };
}

export function buildNormalizedPostFromContext(ctx: TargetExecutionContext): NormalizedPost {
  const body = ctx.variant?.body ?? ctx.contentItem.body ?? "";
  const options = (ctx.variant?.options_json ?? {}) as Record<string, unknown>;
  const sortedMedia = [...ctx.media].sort((a, b) => a.position - b.position);

  const mediaForSegment = (segIdx: number): MediaAttachment[] =>
    sortedMedia.filter((m) => (m.segment_index ?? 0) === segIdx).map(toMediaAttachment);
  const segmentHasMedia = (segIdx: number): boolean =>
    sortedMedia.some((m) => (m.segment_index ?? 0) === segIdx);

  const visibility =
    options.visibility === "unlisted" ||
    options.visibility === "private" ||
    options.visibility === "direct" ||
    options.visibility === "public"
      ? options.visibility
      : "public";

  const postOptions: NonNullable<NormalizedPost["options"]> = {
    visibility,
    spoilerText: typeof options.spoilerText === "string" ? options.spoilerText : undefined,
    langs: Array.isArray(options.langs) ? (options.langs as string[]) : undefined,
    poll: parsePollConfig(options.poll) ?? undefined,
  };

  const rawSegs = Array.isArray(options.threadSegments)
    ? (options.threadSegments as unknown[]).filter((s): s is string => typeof s === "string")
    : null;

  if (rawSegs && rawSegs.length > 1) {
    const thread = rawSegs.map((text, idx) => {
      const segMedia = mediaForSegment(idx);
      return { text, media: segMedia.length ? segMedia : undefined, options: postOptions };
    });
    return {
      text: rawSegs[0] ?? "",
      media: mediaForSegment(0).length ? mediaForSegment(0) : undefined,
      thread,
      options: postOptions,
    };
  }

  const resolved = resolvePublishSegments(body, segmentHasMedia);

  if (resolved.length > 1) {
    const thread = resolved.map(({ text, segmentIndex }) => {
      const segMedia = mediaForSegment(segmentIndex);
      return { text, media: segMedia.length ? segMedia : undefined, options: postOptions };
    });
    const firstMedia = mediaForSegment(resolved[0]!.segmentIndex);
    return {
      text: resolved[0]!.text,
      media: firstMedia.length ? firstMedia : undefined,
      thread,
      options: postOptions,
    };
  }

  const only = resolved[0]!;
  const singleMedia = mediaForSegment(only.segmentIndex);
  return {
    text: only.text,
    media: singleMedia.length ? singleMedia : undefined,
    options: postOptions,
  };
}

async function hydrateMedia(content: NormalizedPost, store: MediaStore): Promise<NormalizedPost> {
  const fill = async (post: NormalizedPost): Promise<NormalizedPost> => {
    const media = post.media
      ? await Promise.all(
          post.media.map(async (item) => {
            if ((item.mime ?? "").toLowerCase().startsWith("video/")) return item;
            if (!item.bytes && item.storageKey) {
              const bytes = await store.get(item.storageKey);
              if (bytes) return { ...item, bytes };
            }
            return item;
          }),
        )
      : undefined;
    const thread = post.thread ? await Promise.all(post.thread.map(fill)) : undefined;
    return { ...post, media, thread };
  };
  return fill(content);
}

function validPending(value: unknown): PublishPending | null {
  if (!value || typeof value !== "object") return null;
  const p = value as Partial<PublishPending>;
  if (
    typeof p.segment !== "number" ||
    typeof p.storageKey !== "string" ||
    typeof p.startedAt !== "number" ||
    !p.state ||
    typeof p.state !== "object"
  ) {
    return null;
  }
  return { segment: p.segment, storageKey: p.storageKey, startedAt: p.startedAt, state: p.state };
}

function resumeFromCheckpoint(checkpoint: PublishTargetCheckpoint | null | undefined): PublishResume | null {
  if (!checkpoint || typeof checkpoint !== "object") return null;
  const pending = validPending(checkpoint.pending);
  if (pending) {
    return {
      segmentIds: Array.isArray(checkpoint.segmentIds) ? checkpoint.segmentIds : [],
      segmentCids: checkpoint.segmentCids,
      remoteUrl: checkpoint.remoteUrl ?? null,
      pending,
    };
  }
  if (Array.isArray(checkpoint.segmentIds)) {
    if (!checkpoint.segmentIds.length) return null;
    return {
      segmentIds: checkpoint.segmentIds,
      segmentCids: checkpoint.segmentCids,
      remoteUrl: checkpoint.remoteUrl ?? null,
    };
  }
  return null;
}

function parkedVideo(
  err: unknown,
  prior: PublishPending | null,
  nowMs: number,
): { pending: PublishPending; retryAt: Date; expired: boolean } | null {
  const source =
    err instanceof ProviderError && err.code === "processing"
      ? err
      : err instanceof PublishPartialError && err.pending
        ? err
        : null;
  if (!source?.pending) return null;
  const same =
    prior &&
    prior.segment === source.pending.segment &&
    prior.storageKey === source.pending.storageKey;
  const startedAt = same ? prior.startedAt : nowMs;
  const wait = Math.min(Math.max(source.retryAfterMs ?? 30_000, 15_000), 10 * 60_000);
  return {
    pending: { ...source.pending, startedAt },
    retryAt: new Date(nowMs + wait),
    expired: nowMs - startedAt > VIDEO_PROCESSING_DEADLINE_MS,
  };
}

function isUnconfirmedError(err: unknown, message: string): boolean {
  if (classifyProviderError(err).code === "unconfirmed") return true;
  return message.toLowerCase().includes(UNCONFIRMED_POST_MARK);
}

export interface DeliveryEnvConfig {
  mediaSigningSecret: string;
  publicBaseUrl: string;
  mediaPublicBaseUrl?: string;
  workerId?: string;
}

export interface DeliveryDeps {
  bridge: SupabaseBridge;
  store: MediaStore;
  env: DeliveryEnvConfig;
  fetchImpl?: FetchLike;
}

export interface TargetDeliveryOutcome {
  targetId: string;
  workspaceId: string;
  status: string;
  remotePostId?: string;
  error?: string;
  skipped?: boolean;
}

const RF05_PUBLISHABLE_STATUSES = new Set(["approved", "scheduled", "published"]);

export async function executeClaimedTarget(
  deps: DeliveryDeps,
  claimed: PublishTargetRow,
  opts: {
    now?: Date;
    budget?: SubrequestBudget | null;
    deadline?: number;
  } = {},
): Promise<TargetDeliveryOutcome> {
  const now = opts.now ?? new Date();
  const workspaceId = claimed.workspace_id;
  const claimId = claimed.claim_id ?? "";
  if (!claimId) {
    return {
      targetId: claimed.id,
      workspaceId,
      status: claimed.status,
      skipped: true,
    };
  }

  const context = await deps.bridge.getTargetContext(workspaceId, claimed.id);
  if (!context) {
    await deps.bridge.markTargetFailed(workspaceId, claimed.id, claimId, {
      status: "failed",
      nextRetryAt: null,
      errorCode: "missing_context",
      errorMessage: "Target context not found for workspace",
      checkpointJson: claimed.checkpoint_json ?? {},
      now,
    });
    return {
      targetId: claimed.id,
      workspaceId,
      status: "failed",
      error: "Target context not found",
    };
  }

  if (context.target.status === "published" || context.target.remote_post_id) {
    return {
      targetId: claimed.id,
      workspaceId,
      status: "published",
      remotePostId: context.target.remote_post_id ?? undefined,
      skipped: true,
    };
  }

  if (
    context.contentItem.workspace_id !== workspaceId ||
    !RF05_PUBLISHABLE_STATUSES.has(context.contentItem.status)
  ) {
    const msg = `RF-05 blocked publish: content item status '${context.contentItem.status}' is not approved`;
    await deps.bridge.markTargetFailed(workspaceId, claimed.id, claimId, {
      status: "failed",
      nextRetryAt: null,
      errorCode: "rf05_blocked",
      errorMessage: msg,
      checkpointJson: claimed.checkpoint_json ?? {},
      now,
    });
    return { targetId: claimed.id, workspaceId, status: "failed", error: msg };
  }

  const metaJsonStr = JSON.stringify({
    ...(context.connection.meta_json ?? {}),
    ...(context.connection.transport === "zernio" ? { provider: "zernio" } : {}),
  });
  const provider = providerFor({
    platform: context.connection.provider,
    metaJson: metaJsonStr,
  });

  const impossibleReason = provider.refreshImpossibleReason?.(context.credentials);
  if (impossibleReason) {
    await deps.bridge.updateConnectionStatus(workspaceId, context.connection.id, "expired");
    await deps.bridge.markTargetFailed(workspaceId, claimed.id, claimId, {
      status: "failed",
      nextRetryAt: null,
      errorCode: "auth",
      errorMessage: impossibleReason,
      checkpointJson: claimed.checkpoint_json ?? {},
      now,
    });
    return { targetId: claimed.id, workspaceId, status: "failed", error: impossibleReason };
  }

  const resume = resumeFromCheckpoint(context.target.checkpoint_json);
  const resumeHolder: { last: PublishCheckpoint | null } = { last: null };

  let leaseAt = Date.now();
  const renewLease = async () => {
    if (Date.now() - leaseAt < LEASE_REFRESH_MS) return;
    try {
      await deps.bridge.renewClaimLease(workspaceId, claimed.id, claimId, new Date());
      leaseAt = Date.now();
    } catch {
      /* best effort; fenced by claim_id */
    }
  };

  const checkpoint = async (state: PublishCheckpoint) => {
    resumeHolder.last = state;
    await renewLease();
    try {
      await deps.bridge.updateCheckpoint(workspaceId, claimed.id, claimId, {
        segmentIds: state.segmentIds,
        segmentCids: state.segmentCids,
        remoteUrl: state.remoteUrl ?? null,
        checkpoint: true,
      });
    } catch {
      /* best effort */
    }
  };

  const baseFetch = deps.fetchImpl ?? providerFetch;
  const fetchImpl = opts.budget ? countingFetch(baseFetch, opts.budget) : baseFetch;
  const store = opts.budget ? countingMediaStore(deps.store, opts.budget) : deps.store;

  try {
    const built = buildNormalizedPostFromContext(context);
    if (deps.bridge.listRedactionRules) {
      const rules = await deps.bridge.listRedactionRules(workspaceId).catch(() => []);
      const activeTerms = rules
        .filter((r) => r.is_active && typeof r.forbidden_term === "string" && r.forbidden_term.trim())
        .map((r) => r.forbidden_term.trim());
      if (activeTerms.length > 0) {
        const textsToCheck = [
          built.text,
          ...(built.thread?.map((seg) => seg.text) ?? []),
          ...(built.media?.map((m) => m.alt ?? "") ?? []),
        ].join("\n");
        const lowerText = textsToCheck.toLowerCase();
        const matched = activeTerms.find((term) => lowerText.includes(term.toLowerCase()));
        if (matched) {
          const msg =
            "Publicação bloqueada pelas regras NDA do workspace (termo confidencial detetado).";
          await deps.bridge.markTargetFailed(workspaceId, claimed.id, claimId, {
            status: "failed",
            nextRetryAt: null,
            errorCode: "nda_redaction_blocked",
            errorMessage: msg,
            checkpointJson: context.target.checkpoint_json ?? {},
            now,
          });
          return { targetId: claimed.id, workspaceId, status: "failed", error: msg };
        }
      }
    }
    const content = provider.mediaByUrl ? built : await hydrateMedia(built, store);
    const connMeta: ConnectionMeta = {
      ...(context.connection.meta_json as ConnectionMeta),
      handle: context.connection.handle ?? undefined,
    };

    const issues = provider.validate(content, connMeta);
    if (issues.length) {
      const validationMsg = issues.map((i) => i.message).join("; ");
      await deps.bridge.markTargetFailed(workspaceId, claimed.id, claimId, {
        status: "failed",
        nextRetryAt: null,
        errorCode: "validation",
        errorMessage: validationMsg,
        checkpointJson: context.target.checkpoint_json ?? {},
        now,
      });
      return { targetId: claimed.id, workspaceId, status: "failed", error: validationMsg };
    }

    let workingCreds = context.credentials;
    if (provider.refreshIfNeeded) {
      workingCreds = await deps.bridge.coordinateOAuthRefresh({
        workspaceId,
        connection: context.connection,
        currentCreds: workingCreds,
        refresh: (c) => provider.refreshIfNeeded!(c, fetchImpl),
        isAuthError: (err) => classifyProviderError(err).code === "auth",
      });
    }

    if (provider.alignCredentials) {
      const aligned = await provider.alignCredentials(workingCreds, connMeta, fetchImpl);
      if (aligned) {
        workingCreds = aligned;
      }
    }

    const mediaUrlFor = (storageKey: string) => {
      const cdn = deps.env.mediaPublicBaseUrl?.trim().replace(/\/+$/, "");
      if (cdn) return `${cdn}/${encodeURIComponent(storageKey)}`;
      return signPublicMediaUrl(
        deps.env.mediaSigningSecret,
        deps.env.publicBaseUrl,
        storageKey,
      );
    };

    const heartbeat = setInterval(
      () => {
        void renewLease();
      },
      Math.max(30_000, Math.floor(LEASE_REFRESH_MS / 2)),
    );

    let result: PublishResult;
    try {
      const createdAtMs = Date.parse(context.target.created_at) || now.getTime();
      result = await provider.publish(
        content,
        workingCreds,
        { maxCharacters: connMeta.maxCharacters, handle: context.connection.handle ?? undefined },
        fetchImpl,
        {
          resume: resume ?? undefined,
          mediaUrlFor,
          mediaReader: mediaReaderFor(store),
          callsLeft: () => opts.budget?.remaining ?? Infinity,
          timeLeft: () =>
            opts.deadline === undefined ? Infinity : opts.deadline - Date.now(),
          checkpoint,
          idempotencyKey: (segmentIndex: number) => `${claimed.id}:${segmentIndex}`,
          recordKey: (segmentIndex: number) =>
            targetRecordKey(claimed.id, createdAtMs, segmentIndex),
        },
      );
    } finally {
      clearInterval(heartbeat);
    }

    const remoteUrl = safeHttpUrl(result.remoteUrl);
    const persisted = await deps.bridge.markTargetPublished(workspaceId, claimed.id, claimId, {
      remotePostId: result.remotePostId ?? null,
      remoteUrl,
      checkpointJson: {
        segmentIds: result.segmentIds ?? (result.remotePostId ? [result.remotePostId] : []),
        segmentCids: result.segmentCids,
        remoteUrl,
      },
      now,
    });

    if (context.connection.status !== "connected") {
      await deps.bridge.updateConnectionStatus(workspaceId, context.connection.id, "connected");
    }

    return {
      targetId: claimed.id,
      workspaceId,
      status: persisted ? "published" : "preempted",
      remotePostId: result.remotePostId,
      skipped: !persisted,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const classified = classifyProviderError(err);

    if (isAuthFailure(err, message)) {
      await deps.bridge.updateConnectionStatus(workspaceId, context.connection.id, "expired");
    }

    const metaPatch =
      err instanceof ProviderError || err instanceof PublishPartialError
        ? err.metaPatch
        : undefined;
    if (metaPatch) {
      await deps.bridge.updateConnectionStatus(
        workspaceId,
        context.connection.id,
        context.connection.status,
        metaPatch,
      );
    }

    const partial = err instanceof PublishPartialError ? err : null;
    const errorDetail = err instanceof ProviderError ? (err.detail ?? null) : null;
    const carried = partial ?? resumeHolder.last ?? null;

    if (isUnconfirmedError(err, message)) {
      const checkpointJson: PublishTargetCheckpoint = {
        ...(carried
          ? {
              segmentIds: carried.segmentIds,
              segmentCids: carried.segmentCids,
              remoteUrl: carried.remoteUrl ?? null,
            }
          : {}),
        ...(errorDetail ? { errorDetail } : {}),
      };
      await deps.bridge.markTargetFailed(workspaceId, claimed.id, claimId, {
        status: "ambiguous",
        nextRetryAt: null,
        errorCode: "unconfirmed",
        errorMessage: message,
        checkpointJson,
        now,
      });
      return { targetId: claimed.id, workspaceId, status: "ambiguous", error: message };
    }

    const parked = parkedVideo(err, resume?.pending ?? null, now.getTime());
    if (parked && !parked.expired) {
      const checkpointJson: PublishTargetCheckpoint = {
        segmentIds: carried?.segmentIds ?? resume?.segmentIds ?? [],
        segmentCids: carried?.segmentCids ?? resume?.segmentCids,
        remoteUrl: carried?.remoteUrl ?? resume?.remoteUrl ?? null,
        pending: parked.pending,
        ...(errorDetail ? { errorDetail } : {}),
      };
      await deps.bridge.markTargetFailed(workspaceId, claimed.id, claimId, {
        status: "processing_media",
        nextRetryAt: parked.retryAt.toISOString(),
        errorCode: "processing",
        errorMessage: message,
        checkpointJson,
        attemptCount: Math.max(0, claimed.attempt_count - 1),
        now,
      });
      return {
        targetId: claimed.id,
        workspaceId,
        status: "processing_media",
        error: message,
      };
    }

    const finalMessage = parked?.expired
      ? `${message.split(` ${PROCESSING_MARK}`)[0]} took too long to process the video — Retry starts it again`
      : message;

    const retryable = parked?.expired ? false : isFailureRetryable(err, message);
    const attemptsExhausted = claimed.attempt_count >= MAX_PUBLISH_ATTEMPTS;
    const nextStatus = attemptsExhausted
      ? "failed"
      : statusAfterFailedPublish({
          retryable,
          scheduledFor: context.target.scheduled_for,
          now,
        });

    const nextRetryAt =
      nextStatus === "scheduled"
        ? new Date(now.getTime() + retryDelayMs(claimed.attempt_count)).toISOString()
        : null;

    const checkpointCarry = carried ?? (resume?.pending ? resume : null);
    const checkpointJson: PublishTargetCheckpoint = {
      ...(checkpointCarry
        ? {
            segmentIds: checkpointCarry.segmentIds,
            segmentCids: checkpointCarry.segmentCids,
            remoteUrl: checkpointCarry.remoteUrl ?? null,
          }
        : {}),
      ...(nextStatus === "scheduled" &&
      resume?.pending &&
      resume.pending.segment >= (checkpointCarry?.segmentIds?.length ?? 0)
        ? { pending: resume.pending }
        : {}),
      ...(errorDetail ? { errorDetail } : {}),
    };

    await deps.bridge.markTargetFailed(workspaceId, claimed.id, claimId, {
      status: nextStatus,
      nextRetryAt,
      errorCode: parked?.expired ? "processing_timeout" : (classified.code ?? "publish_error"),
      errorMessage: finalMessage,
      checkpointJson,
      now,
    });

    return {
      targetId: claimed.id,
      workspaceId,
      status: nextStatus,
      error: finalMessage,
    };
  }
}

export interface QueueProducerLike {
  send(body: { targetId: string; workspaceId: string }): Promise<unknown>;
}

export interface TickResult {
  claimed: number;
  processed: number;
  queued: number;
  deferred: number;
  results: TargetDeliveryOutcome[];
}

export async function runDeliveryTick(
  deps: DeliveryDeps,
  opts: {
    now?: Date;
    limit?: number;
    budget?: SubrequestBudget | null;
    queue?: QueueProducerLike | null;
  } = {},
): Promise<TickResult> {
  const now = opts.now ?? new Date();
  const limit = opts.limit ?? TICK_BATCH_LIMIT;
  const due = await deps.bridge.claimDueTargets({
    now,
    limit,
    staleClaimMs: STALE_CLAIM_MS,
  });

  const results: TargetDeliveryOutcome[] = [];
  let queued = 0;
  let deferred = 0;

  for (let i = 0; i < due.length; i++) {
    const row = due[i]!;
    if (opts.queue) {
      await opts.queue.send({ targetId: row.id, workspaceId: row.workspace_id });
      queued += 1;
      results.push({ targetId: row.id, workspaceId: row.workspace_id, status: "queued" });
      continue;
    }
    if (opts.budget && i > 0 && opts.budget.remaining < PUBLISH_RESERVE_CALLS + 4) {
      await deps.bridge.markTargetFailed(row.workspace_id, row.id, row.claim_id ?? "", {
        status: "scheduled",
        nextRetryAt: now.toISOString(),
        errorCode: "deferred_budget",
        errorMessage: "Deferred to next tick due to subrequest budget",
        checkpointJson: row.checkpoint_json ?? {},
        attemptCount: Math.max(0, row.attempt_count - 1),
        now,
      });
      deferred += 1;
      results.push({
        targetId: row.id,
        workspaceId: row.workspace_id,
        status: "deferred",
        skipped: true,
      });
      continue;
    }
    const outcome = await executeClaimedTarget(deps, row, {
      now,
      budget: opts.budget,
      deadline: now.getTime() + INLINE_PUBLISH_MS,
    });
    results.push(outcome);
  }

  await deps.bridge.writeHeartbeat({
    workerId: deps.env.workerId ?? "cloudflare-delivery-worker",
    now,
    overdueCount: deferred,
    stuckCount: 0,
  });

  return {
    claimed: due.length,
    processed: results.length - queued - deferred,
    queued,
    deferred,
    results,
  };
}

export async function consumePublishTargetById(
  deps: DeliveryDeps,
  targetId: string,
  opts: { now?: Date; budget?: SubrequestBudget | null } = {},
): Promise<TargetDeliveryOutcome> {
  const now = opts.now ?? new Date();
  const claimed = await deps.bridge.claimTargetById({
    targetId,
    now,
    staleClaimMs: STALE_CLAIM_MS,
  });
  if (!claimed) {
    return { targetId, workspaceId: "", status: "skipped", skipped: true };
  }
  return executeClaimedTarget(deps, claimed, {
    now,
    budget: opts.budget,
    deadline: now.getTime() + INLINE_PUBLISH_MS,
  });
}

export function estimatePostSummaryLength(text: string): number {
  return countGraphemes(text);
}

export function estimateConnectionKey(platform: string, metaJson?: string | null): string {
  return estimateKeyFor({ platform, metaJson });
}
