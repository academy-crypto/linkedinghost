/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it } from "vitest";
import {
  classifyProviderError,
  humanizeError,
  isAuthFailure,
  isFailureRetryable,
  isFreshPublishing,
  isRetryableError,
  LEASE_REFRESH_MS,
  MAX_PUBLISH_ATTEMPTS,
  PROCESSING_MARK,
  ProviderError,
  providerErrorForStatus,
  retryDelayMs,
  selectDueScheduledTargets,
  STALE_CLAIM_MS,
  statusAfterFailedPublish,
  VIDEO_PROCESSING_DEADLINE_MS,
} from "../src/index.ts";

describe("retry & backoff constants and helpers", () => {
  it("computes exponential backoff capped at 30 minutes", () => {
    expect(MAX_PUBLISH_ATTEMPTS).toBe(5);
    expect(VIDEO_PROCESSING_DEADLINE_MS).toBe(45 * 60_000);
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(2)).toBe(120_000);
    expect(retryDelayMs(3)).toBe(240_000);
    expect(retryDelayMs(4)).toBe(480_000);
    expect(retryDelayMs(10)).toBe(30 * 60_000);
  });

  it("maps retryable vs terminal failures to target status", () => {
    expect(statusAfterFailedPublish({ retryable: true, scheduledFor: null })).toBe("scheduled");
    expect(statusAfterFailedPublish({ retryable: false, scheduledFor: null })).toBe("failed");
    expect(statusAfterFailedPublish({ retryable: false })).toBe("failed");
  });
});

describe("isAuthFailure & isFailureRetryable", () => {
  it("expires on 401/auth but never on 403/forbidden", () => {
    expect(isAuthFailure(new Error("401 Unauthorized"), "401 Unauthorized")).toBe(true);
    const legacy403 = Object.assign(new Error("X post failed (403): policy"), { status: 403 });
    expect(isAuthFailure(legacy403, legacy403.message)).toBe(false);
    expect(isAuthFailure(new ProviderError("no token", { code: "auth" }), "no token")).toBe(true);
  });

  it("gates Threads auth and retryability on meta markers", () => {
    const boilerplate =
      "Threads container failed (400): Unsupported post request. Object with ID '1' does not exist, cannot be loaded due to missing permissions";
    expect(isAuthFailure(new Error(`${boilerplate} [meta 100.33]`), `${boilerplate} [meta 100.33]`)).toBe(
      false,
    );
    expect(isAuthFailure(new Error(boilerplate), boilerplate)).toBe(true);
    expect(
      isAuthFailure(
        new Error("Threads publish failed (400): x [meta 200]"),
        "Threads publish failed (400): x [meta 200]",
      ),
    ).toBe(true);

    const mediaFetch =
      'Threads container failed (400): {"error":{"code":1,"error_subcode":2207052}} [meta 1.2207052]';
    expect(isFailureRetryable(new Error(mediaFetch), mediaFetch)).toBe(true);
    expect(isAuthFailure(new Error(mediaFetch), mediaFetch)).toBe(false);

    const carousel =
      'Threads container failed (400): {"error":{"code":100,"error_subcode":4279004,"error_user_msg":"expired"}} [meta 100.4279004]';
    expect(isAuthFailure(new Error(carousel), carousel)).toBe(false);
    expect(isFailureRetryable(new Error(carousel), carousel)).toBe(true);

    expect(isAuthFailure(new Error("Threads media container expired: EXPIRED"))).toBe(false);
  });

  it("classifies validation, SSRF, processing, and transient errors", () => {
    expect(isRetryableError("312 graphemes — over by 12")).toBe(false);
    expect(isRetryableError("PDS host not allowed")).toBe(false);
    expect(isRetryableError("Provider request timed out")).toBe(true);
    expect(isRetryableError(`Threads ${PROCESSING_MARK} — it publishes on its own`)).toBe(true);
    expect(isFailureRetryable(new Error("429 slow"), "429 slow")).toBe(true);
    expect(isFailureRetryable(new Error("401 Unauthorized"), "401 Unauthorized")).toBe(false);

    expect(providerErrorForStatus("p", 401, "x").code).toBe("auth");
    expect(classifyProviderError(Object.assign(new Error("x"), { status: 429 }))).toEqual({
      status: 429,
      code: "rate_limited",
      retryable: true,
    });
  });
});

describe("due-jobs & humanizeError", () => {
  it("selects due scheduled, pending-now, and stale publishing targets", () => {
    const now = new Date("2026-08-17T12:00:00Z");
    const due = selectDueScheduledTargets(
      [
        { id: "a", status: "scheduled", scheduledFor: new Date("2026-08-17T11:00:00Z") },
        { id: "b", status: "scheduled", scheduledFor: new Date("2026-08-17T18:00:00Z") },
        { id: "c", status: "published", scheduledFor: new Date("2026-08-17T11:00:00Z") },
        { id: "d", status: "pending", scheduledFor: null },
        {
          id: "stale",
          status: "publishing",
          scheduledFor: null,
          updatedAt: new Date("2026-08-17T11:40:00Z"),
        },
        {
          id: "fresh",
          status: "publishing",
          scheduledFor: null,
          updatedAt: new Date("2026-08-17T11:57:00Z"),
        },
      ],
      now,
    );
    expect(due.map((t) => t.id)).toEqual(["a", "d", "stale"]);
    expect(isFreshPublishing({ status: "publishing", updatedAt: new Date("2026-08-17T11:57:00Z") }, now)).toBe(
      true,
    );
    expect(LEASE_REFRESH_MS * 2).toBeLessThanOrEqual(STALE_CLAIM_MS);
  });

  it("maps raw causes to user-facing copy", () => {
    expect(humanizeError("401 Unauthorized")).toMatch(/reconnect/i);
    expect(humanizeError("429 rate limit exceeded")).toMatch(/rate limited/i);
    expect(humanizeError("oauth_expired")).toMatch(/30 minutes/);
    expect(humanizeError(null)).toBe("Something went wrong");
  });
});
