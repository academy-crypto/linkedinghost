/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { THREADS_MAX_IMAGE_BYTES } from "../domain/media-limits.ts";
import {
  formatThreadsMetaMarker,
  isThreadsMediaFetchFailure,
  THREADS_META_AUTH_CODES,
} from "../domain/threads-error.ts";
import { validateThreadsText } from "../domain/validation/text.ts";
import { providerFetch } from "./timed-fetch.ts";
import type {
  ConnectionCredentials,
  ConnectionMeta,
  FetchLike,
  NormalizedPost,
  PlatformProvider,
  PublishResult,
  ValidationIssue,
} from "./types.ts";
import {
  mediaByteLength,
  processingError,
  ProviderError,
  providerErrorForStatus,
  PublishPartialError,
  resumedVideoState,
  unconfirmedPostError,
} from "./types.ts";
import { isVideoAttachment, pollVideo, segmentVideo, videoValidation } from "./video.ts";

export const THREADS_MAX_CHARS = 500;
export const THREADS_MAX_IMAGES = 10;
const THREADS_IMAGE_MIMES = new Set(["image/jpeg", "image/png"]);
export const THREADS_API_VERSION = "v1.0";
const REFRESH_SKEW_MS = 7 * 24 * 60 * 60 * 1000;
const CONTAINER_STATUS_ATTEMPTS = 12;
const CONTAINER_STATUS_POLL_MS = 3000;
const CAROUSEL_CHILD_ROUNDS = 4;
const CAROUSEL_CHILD_CALL_BUDGET = 24;
const CAROUSEL_STATUS_CONCURRENCY = 6;
const CAROUSEL_PARENT_POLL_ATTEMPTS = 6;
const MEDIA_FETCH_RETRY_DELAYS_MS = [2000, 8000, 15000];
const CAROUSEL_FETCH_RETRY_DELAYS_MS = [2000, 8000];
const CAROUSEL_NO_RETRY_ABOVE = 4;
const THREADS_SEGMENT_DELAY_MS = 300;
const PERMALINK_ATTEMPTS = 3;
const PERMALINK_RETRY_DELAYS_MS = [400, 1200];

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function threadsUserId(creds: ConnectionCredentials, meta?: ConnectionMeta): string {
  const id = creds.threadsUserId || meta?.threadsUserId;
  if (id) return id;
  throw new ProviderError("Threads credentials require user id (reconnect account)", {
    code: "auth",
  });
}

function normalizeSegment(seg: NormalizedPost): {
  text: string;
  media: NonNullable<NormalizedPost["media"]>;
} {
  const text = (seg.text ?? "").trim();
  const media = (seg.media ?? []).slice(0, THREADS_MAX_IMAGES);
  if (!text && media.length === 0) throw new Error("Segment needs text or an image");
  if (segmentVideo(media)) return { text, media };
  for (const m of media) {
    if (!THREADS_IMAGE_MIMES.has((m.mime || "").toLowerCase())) {
      throw new Error("Threads images must be JPEG or PNG");
    }
    if (mediaByteLength(m) > THREADS_MAX_IMAGE_BYTES) {
      throw new Error("Threads allows max 8MB per image");
    }
  }
  return { text, media };
}

function graphBase(): string {
  return `https://graph.threads.net/${THREADS_API_VERSION}`;
}

const META_PERMISSION_TEXT = /missing permissions|permission denied|does not have permission/i;

function parseMetaCode(body: string): { code?: number; subcode?: number } {
  try {
    const err = (JSON.parse(body) as { error?: { code?: unknown; error_subcode?: unknown } })
      ?.error;
    if (err && typeof err === "object") {
      return {
        ...(typeof err.code === "number" ? { code: err.code } : {}),
        ...(typeof err.error_subcode === "number" ? { subcode: err.error_subcode } : {}),
      };
    }
  } catch {
    // Not JSON — no code; text rules apply downstream.
  }
  return {};
}

function threadsPermissionDenied(body: string): boolean {
  const { code } = parseMetaCode(body);
  if (code !== undefined) return THREADS_META_AUTH_CODES.includes(code);
  return META_PERMISSION_TEXT.test(body);
}

