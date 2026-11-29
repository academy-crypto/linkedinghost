/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import type { PlatformId } from "../domain/platforms.ts";
import { PROCESSING_MARK } from "../domain/video-rules.ts";

export type { PlatformId } from "../domain/platforms.ts";
export { PLATFORM_IDS, isPlatformId } from "../domain/platforms.ts";
export { PROCESSING_MARK };

export interface MediaAttachment {
  storageKey?: string;
  bytes?: Uint8Array;
  size?: number;
  mime: string;
  alt?: string;
  width?: number;
  height?: number;
  /** What the server read from a video when it was stored. */
  video?: {
    durationMs?: number | null;
    videoCodec?: string | null;
    audioCodec?: string | null;
    fps?: number | null;
    faststart?: boolean | null;
  } | null;
  /** The chosen cover of a video, a JPEG in the media store. */
  coverKey?: string;
}

export function mediaByteLength(media: MediaAttachment): number {
  if (typeof media.size === "number" && media.size >= 0) return media.size;
  if (media.bytes) return media.bytes.length;
  return 0;
}

export interface NormalizedPost {
  text: string;
  media?: MediaAttachment[];
  thread?: NormalizedPost[];
  options?: {
    visibility?: "public" | "unlisted" | "private" | "direct";
    spoilerText?: string;
    langs?: string[];
    poll?: {
      options: string[];
      expiresIn: number;
      multiple?: boolean;
      hideTotals?: boolean;
    };
  };
}

export interface ValidationIssue {
  field?: string;
  message: string;
  code?: string;
}

export interface PublishResult {
  remotePostId?: string;
  remoteUrl?: string;
  segmentIds?: string[];
  segmentCids?: string[];
}

export interface ConnectionCredentials {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenType?: string;
  scopes?: string[];
  clientId?: string;
  clientSecret?: string;
  instanceUrl?: string;
  handle?: string;
  appPassword?: string;
  accessJwt?: string;
  refreshJwt?: string;
  did?: string;
  pdsHost?: string;
  /** LinkedIn OpenID sub; author is urn:li:person:{sub} */
  personUrn?: string;
  openIdSub?: string;
  threadsUserId?: string;
  threadsUsername?: string;
  xUserId?: string;
  xUsername?: string;
  zernioApiKey?: string;
  zernioAccountId?: string;
}

export interface ConnectionMeta {
  maxCharacters?: number;
  handle?: string;
  displayName?: string;
  avatarUrl?: string;
  did?: string;
  pdsHost?: string;
  personUrn?: string;
  threadsUserId?: string;
  xUserId?: string;
  xSubscription?: string;
  longPosts?: boolean;
  provider?: "zernio";
  videoSizeLimit?: number;
  videoMatrixLimit?: number;
  videoFrameRateLimit?: number;
  zernioAccountId?: string;
  zernioProfileId?: string;
}

export type FetchLike = typeof fetch;

export interface PublishPending {
  segment: number;
  storageKey: string;
  state: Record<string, unknown>;
  startedAt: number;
}

export interface PublishResume {
  segmentIds: string[];
  segmentCids?: string[];
  remoteUrl?: string | null;
  pending?: PublishPending | null;
}

export interface PublishCheckpoint {
  segmentIds: string[];
  segmentCids?: string[];
  remoteUrl?: string | null;
}

/** Reads a stored video in slices or as a stream; a video never fits in memory whole. */
export type MediaReader = Required<Pick<MediaStore, "getRange" | "size" | "open">>;

export type ProviderErrorCode =
  | "auth"
  | "forbidden"
  | "rate_limited"
  | "network"
  | "upstream"
  | "unconfirmed"
  | "processing";

export type ParkedVideo = Pick<PublishPending, "segment" | "storageKey" | "state">;

export class ProviderError extends Error {
  readonly status?: number;
  readonly code?: ProviderErrorCode;
  readonly retryable: boolean;
  readonly detail?: string;
  readonly metaPatch?: Record<string, unknown>;
  readonly pending?: ParkedVideo;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    opts: {
      status?: number;
      code?: ProviderErrorCode;
      detail?: string;
      metaPatch?: Record<string, unknown>;
      pending?: ParkedVideo;
      retryAfterMs?: number;
    } = {},
  ) {
    super(message);
    this.name = "ProviderError";
    this.status = opts.status;
    this.code = opts.code;
    this.detail = opts.detail;
    this.metaPatch = opts.metaPatch;
    this.pending = opts.pending;
    this.retryAfterMs = opts.retryAfterMs;
    this.retryable =
      opts.code === "rate_limited" ||
      opts.code === "network" ||
      opts.code === "upstream" ||
      opts.code === "processing";
  }
}

export function processingError(
  platformLabel: string,
  pending: ParkedVideo,
  retryAfterMs = 30_000,
): ProviderError {
  return new ProviderError(
    `${platformLabel} ${PROCESSING_MARK} — it publishes on its own in a minute or two`,
    { code: "processing", pending, retryAfterMs },
  );
}

