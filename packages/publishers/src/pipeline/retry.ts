/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import {
  isThreadsAuthFailure,
  isThreadsMediaFetchFailure,
  parseThreadsMetaMarker,
} from "../domain/threads-error.ts";
import { PROCESSING_MARK } from "../domain/video-rules.ts";
import { classifyProviderError, UNCONFIRMED_POST_MARK } from "../providers/types.ts";

/** Scheduler stops auto-retrying a target after this many claims; manual retry stays available. */
export const MAX_PUBLISH_ATTEMPTS = 5;

/**
 * A video still processing after this long is given up on, so a platform
 * that never finishes cannot keep a target parked for ever.
 */
export const VIDEO_PROCESSING_DEADLINE_MS = 45 * 60_000;

/**
 * Exponential backoff for retryable failures: 1m, 2m, 4m, 8m … capped at 30m.
 */
export function retryDelayMs(attempt: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, attempt - 1), 30 * 60_000);
}

/**
 * Meta permission failures arrive as HTTP 400, so status-based matching never
 * sees them — this covers that Threads-scoped shape.
 */
export function isThreadsPermissionFailure(message: string): boolean {
  return isThreadsAuthFailure(message);
}

/**
 * Should this failure expire the connection? Typed 403 (forbidden) must NOT.
 */
export function isAuthFailure(err: unknown, message?: string): boolean {
  const msg = message ?? (err instanceof Error ? err.message : String(err ?? ""));
  const classified = classifyProviderError(err);
  if (classified.code === "auth") return true;
  if (classified.code !== undefined) return false;
  // Container processing failures are content/transient errors, never credential ones.
  if (/^Threads media container /i.test(msg)) return false;
  if (parseThreadsMetaMarker(msg)) return isThreadsAuthFailure(msg);
  return (
    /401|unauthorized|invalid credentials|expired/i.test(msg) ||
    isThreadsPermissionFailure(msg)
  );
}

/**
 * Should this failure auto-retry with backoff? Structured codes decide when
 * present; otherwise legacy message matching applies unchanged.
 */
export function isFailureRetryable(err: unknown, message?: string): boolean {
  const msg = message ?? (err instanceof Error ? err.message : String(err ?? ""));
  const classified = classifyProviderError(err);
  if (classified.code) return classified.retryable === true;
  return isRetryableError(msg);
}

/**
 * Retryable failures stay claimable (`scheduled` with backoff). Non-retryable
 * failures park as `failed`.
 */
export function statusAfterFailedPublish(opts: {
  retryable: boolean;
  scheduledFor?: Date | string | null;
  now?: Date;
}): "scheduled" | "failed" {
  return opts.retryable ? "scheduled" : "failed";
}

export function isRetryableError(message: string): boolean {
  const lower = message.toLowerCase();
  if (lower.includes(UNCONFIRMED_POST_MARK)) return false;
  if (lower.includes(PROCESSING_MARK)) return true;
  if (lower.includes("took too long to process the video")) return false;
  if (
    lower.includes("missing from storage") ||
    lower.includes("one video per post") ||
    lower.includes("cannot mix with images")
  )
    return false;
  if (
    /takes videos (up to|between)|needs a video of at least|frames a second|index at the start of the file|needs [a-z0-9. ]+ video — this one/.test(
      lower,
    )
  )
    return false;
  if (lower.includes("grapheme") || lower.includes("characters on this")) return false;
  if (lower.includes("segment needs") || lower.includes("empty")) return false;
  if (lower.includes("max 4 images") || lower.includes("max 4 photos")) return false;
  if (/max \d+mb/.test(lower)) return false;
  if (/x max \d+/.test(lower) || lower.includes("max 1 cashtag")) return false;
  if (lower.includes("x refused a post over 280")) return false;
  if (lower.includes("utf-8 bytes") || lower.includes("max 16mb")) return false;
  if (lower.includes("host not allowed")) return false;
  if (
    lower.includes("linkedin") &&
    (lower.includes("does not support threads") || lower.includes("single post"))
  )
    return false;
  if (lower.includes("threads") && lower.includes("text-only")) return false;
  if (isThreadsPermissionFailure(lower)) return false;
  if (isThreadsMediaFetchFailure(lower)) return true;
  if (/threads (container|publish) failed \(4(?!29)\d/.test(lower)) return false;
  if (lower.includes("linkedin") && (lower.includes("8mb") || lower.includes("webp"))) return false;
  if (lower.includes("max 5 links")) return false;
  if (lower.includes("credentials require")) return false;
  if (lower.includes("target not found") || lower.includes("target cancelled")) return false;
  if (lower.includes("already scheduled")) return false;
  if (/401|unauthorized|invalid credentials|forbidden|403/.test(lower)) return false;
  return true;
}