export function threadsUpstreamError(prefix: string, status: number, body: string): ProviderError {
  const { code, subcode } = parseMetaCode(body);
  const marker = code !== undefined ? formatThreadsMetaMarker(code, subcode) : "";
  const message = `${prefix} failed (${status}): ${body.slice(0, 300)}${marker}`;
  const detail = body ? body.slice(0, 2000) : undefined;
  if (status === 400 && threadsPermissionDenied(body)) {
    return new ProviderError(message, { status, code: "auth", detail });
  }
  const base = providerErrorForStatus(prefix, status, body);
  if (detail) return new ProviderError(message, { status: base.status, code: base.code, detail });
  return base;
}

export type ThreadsTokenFacts = {
  valid: boolean;
  userId?: string;
  scopes: string[];
};

export async function threadsInspectToken(
  token: string,
  fetchImpl: FetchLike,
): Promise<ThreadsTokenFacts | null> {
  let res: Response;
  try {
    res = await fetchImpl(
      `${graphBase()}/debug_token?access_token=${encodeURIComponent(token)}&input_token=${encodeURIComponent(token)}`,
    );
  } catch {
    return null;
  }
  if (!res.ok) return null;
  try {
    const payload = (await res.json()) as {
      data?: { is_valid?: unknown; user_id?: unknown; scopes?: unknown };
    };
    const data = payload?.data;
    if (!data || typeof data !== "object") return null;
    if (typeof data.is_valid !== "boolean") return null;
    if (!Array.isArray(data.scopes) || !data.scopes.every((s) => typeof s === "string")) {
      return null;
    }
    const facts: ThreadsTokenFacts = { valid: data.is_valid, scopes: data.scopes };
    if (typeof data.user_id === "string" || typeof data.user_id === "number") {
      facts.userId = String(data.user_id);
    }
    return facts;
  } catch {
    return null;
  }
}

const THREADS_PROFILE_FIELDS = "id,username,name,threads_profile_picture_url";

type ThreadsProfile = {
  id?: string | number;
  username?: string;
  name?: string;
  threads_profile_picture_url?: string;
};

function isResolvedThreadsUsername(username: string | undefined, userId: string): boolean {
  if (!username) return false;
  const trimmed = username.trim();
  if (!trimmed) return false;
  if (userId && trimmed === userId) return false;
  if (trimmed.replace(/^@/, "") === userId) return false;
  return true;
}

export async function threadsResolveIdentity(
  token: string,
  fetchImpl: FetchLike,
): Promise<{ userId?: string; username?: string; name?: string; profilePic?: string } | null> {
  try {
    const res = await fetchImpl(
      `${graphBase()}/me?fields=${THREADS_PROFILE_FIELDS}&access_token=${encodeURIComponent(token)}`,
    );
    if (!res.ok) return null;
    const me = (await res.json()) as ThreadsProfile;
    const userId =
      typeof me.id === "string" || typeof me.id === "number" ? String(me.id) : undefined;
    const username = typeof me.username === "string" ? me.username.trim() : undefined;
    const name = typeof me.name === "string" ? me.name.trim() : undefined;
    const profilePic =
      typeof me.threads_profile_picture_url === "string"
        ? me.threads_profile_picture_url
        : undefined;
    if (!userId && !username) return null;
    return { userId, username, name, profilePic };
  } catch {
    return null;
  }
}

async function fetchThreadsProfile(
  userId: string,
  token: string,
  fetchImpl: FetchLike,
): Promise<{ id?: string; username?: string; name?: string; profilePic?: string }> {
  const targets = userId
    ? [
        `${graphBase()}/${encodeURIComponent(userId)}?fields=${THREADS_PROFILE_FIELDS}&access_token=${encodeURIComponent(token)}`,
        `${graphBase()}/me?fields=${THREADS_PROFILE_FIELDS}&access_token=${encodeURIComponent(token)}`,
      ]
    : [
        `${graphBase()}/me?fields=${THREADS_PROFILE_FIELDS}&access_token=${encodeURIComponent(token)}`,
      ];
  for (const url of targets) {
    try {
      const res = await fetchImpl(url);
      if (!res.ok) continue;
      const me = (await res.json()) as ThreadsProfile;
      const id = typeof me.id === "string" || typeof me.id === "number" ? String(me.id) : undefined;
      const username = typeof me.username === "string" ? me.username.trim() : undefined;
      const name = typeof me.name === "string" ? me.name.trim() : undefined;
      const profilePic =
        typeof me.threads_profile_picture_url === "string"
          ? me.threads_profile_picture_url
          : undefined;
      if (id || username || name || profilePic) return { id, username, name, profilePic };
    } catch {
      // Try next target; profile is optional at connect time.
    }
  }
  return {};
}