export function resumedVideoState(
  resume: PublishResume | undefined,
  segment: number,
  storageKey: string | undefined,
): Record<string, unknown> | null {
  const pending = resume?.pending;
  if (!pending || pending.segment !== segment || pending.storageKey !== storageKey) return null;
  return pending.state;
}

export const UNCONFIRMED_POST_MARK = "may have been published";

export function unconfirmedPostError(platformLabel: string, cause: unknown): ProviderError {
  return new ProviderError(
    `${platformLabel} did not confirm the post in time, so it ${UNCONFIRMED_POST_MARK}. Check ${platformLabel} before you retry.`,
    { code: "unconfirmed", detail: cause instanceof Error ? cause.message : String(cause) },
  );
}

export function providerErrorForStatus(
  prefix: string,
  status: number,
  body: string,
): ProviderError {
  const message = `${prefix} failed (${status}): ${body.slice(0, 300)}`;
  if (status === 401) return new ProviderError(message, { status, code: "auth" });
  if (status === 403) return new ProviderError(message, { status, code: "forbidden" });
  if (status === 429) return new ProviderError(message, { status, code: "rate_limited" });
  return new ProviderError(message, { status });
}

export function classifyProviderError(err: unknown): {
  status?: number;
  code?: ProviderErrorCode;
  retryable?: boolean;
} {
  if (err instanceof ProviderError) {
    return { status: err.status, code: err.code, retryable: err.retryable };
  }
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? (err as { status?: unknown }).status
      : undefined;
  if (typeof status !== "number") return {};
  if (status === 401) return { status, code: "auth", retryable: false };
  if (status === 403) return { status, code: "forbidden", retryable: false };
  if (status === 429) return { status, code: "rate_limited", retryable: true };
  return { status };
}

export class PublishPartialError extends Error {
  readonly segmentIds: string[];
  readonly segmentCids?: string[];
  readonly remoteUrl?: string | null;
  readonly metaPatch?: Record<string, unknown>;
  readonly pending?: ParkedVideo;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    opts: {
      segmentIds: string[];
      segmentCids?: string[];
      remoteUrl?: string | null;
      metaPatch?: Record<string, unknown>;
      cause?: unknown;
    },
  ) {
    super(message);
    this.name = "PublishPartialError";
    this.segmentIds = opts.segmentIds;
    this.segmentCids = opts.segmentCids;
    this.metaPatch = opts.metaPatch;
    this.remoteUrl = opts.remoteUrl;
    if (opts.cause instanceof ProviderError && opts.cause.code === "processing") {
      this.pending = opts.cause.pending;
      this.retryAfterMs = opts.cause.retryAfterMs;
    }
  }
}

export interface PlatformProvider {
  id: PlatformId;
  mediaByUrl?: boolean;
  capabilities: {
    maxImages: number;
    maxImageBytes: number;
    supportsCW: boolean;
    supportsVisibility: boolean;
    supportsThreads: boolean;
  };
  validate(content: NormalizedPost, meta?: ConnectionMeta): ValidationIssue[];
  publish(
    content: NormalizedPost,
    creds: ConnectionCredentials,
    meta?: ConnectionMeta,
    fetchImpl?: FetchLike,
    opts?: {
      resume?: PublishResume;
      allowLocalHosts?: boolean;
      mediaUrlFor?: (storageKey: string) => Promise<string> | string;
      checkpoint?: (state: PublishCheckpoint) => Promise<void> | void;
      mediaReader?: MediaReader;
      callsLeft?: () => number;
      timeLeft?: () => number;
      idempotencyKey?: (segmentIndex: number) => string;
      recordKey?: (segmentIndex: number) => string;
    },
  ): Promise<PublishResult>;
  alignCredentials?(
    creds: ConnectionCredentials,
    meta: ConnectionMeta | undefined,
    fetchImpl: FetchLike,
  ): Promise<ConnectionCredentials | null>;
  refreshIfNeeded?(
    creds: ConnectionCredentials,
    fetchImpl?: FetchLike,
  ): Promise<ConnectionCredentials>;
  refreshImpossibleReason?(creds: ConnectionCredentials): string | null;
}

export interface MediaStore {
  get(storageKey: string): Promise<Uint8Array | null>;
  getRange?(storageKey: string, start: number, end: number): Promise<Uint8Array | null>;
  size?(storageKey: string): Promise<number | null>;
  put(storageKey: string, bytes: Uint8Array, mime: string): Promise<void>;
  delete(storageKey: string): Promise<void>;
  open?(
    storageKey: string,
    range?: { start: number; end: number },
  ): Promise<{ body: ReadableStream; size: number } | null>;
  multipart?: {
    create(storageKey: string, mime: string): Promise<string>;
    uploadPart(
      storageKey: string,
      uploadId: string,
      partNumber: number,
      body: ReadableStream | Uint8Array,
    ): Promise<{ partNumber: number; etag: string }>;
    complete(
      storageKey: string,
      uploadId: string,
      parts: { partNumber: number; etag: string }[],
    ): Promise<number>;
    abort(storageKey: string, uploadId: string): Promise<void>;
  };
  copy?(from: string, to: string): Promise<boolean>;
  deleteMany?(storageKeys: string[]): Promise<void>;
}
