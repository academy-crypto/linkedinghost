import type { PlatformId } from "@ghost/publishers";
import {
  BLUESKY_MAX_IMAGE_BYTES,
  LINKEDIN_MAX_CHARS,
  LINKEDIN_MAX_IMAGE_BYTES,
  LINKEDIN_MAX_IMAGES,
  MAX_IMAGES_PER_SEGMENT,
  MAX_IMAGE_BYTES,
  THREADS_MAX_CHARS,
  THREADS_MAX_IMAGE_BYTES,
  X_MAX_CHARS,
  X_MAX_IMAGE_BYTES,
  countGraphemes,
  flattenThreadBody,
  mastodonWeightedLength,
  splitThreadSegments,
  supportsThreads,
  xWeightedLength,
} from "@ghost/publishers";

export type ComposerTab = "base" | PlatformId;

export interface PlatformSpec {
  id: PlatformId;
  label: string;
  maxChars: number;
  supportsThreads: boolean;
  maxImages: number;
  maxImageBytes: number;
  defaultHandle: string;
}

export const COMPOSER_PLATFORMS: readonly PlatformId[] = [
  "linkedin",
  "x",
  "threads",
  "bluesky",
  "mastodon",
];

export const PLATFORM_SPECS: Record<PlatformId, PlatformSpec> = {
  linkedin: {
    id: "linkedin",
    label: "LinkedIn",
    maxChars: LINKEDIN_MAX_CHARS,
    supportsThreads: supportsThreads("linkedin"),
    maxImages: LINKEDIN_MAX_IMAGES,
    maxImageBytes: LINKEDIN_MAX_IMAGE_BYTES,
    defaultHandle: "linkedin.com/in/perfil",
  },
  x: {
    id: "x",
    label: "X",
    maxChars: X_MAX_CHARS,
    supportsThreads: supportsThreads("x"),
    maxImages: MAX_IMAGES_PER_SEGMENT,
    maxImageBytes: X_MAX_IMAGE_BYTES,
    defaultHandle: "@perfil",
  },
  threads: {
    id: "threads",
    label: "Threads",
    maxChars: THREADS_MAX_CHARS,
    supportsThreads: supportsThreads("threads"),
    maxImages: MAX_IMAGES_PER_SEGMENT,
    maxImageBytes: THREADS_MAX_IMAGE_BYTES,
    defaultHandle: "@perfil",
  },
  bluesky: {
    id: "bluesky",
    label: "Bluesky",
    maxChars: 300,
    supportsThreads: supportsThreads("bluesky"),
    maxImages: MAX_IMAGES_PER_SEGMENT,
    maxImageBytes: BLUESKY_MAX_IMAGE_BYTES,
    defaultHandle: "perfil.bsky.social",
  },
  mastodon: {
    id: "mastodon",
    label: "Mastodon",
    maxChars: 500,
    supportsThreads: supportsThreads("mastodon"),
    maxImages: MAX_IMAGES_PER_SEGMENT,
    maxImageBytes: MAX_IMAGE_BYTES,
    defaultHandle: "@perfil@mastodon.social",
  },
};

export type ComposerMediaUploadStatus =
  | "local"
  | "probing"
  | "uploading"
  | "paused"
  | "uploaded"
  | "error";

export interface ComposerMediaItem {
  id: string;
  name: string;
  mime: string;
  size: number;
  altText: string;
  kind: "image" | "video";
  segmentIndex?: number;
  storageProvider?: "r2" | "supabase" | "local";
  storageKey?: string;
  url?: string;
  coverStorageKey?: string | null;
  width?: number | null;
  height?: number | null;
  durationSeconds?: number | null;
  codec?: string | null;
  hasAudio?: boolean;
  fastStart?: boolean | null;
  uploadStatus?: ComposerMediaUploadStatus;
  uploadProgress?: number;
  uploadError?: string;
  hasPendingCheckpoint?: boolean;
}

export function countPlatformText(platform: PlatformId, text: string): number {
  if (platform === "x") return xWeightedLength(text);
  if (platform === "mastodon") return mastodonWeightedLength(text);
  return countGraphemes(text);
}

export function measurePlatformLength(platform: PlatformId, text: string): {
  current: number;
  max: number;
  segmentsCount: number;
  overLimit: boolean;
} {
  const spec = PLATFORM_SPECS[platform];
  if (!spec.supportsThreads) {
    const flattened = flattenThreadBody(text);
    const current = countPlatformText(platform, flattened);
    return {
      current,
      max: spec.maxChars,
      segmentsCount: 1,
      overLimit: current > spec.maxChars,
    };
  }
  const segments = splitThreadSegments(text);
  let maxSegLen = 0;
  for (const seg of segments) {
    const len = countPlatformText(platform, seg.trim());
    if (len > maxSegLen) maxSegLen = len;
  }
  return {
    current: maxSegLen,
    max: spec.maxChars,
    segmentsCount: segments.length,
    overLimit: maxSegLen > spec.maxChars,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