export function threadsPostUrl(
  shortcode: string,
  creds: ConnectionCredentials,
  meta?: ConnectionMeta,
): string | null {
  if (!shortcode) return null;
  const userId = creds.threadsUserId || meta?.threadsUserId || "";
  const candidates = [creds.threadsUsername, creds.handle, meta?.handle];
  for (const raw of candidates) {
    if (!raw) continue;
    const username = raw.replace(/^@/, "").trim();
    if (!username) continue;
    if (!/^[A-Za-z0-9_.]+$/.test(username)) continue;
    if (userId && username === userId) continue;
    return `https://www.threads.net/@${username}/post/${encodeURIComponent(shortcode)}`;
  }
  return null;
}

export function isThreadsPermalink(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    if (!/^(www\.)?threads\.(com|net)$/.test(url.hostname)) return false;
    const code = url.pathname.match(/\/post\/([^/]+)\/?$/)?.[1];
    return Boolean(code && !/^\d+$/.test(code));
  } catch {
    return false;
  }
}

export async function threadsPermalinkForMedia(
  mediaId: string,
  token: string,
  creds: ConnectionCredentials,
  meta: ConnectionMeta | undefined,
  fetchImpl: FetchLike,
): Promise<string | null> {
  if (!mediaId) return null;
  const url = `${graphBase()}/${encodeURIComponent(mediaId)}?fields=permalink,shortcode&access_token=${encodeURIComponent(token)}`;
  for (let attempt = 0; attempt < PERMALINK_ATTEMPTS; attempt++) {
    let res: Response | null;
    try {
      res = await fetchImpl(url);
    } catch {
      res = null;
    }
    if (res?.ok) {
      let data: { permalink?: unknown; shortcode?: unknown };
      try {
        data = (await res.json()) as typeof data;
      } catch {
        return null;
      }
      if (typeof data.permalink === "string" && isThreadsPermalink(data.permalink)) {
        return data.permalink;
      }
      if (typeof data.shortcode === "string" && data.shortcode && !/^\d+$/.test(data.shortcode)) {
        return threadsPostUrl(data.shortcode, creds, meta);
      }
      return null;
    }
    const retryable = !res || res.status === 429 || res.status >= 500;
    const delay = PERMALINK_RETRY_DELAYS_MS[attempt];
    if (!retryable || delay === undefined) return null;
    await sleep(delay);
  }
  return null;
}

