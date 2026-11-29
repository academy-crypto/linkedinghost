/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

/**
 * How long a connect attempt stays valid: from the moment someone presses
 * Connect, which writes the pending row, until the provider redirects back.
 */
export const OAUTH_PENDING_TTL_MS = 30 * 60 * 1000;

/** The same window in minutes, for the copy someone reads after it lapsed. */
export const OAUTH_PENDING_TTL_MINUTES = OAUTH_PENDING_TTL_MS / 60_000;
