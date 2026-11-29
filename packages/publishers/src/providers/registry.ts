/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { PLATFORM_IDS } from "../domain/platforms.ts";
import { isZernioConnection } from "../domain/zernio.ts";
import { blueskyProvider } from "./bluesky.ts";
import { linkedinProvider } from "./linkedin.ts";
import { mastodonProvider } from "./mastodon.ts";
import { threadsProvider } from "./threads.ts";
import type {
  ConnectionMeta,
  NormalizedPost,
  PlatformId,
  PlatformProvider,
  ValidationIssue,
} from "./types.ts";
import { xProvider } from "./x.ts";
import { zernioProviderFor } from "./zernio.ts";

const providers: Record<PlatformId, PlatformProvider> = {
  bluesky: blueskyProvider,
  mastodon: mastodonProvider,
  linkedin: linkedinProvider,
  threads: threadsProvider,
  x: xProvider,
};

export function getProvider(platform: PlatformId | string): PlatformProvider {
  const p = providers[platform as PlatformId];
  if (!p) throw new Error(`Unknown platform: ${platform}`);
  return p;
}

export type ConnectionLike = {
  platform: string;
  metaJson?: string | Record<string, unknown> | null;
};

/**
 * The provider a stored connection publishes through: the platform's own, or
 * Zernio when the row carries the marker.
 */
export function providerFor(conn: ConnectionLike): PlatformProvider {
  if (isZernioConnection(conn.metaJson)) return zernioProviderFor(conn.platform as PlatformId);
  return getProvider(conn.platform);
}

/** Key for publishCallEstimate: Zernio costs the same whatever the platform. */
export function estimateKeyFor(conn: ConnectionLike): string {
  return isZernioConnection(conn.metaJson) ? "zernio" : conn.platform;
}

export type PlatformValidationTarget =
  | PlatformId
  | {
      platform: PlatformId;
      meta?: ConnectionMeta;
      metaJson?: string | Record<string, unknown> | null;
    };

/**
 * Validate a single post (or per-platform variants) across a list of target
 * platforms using each platform's real provider rules.
 */
export function validateAcrossPlatforms(
  content: NormalizedPost | Partial<Record<PlatformId, NormalizedPost>>,
  targets: PlatformValidationTarget[] = PLATFORM_IDS,
): Partial<Record<PlatformId, ValidationIssue[]>> {
  const isSinglePost =
    typeof content === "object" &&
    content !== null &&
    "text" in content &&
    typeof (content as NormalizedPost).text === "string";

  const results: Partial<Record<PlatformId, ValidationIssue[]>> = {};
  for (const target of targets) {
    const platform = typeof target === "string" ? target : target.platform;
    const meta = typeof target === "string" ? undefined : target.meta;
    const metaJson = typeof target === "string" ? undefined : target.metaJson;
    const post = isSinglePost
      ? (content as NormalizedPost)
      : ((content as Partial<Record<PlatformId, NormalizedPost>>)[platform] ?? { text: "" });
    const provider = metaJson ? providerFor({ platform, metaJson }) : getProvider(platform);
    results[platform] = provider.validate(post, meta);
  }
  return results;
}