export const threadsProvider: PlatformProvider = {
  id: "threads",
  mediaByUrl: true,
  capabilities: {
    maxImages: THREADS_MAX_IMAGES,
    maxImageBytes: THREADS_MAX_IMAGE_BYTES,
    supportsCW: false,
    supportsVisibility: false,
    supportsThreads: true,
  },

  validate(content: NormalizedPost, meta?: ConnectionMeta): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const segments = content.thread && content.thread.length > 0 ? content.thread : [content];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      const segMedia = (seg.media ?? []).slice(0, THREADS_MAX_IMAGES);
      if (!seg.text?.trim() && segMedia.length === 0) {
        issues.push({
          field: `thread[${i}]`,
          message: "Segment needs text or an image",
          code: "empty",
        });
      }
      const check = validateThreadsText(seg.text || "", THREADS_MAX_CHARS);
      if (!check.ok) {
        issues.push({
          field: `thread[${i}].text`,
          message: check.message || "Text too long",
          code: "max_length",
        });
      }
      if ((seg.media?.length ?? 0) > THREADS_MAX_IMAGES) {
        issues.push({
          field: `thread[${i}].media`,
          message: `Threads allows max ${THREADS_MAX_IMAGES} images`,
          code: "max_images",
        });
      }
      issues.push(...videoValidation("threads", seg.media, meta, `thread[${i}].media`));
      for (const m of segMedia) {
        if (isVideoAttachment(m)) {
          continue;
        } else if (!THREADS_IMAGE_MIMES.has((m.mime || "").toLowerCase())) {
          issues.push({
            field: `thread[${i}].media`,
            message: "Threads images must be JPEG or PNG",
            code: "bad_image_type",
          });
        } else if (mediaByteLength(m) > THREADS_MAX_IMAGE_BYTES) {
          issues.push({
            field: `thread[${i}].media`,
            message: "Threads allows max 8MB per image",
            code: "max_image_bytes",
          });
        }
      }
      const links = (seg.text || "").match(/https?:\/\/[^\s]+/gi) || [];
      const unique = new Set(links.map((l) => l.replace(/[.,);:!?]+$/, "").toLowerCase()));
      if (unique.size > 5) {
        issues.push({
          field: `thread[${i}].text`,
          message: "Threads allows max 5 links per post",
          code: "max_links",
        });
      }
    }
    return issues;
  },

  async publish(content, creds, meta, fetchImpl = providerFetch, opts): Promise<PublishResult> {
    if (!creds.accessToken)
      throw new ProviderError("Threads credentials require accessToken (reconnect)", {
        code: "auth",
      });
    const storedUserId = threadsUserId(creds, meta);
    const token = creds.accessToken;
    let endpoint = `${graphBase()}/${encodeURIComponent(storedUserId)}/threads`;
    const segments = content.thread && content.thread.length > 0 ? content.thread : [content];
    const resumeIds = opts?.resume?.segmentIds ?? [];
    const startAt = Math.min(resumeIds.length, segments.length);
    const segmentIds = resumeIds.slice(0, startAt);
    let replyTo = segmentIds.at(-1);
    let permalinkPromise: Promise<string | null> | null = segmentIds[0]
      ? threadsPermalinkForMedia(segmentIds[0], token, creds, meta, fetchImpl)
      : null;
    async function resolvedRemoteUrl(): Promise<string | undefined> {
      const resolved = permalinkPromise ? await permalinkPromise : null;
      if (resolved) return resolved;
      const stored = opts?.resume?.remoteUrl;
      return isThreadsPermalink(stored) ? stored : undefined;
    }

    const identity = await threadsResolveIdentity(token, fetchImpl);
    const targetUserId = identity?.userId || storedUserId;
    if (targetUserId !== storedUserId) {
      endpoint = `${graphBase()}/${encodeURIComponent(targetUserId)}/threads`;
    }

    const facts = await threadsInspectToken(token, fetchImpl);
    if (facts && !facts.valid) {
      throw new ProviderError(
        "Threads token is no longer valid (missing permissions) — remove and reconnect the Threads account, then retry",
        { code: "auth" },
      );
    }
    if (facts) {
      const required =
        segments.length > 1
          ? ["threads_content_publish", "threads_manage_replies"]
          : ["threads_content_publish"];
      const missing = required.filter((s) => !facts.scopes.includes(s));
      if (missing.length) {
        throw new ProviderError(
          `Threads has not granted ${missing.join(" and ")} (missing permissions) — enable “Publish content” for your app in Threads Settings → Website permissions, save, then reconnect and retry`,
          { code: "auth" },
        );
      }
    }

    async function createContainer(params: Record<string, string>): Promise<string> {
      const form = new URLSearchParams({ ...params, access_token: token });
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      });
      if (!res.ok) throw threadsUpstreamError("Threads container", res.status, await res.text());
      const created = (await res.json()) as { id?: string };
      if (!created.id) throw new Error("Threads container returned no id");
      return created.id;
    }

    async function readContainerStatus(
      containerId: string,
    ): Promise<
      | { state: "ready" }
      | { state: "processing" }
      | { state: "failed"; status: string; detail: string }
      | null
    > {
      let res: Response;
      try {
        res = await fetchImpl(
          `${graphBase()}/${encodeURIComponent(containerId)}?fields=status,error_message&access_token=${encodeURIComponent(token)}`,
        );
      } catch {
        return null;
      }
      if (!res.ok) return null;
      let data: { status?: unknown; error_message?: unknown };
      try {
        data = (await res.json()) as { status?: unknown; error_message?: unknown };
      } catch {
        return null;
      }
      if (typeof data.status !== "string") return null;
      if (data.status === "FINISHED" || data.status === "PUBLISHED") return { state: "ready" };
      if (data.status === "ERROR" || data.status === "EXPIRED") {
        const detail =
          typeof data.error_message === "string" && data.error_message
            ? data.error_message
            : data.status;
        return { state: "failed", status: data.status, detail };
      }
      return { state: "processing" };
    }

    async function waitForContainer(
      containerId: string,
      attempts = CONTAINER_STATUS_ATTEMPTS,
    ): Promise<void> {
      for (let attempt = 0; attempt < attempts; attempt++) {
        const state = await readContainerStatus(containerId);
        if (!state) return;
        if (state.state === "ready") return;
        if (state.state === "failed") {
          throw new ProviderError(
            `Threads media container ${state.status.toLowerCase()}: ${state.detail}`,
            { code: "upstream", detail: state.detail },
          );
        }
        if (attempt + 1 < attempts) await sleep(CONTAINER_STATUS_POLL_MS);
      }
    }

    async function ensureCarouselChildren(
      created: string[],
      media: NonNullable<NormalizedPost["media"]>,
    ): Promise<string[]> {
      const ids = [...created];
      let calls = 0;
      for (let round = 0; round <= CAROUSEL_CHILD_ROUNDS; round++) {
        if (calls + ids.length > CAROUSEL_CHILD_CALL_BUDGET) break;
        const states: Awaited<ReturnType<typeof readContainerStatus>>[] = [];
        for (let i = 0; i < ids.length; i += CAROUSEL_STATUS_CONCURRENCY) {
          states.push(
            ...(await Promise.all(
              ids.slice(i, i + CAROUSEL_STATUS_CONCURRENCY).map(readContainerStatus),
            )),
          );
        }
        calls += ids.length;
        let retryNextRound = false;
        for (let i = 0; i < ids.length; i++) {
          const state = states[i];
          if (state?.state === "ready") continue;
          if (state?.state === "failed") {
            const message = `Threads media container ${state.status.toLowerCase()}: ${state.detail}`;
            const recreatable = state.status === "EXPIRED" || isThreadsMediaFetchFailure(message);
            if (!recreatable) {
              throw new ProviderError(message, {
                code: "forbidden",
                detail: state.detail,
              });
            }
            if (round >= CAROUSEL_CHILD_ROUNDS || calls >= CAROUSEL_CHILD_CALL_BUDGET) {
              retryNextRound = true;
              continue;
            }
            const m = media[i];
            if (!m?.storageKey) throw new Error("Threads image is missing its storage key");
            if (!opts?.mediaUrlFor) throw new Error("Threads image posts need a media signer");
            calls += 1;
            ids[i] = await createContainer({
              media_type: "IMAGE",
              image_url: await opts.mediaUrlFor(m.storageKey),
              is_carousel_item: "true",
            });
            retryNextRound = true;
            continue;
          }
          retryNextRound = true;
        }
        if (!retryNextRound) return ids;
        if (round < CAROUSEL_CHILD_ROUNDS) await sleep(CONTAINER_STATUS_POLL_MS);
      }
      throw new ProviderError("Threads carousel images are still processing — retry", {
        code: "upstream",
      });
    }

    async function publishContainer(containerId: string): Promise<string> {
      const pubForm = new URLSearchParams({
        creation_id: containerId,
        access_token: token,
      });
      let pubRes: Response;
      try {
        pubRes = await fetchImpl(
          `${graphBase()}/${encodeURIComponent(targetUserId)}/threads_publish`,
          {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: pubForm,
          },
        );
      } catch (err) {
        throw unconfirmedPostError("Threads", err);
      }
      if (!pubRes.ok)
        throw threadsUpstreamError("Threads publish", pubRes.status, await pubRes.text());
      const published = (await pubRes.json().catch(() => ({}))) as { id?: unknown };
      const id = published.id;
      return typeof id === "string" || typeof id === "number" ? String(id) : "";
    }

    async function createMediaContainer(
      text: string,
      media: NonNullable<NormalizedPost["media"]>,
      reply: Record<string, string>,
    ): Promise<string> {
      if (!opts?.mediaUrlFor) throw new Error("Threads image posts need a media signer");
      const urls: string[] = [];
      for (const m of media) {
        if (!m.storageKey) throw new Error("Threads image is missing its storage key");
        urls.push(await opts.mediaUrlFor(m.storageKey));
      }
      if (urls.length === 1) {
        const params: Record<string, string> = {
          media_type: "IMAGE",
          image_url: urls[0]!,
          ...reply,
        };
        if (text) params.text = text;
        return createContainer(params);
      }
      const children: string[] = [];
      for (const imageUrl of urls) {
        children.push(
          await createContainer({
            media_type: "IMAGE",
            image_url: imageUrl,
            is_carousel_item: "true",
          }),
        );
      }
      const readyChildren = await ensureCarouselChildren(children, media);
      const params: Record<string, string> = {
        media_type: "CAROUSEL",
        children: readyChildren.join(","),
        ...reply,
      };
      if (text) params.text = text;
      return createContainer(params);
    }

    async function readyVideoContainer(
      segmentIndex: number,
      text: string,
      video: NonNullable<NormalizedPost["media"]>[number],
      reply: Record<string, string>,
      fresh = false,
    ): Promise<string> {
      if (!video.storageKey) throw new Error("Threads video is missing its storage key");
      const resumed = fresh
        ? null
        : resumedVideoState(opts?.resume, segmentIndex, video.storageKey);
      let containerId = typeof resumed?.containerId === "string" ? resumed.containerId : "";
      if (!containerId) {
        if (!opts?.mediaUrlFor) throw new Error("Threads video posts need a media signer");
        const params: Record<string, string> = {
          media_type: "VIDEO",
          video_url: await opts.mediaUrlFor(video.storageKey),
          ...reply,
        };
        if (text) params.text = text;
        if (video.alt) params.alt_text = video.alt;
        containerId = await createContainer(params);
      }
      const id = containerId;
      let expired = false;
      const ready = await pollVideo(
        {
          polls: CONTAINER_STATUS_ATTEMPTS,
          delayMs: CONTAINER_STATUS_POLL_MS,
          reserve: 6,
          callsLeft: opts?.callsLeft,
          timeLeft: opts?.timeLeft,
        },
        async () => {
          const state = await readContainerStatus(id);
          if (state?.state === "ready") return id;
          if (state?.state === "failed") {
            if (state.status === "EXPIRED" && resumed) {
              expired = true;
              return id;
            }
            throw new ProviderError(
              `Threads media container ${state.status.toLowerCase()}: ${state.detail}`,
              { code: "forbidden", detail: state.detail },
            );
          }
          return null;
        },
      );
      if (expired) return readyVideoContainer(segmentIndex, text, video, reply, true);
      if (ready) return ready;
      throw processingError("Threads", {
        segment: segmentIndex,
        storageKey: video.storageKey,
        state: { containerId },
      });
    }

    async function publishSegment(
      segmentIndex: number,
      text: string,
      media: NonNullable<NormalizedPost["media"]>,
      replyToId: string | undefined,
    ): Promise<string> {
      const reply: Record<string, string> = replyToId ? { reply_to_id: replyToId } : {};
      const video = segmentVideo(media);
      if (video) {
        return publishContainer(await readyVideoContainer(segmentIndex, text, video, reply));
      }
      let containerId: string;
      if (media.length === 0) {
        containerId = await createContainer({ media_type: "TEXT", text, ...reply });
      } else {
        let attempts = 0;
        let lastError: unknown = null;
        for (;;) {
          try {
            containerId = await createMediaContainer(text, media, reply);
            break;
          } catch (err) {
            lastError = err;
            const message = err instanceof Error ? err.message : String(err);
            const delays =
              media.length > CAROUSEL_NO_RETRY_ABOVE
                ? []
                : media.length > 1
                  ? CAROUSEL_FETCH_RETRY_DELAYS_MS
                  : MEDIA_FETCH_RETRY_DELAYS_MS;
            const delay = delays[attempts];
            if (delay === undefined || !isThreadsMediaFetchFailure(message)) throw err;
            attempts += 1;
            await sleep(delay);
          }
        }
        if (!containerId) throw lastError;
      }
      await waitForContainer(
        containerId,
        media.length > 1 ? CAROUSEL_PARENT_POLL_ATTEMPTS : CONTAINER_STATUS_ATTEMPTS,
      );
      return publishContainer(containerId);
    }

    for (let i = startAt; i < segments.length; i++) {
      try {
        const seg = segments[i]!;
        const { text, media } = normalizeSegment(seg);
        const mediaId = await publishSegment(i, text, media, replyTo);
        segmentIds.push(mediaId);
        if (!permalinkPromise && mediaId) {
          permalinkPromise = threadsPermalinkForMedia(mediaId, token, creds, meta, fetchImpl);
        }
        await opts?.checkpoint?.({
          segmentIds: [...segmentIds],
          remoteUrl: opts?.resume?.remoteUrl ?? null,
        });
        if (mediaId) {
          replyTo = mediaId;
        } else if (i < segments.length - 1) {
          throw new PublishPartialError(
            "Threads accepted the post but returned no id — the rest of the thread cannot be linked",
            { segmentIds: [...segmentIds], remoteUrl: (await resolvedRemoteUrl()) ?? null },
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (segmentIds.length) {
          throw new PublishPartialError(message, {
            segmentIds,
            remoteUrl: (await resolvedRemoteUrl()) ?? null,
            cause: err,
          });
        }
        throw err;
      }
      if (i < segments.length - 1) await sleep(THREADS_SEGMENT_DELAY_MS);
    }

    if (!segmentIds.length) throw new Error("Threads publish produced no posts");
    return {
      remotePostId: segmentIds[0] || undefined,
      remoteUrl: await resolvedRemoteUrl(),
      segmentIds,
    };
  },

  async alignCredentials(creds, _meta, fetchImpl = providerFetch) {
    if (!creds.accessToken) return null;
    const identity = await threadsResolveIdentity(creds.accessToken, fetchImpl);
    if (!identity?.userId) return null;
    const username = identity.username;
    const userIdChanged = creds.threadsUserId !== identity.userId;
    const usernameChanged = Boolean(username) && username !== creds.threadsUsername;
    if (!userIdChanged && !usernameChanged) return null;
    return {
      ...creds,
      threadsUserId: identity.userId,
      ...(usernameChanged && username ? { threadsUsername: username } : {}),
    };
  },

  async refreshIfNeeded(creds, fetchImpl = providerFetch): Promise<ConnectionCredentials> {
    if (!creds.accessToken) return creds;
    if (creds.expiresAt && creds.expiresAt - Date.now() > REFRESH_SKEW_MS) return creds;
    try {
      const url = `https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(creds.accessToken)}`;
      const res = await fetchImpl(url, { method: "GET" });
      if (!res.ok) {
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          throw new ProviderError(`Threads token refresh rejected (${res.status}) — reconnect`, {
            status: 401,
            code: "auth",
          });
        }
        return creds;
      }
      const data = (await res.json()) as { access_token?: string; expires_in?: number };
      if (!data.access_token) {
        throw new ProviderError("Threads token refresh returned no token — reconnect", {
          status: 401,
          code: "auth",
        });
      }
      return {
        ...creds,
        accessToken: data.access_token,
        expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : creds.expiresAt,
      };
    } catch (err) {
      if ((err as { status?: number } | null)?.status === 401) throw err;
      return creds;
    }
  },
};

