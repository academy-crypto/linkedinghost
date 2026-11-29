/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { X_MAX_CHARS } from "./validation/text.ts";

/** What a paid X plan (Basic, Premium or Premium+) can post in one go. */
export const X_LONG_POST_MAX = 25_000;

/** Roughly where X's timeline folds a long post behind "Show more". */
export const X_FOLD = X_MAX_CHARS;

export interface XLimitMeta {
  /** The last `subscription_type` X reported for the account itself. */
  xSubscription?: string | null;
  /** The operator's own answer, which wins over what X reported. */
  longPosts?: boolean | null;
}

export function isPaidXSubscription(type: string | null | undefined): boolean {
  const value = (type ?? "").trim();
  return value !== "" && value.toLowerCase() !== "none";
}

export function xLimitFor(meta: XLimitMeta | null | undefined): number {
  const long =
    typeof meta?.longPosts === "boolean"
      ? meta.longPosts
      : isPaidXSubscription(meta?.xSubscription);
  return long ? X_LONG_POST_MAX : X_MAX_CHARS;
}

export function storedXLimit(value: unknown): number {
  return typeof value === "number" && value >= X_MAX_CHARS && value <= X_LONG_POST_MAX
    ? Math.floor(value)
    : X_MAX_CHARS;
}