// --- OAuth helpers ---

export function threadsAuthorizeUrl(appId: string, appUrl: string, state: string): string {
  const redirect = `${appUrl.replace(/\/$/, "")}/api/connections/threads/callback`;
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirect,
    scope: "threads_basic,threads_content_publish,threads_manage_replies",
    response_type: "code",
    state,
  });
  return `https://threads.net/oauth/authorize?${params.toString()}`;
}

async function exchangeForLongLived(
  shortToken: string,
  appSecret: string,
  fetchImpl: FetchLike,
): Promise<{ accessToken: string; expiresAt?: number }> {
  const url = `https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(appSecret)}&access_token=${encodeURIComponent(shortToken)}`;
  const res = await fetchImpl(url, { method: "GET" });
  if (!res.ok)
    throw Object.assign(
      new Error(
        `Threads long-lived exchange failed (${res.status}): ${(await res.text()).slice(0, 300)}`,
      ),
      { status: res.status },
    );
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error("Threads exchange returned no access_token");
  return {
    accessToken: data.access_token,
    expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
  };
}

export async function threadsExchangeCode(
  args: { appId: string; appSecret: string; code: string; appUrl: string },
  fetchImpl: FetchLike = providerFetch,
): Promise<ConnectionCredentials & ConnectionMeta> {
  const redirect = `${args.appUrl.replace(/\/$/, "")}/api/connections/threads/callback`;
  const cleanCode = args.code.replace(/#_$/, "");
  const body = new URLSearchParams({
    client_id: args.appId,
    client_secret: args.appSecret,
    grant_type: "authorization_code",
    redirect_uri: redirect,
    code: cleanCode,
  });
  const tokRes = await fetchImpl("https://graph.threads.net/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!tokRes.ok)
    throw Object.assign(
      new Error(
        `Threads token exchange failed (${tokRes.status}): ${(await tokRes.text()).slice(0, 300)}`,
      ),
      { status: tokRes.status },
    );
  const tok = (await tokRes.json()) as { access_token?: string; user_id?: number | string };
  if (!tok.access_token) throw new Error("Threads exchange returned no access_token");

  const { accessToken: longToken, expiresAt } = await exchangeForLongLived(
    tok.access_token,
    args.appSecret,
    fetchImpl,
  );

  const exchangedUserId = tok.user_id != null ? String(tok.user_id) : "";
  const profile = exchangedUserId
    ? await fetchThreadsProfile(exchangedUserId, longToken, fetchImpl)
    : {};
  const userId = profile.id || exchangedUserId;
  const resolvedUsername = profile.username?.trim();
  const resolved = resolvedUsername && isResolvedThreadsUsername(resolvedUsername, userId);
  const username = resolved ? resolvedUsername : undefined;
  const displayName = profile.name?.trim() || username || "Threads";

  return {
    accessToken: longToken,
    expiresAt,
    tokenType: "bearer",
    scopes: ["threads_basic", "threads_content_publish", "threads_manage_replies"],
    clientId: args.appId,
    clientSecret: args.appSecret,
    threadsUserId: userId || undefined,
    threadsUsername: username,
    handle: username ? `@${username}` : userId ? `@${userId}` : undefined,
    displayName,
    avatarUrl: profile.profilePic,
    maxCharacters: THREADS_MAX_CHARS,
  };
}

export async function threadsVerify(
  creds: ConnectionCredentials,
  fetchImpl: FetchLike = providerFetch,
): Promise<{ displayName?: string; avatarUrl?: string; handle?: string; userId?: string }> {
  if (!creds.accessToken) throw new Error("Missing accessToken");
  const userId = creds.threadsUserId;
  if (!userId) throw new Error("Missing Threads user id");
  const urls = [
    `${graphBase()}/${encodeURIComponent(userId)}?fields=${THREADS_PROFILE_FIELDS}&access_token=${encodeURIComponent(creds.accessToken)}`,
    `${graphBase()}/me?fields=${THREADS_PROFILE_FIELDS}&access_token=${encodeURIComponent(creds.accessToken)}`,
  ];
  let lastStatus = 0;
  for (const url of urls) {
    const res = await fetchImpl(url);
    if (!res.ok) {
      lastStatus = res.status;
      continue;
    }
    const me = (await res.json()) as ThreadsProfile;
    const username = typeof me.username === "string" ? me.username.trim() : undefined;
    const name = typeof me.name === "string" ? me.name.trim() : undefined;
    const resolved = username && isResolvedThreadsUsername(username, userId) ? username : undefined;
    if (!resolved && !name && !me.threads_profile_picture_url) continue;
    const resolvedId =
      typeof me.id === "string" || typeof me.id === "number" ? String(me.id) : undefined;
    return {
      displayName: name || resolved || undefined,
      avatarUrl: me.threads_profile_picture_url,
      handle: resolved ? `@${resolved}` : undefined,
      userId: resolvedId,
    };
  }
  throw Object.assign(new Error(`Threads verify failed (${lastStatus || "no profile"})`), {
    status: lastStatus || 502,
  });
}
