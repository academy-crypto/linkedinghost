/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { randomHex } from "../domain/bytes.ts";
import { isBlockedInstanceHost } from "../domain/instance-host.ts";
import { validatePollConfig } from "../domain/poll.ts";
import { validateMastodonText } from "../domain/validation/text.ts";
import { providerFetch } from "./timed-fetch.ts";
import type {
  ConnectionCredentials,
  ConnectionMeta,
  FetchLike,
  MediaAttachment,
  NormalizedPost,
  PlatformProvider,
  PublishResult,
  ValidationIssue,
} from "./types.ts";
import {
  mediaByteLength,
  processingError,
  ProviderError,
  PublishPartialError,
  resumedVideoState,
} from "./types.ts";
import {
  fixedLengthBody,
  isVideoAttachment,
  MISSING_VIDEO_MESSAGE,
  pollVideo,
  requireMediaReader,
  segmentVideo,
  videoValidation,
  wrapStream,
} from "./video.ts";

function normalizeInstance(url: string, allowLocal: boolean): string {
  let u = url.trim();
  if (!u.startsWith("http://") && !u.startsWith("https://")) u = `https://${u}`;
  const parsed = new URL(u);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Instance URL must be http(s)");
  }
  if (!allowLocal && parsed.protocol !== "https:") {
    throw new Error("Instance URL must use https");
  }
  if (isBlockedInstanceHost(parsed.hostname, { allowLocal })) {
    throw new Error("Instance host not allowed");
  }
  return `${parsed.protocol}//${parsed.host}`.replace(/\/$/, "");
}

export function sanitizeMastodonInstanceUrl(url: string, allowLocal = false): string {
  return normalizeInstance(url, allowLocal);
}

const MAX_INSTANCE_REDIRECTS = 5;

function guardRedirects(fetchImpl: FetchLike, allowLocal: boolean): FetchLike {
  return async (input, init) => {
    if (typeof input !== "string" && !(input instanceof URL)) return fetchImpl(input, init);
    let current = typeof input === "string" ? input : input.toString();
    let method = (init?.method ?? "GET").toUpperCase();
    let body = init?.body;
    const headers = new Headers(init?.headers);
    for (let hop = 0; hop <= MAX_INSTANCE_REDIRECTS; hop++) {
      const res = await fetchImpl(current, {
        ...init,
        method,
        body,
        headers,
        redirect: "manual",
      });
      const isRedirect =
        res.status === 301 ||
        res.status === 302 ||
        res.status === 303 ||
        res.status === 307 ||
        res.status === 308;
      if (!isRedirect) return res;
      if (res.body) await res.body.cancel().catch(() => {});
      if (hop === MAX_INSTANCE_REDIRECTS) break;
      const location = res.headers.get("location");
      if (!location) throw new Error("Mastodon redirect without location");
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw new Error("Mastodon redirect is not a valid URL");
      }
      if (next.protocol !== "https:" && !(allowLocal && next.protocol === "http:")) {
        throw new Error("Instance host not allowed");
      }
      if (isBlockedInstanceHost(next.hostname, { allowLocal })) {
        throw new Error("Instance host not allowed");
      }
      if (next.origin !== new URL(current).origin) headers.delete("authorization");
      current = next.toString();
      if (
        res.status === 303 ||
        ((res.status === 301 || res.status === 302) && method === "POST")
      ) {
        if (method !== "GET" && method !== "HEAD") body = undefined;
        method = "GET";
      }
    }
    throw new Error("Mastodon redirect limit exceeded");
  };
}

function loadMediaBytes(media: MediaAttachment): Uint8Array {
  if (media.bytes) return media.bytes;
  throw new Error("Media requires bytes or storageKey");
}

const MEDIA_PROCESS_POLL_ATTEMPTS = 10;
const MEDIA_PROCESS_POLL_MS = 2000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function uploadMedia(
  instanceUrl: string,
  token: string,
  media: MediaAttachment,
  fetchImpl: FetchLike,
): Promise<string> {
  const bytes = loadMediaBytes(media);
  const form = new FormData();
  form.append("file", new Blob([bytes as BlobPart], { type: media.mime }), "upload");
  if (media.alt) form.append("description", media.alt);
  const res = await fetchImpl(`${instanceUrl}/api/v2/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!res.ok) {
    throw Object.assign(
      new Error(
        `Mastodon media upload failed (${res.status}): ${(await res.text()).slice(0, 300)}`,
      ),
      { status: res.status },
    );
  }
  const data = (await res.json()) as { id: string };
  if (res.status !== 202) return data.id;
  await waitForMastodonMedia(instanceUrl, token, data.id, fetchImpl);
  return data.id;
}

export async function waitForMastodonMedia(
  instanceUrl: string,
  token: string,
  mediaId: string,
  fetchImpl: FetchLike,
  opts: { attempts?: number; delayMs?: number } = {},
): Promise<void> {
  const attempts = opts.attempts ?? MEDIA_PROCESS_POLL_ATTEMPTS;
  const delayMs = opts.delayMs ?? MEDIA_PROCESS_POLL_MS;
  for (let attempt = 0; attempt < attempts; attempt++) {
    await sleep(delayMs);
    const poll = await fetchImpl(`${instanceUrl}/api/v1/media/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (poll.status === 200) return;
    if (poll.status === 206) continue;
    if (!poll.ok) {
      throw Object.assign(
        new Error(
          `Mastodon media processing failed (${poll.status}): ${(await poll.text()).slice(0, 300)}`,
        ),
        { status: poll.status },
      );
    }
    return;
  }
  throw new Error("Mastodon is still processing the uploaded image — retry in a moment");
}

type PublishOpts = Parameters<PlatformProvider["publish"]>[4];

const VIDEO_STATUS_POLLS = 6;
const VIDEO_STATUS_POLL_MS = 3000;

async function videoUploadBody(
  reader: NonNullable<NonNullable<PublishOpts>["mediaReader"]>,
  media: MediaAttachment,
): Promise<{ body: ReadableStream; length: number; contentType: string }> {
  const stored = await reader.open(media.storageKey!);
  if (!stored) throw new Error(MISSING_VIDEO_MESSAGE);
  let cover: Uint8Array | null = null;
  if (media.coverKey) {
    const size = await reader.size(media.coverKey).catch(() => null);
    cover = size ? await reader.getRange(media.coverKey, 0, size - 1).catch(() => null) : null;
  }
  const boundary = `cogsend-${randomHex(12)}`;
  const enc = new TextEncoder();
  const field = (name: string, extra = "") =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"${extra}\r\n`;
  const parts: Uint8Array[] = [];
  if (media.alt) parts.push(enc.encode(`${field("description")}\r\n${media.alt}\r\n`));
  if (cover) {
    parts.push(
      enc.encode(`${field("thumbnail", '; filename="cover.jpg"')}Content-Type: image/jpeg\r\n\r\n`),
      cover,
      enc.encode("\r\n"),
    );
  }
  parts.push(
    enc.encode(`${field("file", '; filename="video.mp4"')}Content-Type: ${media.mime}\r\n\r\n`),
  );
  const before = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    before.set(p, at);
    at += p.length;
  }
  const after = enc.encode(`\r\n--${boundary}--\r\n`);
  const length = before.length + stored.size + after.length;
  return {
    body: fixedLengthBody(wrapStream(before, stored.body, after), length),
    length,
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

async function readyVideo(
  instanceUrl: string,
  token: string,
  media: MediaAttachment,
  segmentIndex: number,
  fetchImpl: FetchLike,
  opts: PublishOpts,
): Promise<string> {
  if (!media.storageKey) throw new Error("Mastodon video is missing its storage key");
  const storageKey = media.storageKey;
  const resumed = resumedVideoState(opts?.resume, segmentIndex, storageKey);
  let mediaId = typeof resumed?.mediaId === "string" ? resumed.mediaId : "";
  if (!mediaId) {
    const upload = await videoUploadBody(requireMediaReader(opts?.mediaReader), media);
    const res = await fetchImpl(`${instanceUrl}/api/v2/media`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": upload.contentType,
        "Content-Length": String(upload.length),
      },
      body: upload.body,
      duplex: "half",
    } as RequestInit);
    if (!res.ok) {
      throw Object.assign(
        new Error(
          `Mastodon media upload failed (${res.status}): ${(await res.text()).slice(0, 300)}`,
        ),
        { status: res.status },
      );
    }
    const data = (await res.json()) as { id: string };
    if (res.status !== 202) return data.id;
    mediaId = data.id;
  }
  const id = mediaId;
  const status = await pollVideo(
    {
      polls: VIDEO_STATUS_POLLS,
      delayMs: VIDEO_STATUS_POLL_MS,
      reserve: 6,
      callsLeft: opts?.callsLeft,
      timeLeft: opts?.timeLeft,
    },
    async () => {
      const res = await fetchImpl(`${instanceUrl}/api/v1/media/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 206) return null;
      if (res.status === 200 || (res.status === 404 && resumed)) return res.status;
      throw Object.assign(
        new Error(
          `Mastodon media processing failed (${res.status}): ${(await res.text()).slice(0, 300)}`,
        ),
        { status: res.status },
      );
    },
  );
  if (status === 200) return mediaId;
  if (status === 404) {
    return readyVideo(instanceUrl, token, media, segmentIndex, fetchImpl, {
      ...opts,
      resume: undefined,
    });
  }
  throw processingError("Mastodon", { segment: segmentIndex, storageKey, state: { mediaId } });
}

async function postStatus(
  instanceUrl: string,
  token: string,
  params: {
    status: string;
    media_ids?: string[];
    in_reply_to_id?: string;
    visibility?: string;
    spoiler_text?: string;
    poll?: { options: string[]; expires_in: number; multiple?: boolean; hide_totals?: boolean };
  },
  fetchImpl: FetchLike,
  idempotencyKey?: string,
): Promise<{ id?: string; url?: string }> {
  const res = await fetchImpl(`${instanceUrl}/api/v1/statuses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    throw Object.assign(
      new Error(
        `Mastodon status create failed (${res.status}): ${(await res.text()).slice(0, 300)}`,
      ),
      { status: res.status },
    );
  }
  return (await res.json()) as { id: string; url: string };
}

export const mastodonProvider: PlatformProvider = {
  id: "mastodon",
  capabilities: {
    maxImages: 4,
    maxImageBytes: 16_000_000,
    supportsCW: true,
    supportsVisibility: true,
    supportsThreads: true,
  },

  validate(content: NormalizedPost, meta?: ConnectionMeta): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const max = meta?.maxCharacters ?? 500;
    const segments = content.thread && content.thread.length > 0 ? content.thread : [content];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      const hasMedia = (seg.media?.length ?? 0) > 0;
      if (!seg.text?.trim() && !hasMedia) {
        issues.push({
          field: `thread[${i}]`,
          message: "Segment needs text or media",
          code: "empty",
        });
      }
      const check = validateMastodonText(
        [seg.options?.spoilerText, seg.text].filter(Boolean).join("\n"),
        max,
      );
      if (!check.ok) {
        issues.push({
          field: `thread[${i}].text`,
          message: check.message || "Text too long",
          code: "max_length",
        });
      }
      if ((seg.media?.length ?? 0) > 4) {
        issues.push({
          field: `thread[${i}].media`,
          message: "Mastodon allows max 4 images",
          code: "max_images",
        });
      }
      issues.push(...videoValidation("mastodon", seg.media, meta, `thread[${i}].media`));
      for (const m of seg.media ?? []) {
        if (isVideoAttachment(m)) {
          continue;
        } else if (mediaByteLength(m) > 16_000_000) {
          issues.push({
            field: `thread[${i}].media`,
            message: "Mastodon allows max 16MB per image",
            code: "max_image_bytes",
          });
        }
      }
      if (i === 0 && seg.options?.poll) {
        const poll = validatePollConfig(seg.options.poll);
        if (!poll.ok) {
          issues.push({
            field: `thread[${i}].poll`,
            message: poll.error,
            code: "invalid_poll",
          });
        } else if (hasMedia) {
          issues.push({
            field: `thread[${i}].poll`,
            message: "Mastodon polls cannot be combined with images",
            code: "poll_with_media",
          });
        }
      }
    }
    return issues;
  },

  async publish(content, creds, _meta, fetchImpl = providerFetch, opts): Promise<PublishResult> {
    if (!creds.accessToken || !creds.instanceUrl) {
      throw new ProviderError("Mastodon credentials require accessToken and instanceUrl", {
        code: "auth",
      });
    }
    const allowLocal = opts?.allowLocalHosts ?? false;
    const instanceUrl = normalizeInstance(creds.instanceUrl, allowLocal);
    const guarded = guardRedirects(fetchImpl, allowLocal);
    const segments = content.thread && content.thread.length > 0 ? content.thread : [content];
    const resumeIds = opts?.resume?.segmentIds ?? [];
    const startAt = Math.min(resumeIds.length, segments.length);
    const segmentIds = resumeIds.slice(0, startAt);
    let replyTo = segmentIds.at(-1);
    let firstUrl = opts?.resume?.remoteUrl || undefined;

    for (let i = startAt; i < segments.length; i++) {
      try {
        const seg = segments[i]!;
        const mediaIds: string[] = [];
        const video = segmentVideo(seg.media);
        if (video) {
          mediaIds.push(await readyVideo(instanceUrl, creds.accessToken, video, i, guarded, opts));
        } else {
          for (const m of (seg.media ?? []).slice(0, 4)) {
            if (isVideoAttachment(m)) {
              throw new Error("Videos cannot mix with images on the same post");
            }
            mediaIds.push(await uploadMedia(instanceUrl, creds.accessToken, m, guarded));
          }
        }
        const pollOptions = i === 0 ? (seg.options?.poll ?? content.options?.poll) : undefined;
        const pollCheck = pollOptions ? validatePollConfig(pollOptions) : null;
        if (pollOptions && !pollCheck?.ok) {
          throw new Error(pollCheck?.error ?? "Invalid poll");
        }
        const result = await postStatus(
          instanceUrl,
          creds.accessToken,
          {
            status: seg.text || "",
            media_ids: mediaIds.length ? mediaIds : undefined,
            in_reply_to_id: replyTo,
            visibility: seg.options?.visibility || content.options?.visibility || "public",
            spoiler_text: seg.options?.spoilerText || content.options?.spoilerText || undefined,
            poll: pollCheck?.ok
              ? {
                  options: pollCheck.config.options,
                  expires_in: pollCheck.config.expiresIn,
                  multiple: pollCheck.config.multiple,
                  hide_totals: pollCheck.config.hideTotals,
                }
              : undefined,
          },
          guarded,
          opts?.idempotencyKey?.(i),
        );
        segmentIds.push(result.id ?? "");
        if (!firstUrl) firstUrl = result.url;
        await opts?.checkpoint?.({
          segmentIds: [...segmentIds],
          remoteUrl: firstUrl ?? opts?.resume?.remoteUrl ?? null,
        });
        if (result.id) {
          replyTo = result.id;
        } else if (i < segments.length - 1) {
          throw new PublishPartialError(
            "Mastodon accepted the status but returned no id — the rest of the thread cannot be linked",
            {
              segmentIds: [...segmentIds],
              remoteUrl: firstUrl ?? opts?.resume?.remoteUrl ?? null,
            },
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (segmentIds.length) {
          throw new PublishPartialError(message, {
            segmentIds,
            remoteUrl: firstUrl ?? opts?.resume?.remoteUrl ?? null,
            cause: err,
          });
        }
        throw err;
      }
      if (i < segments.length - 1) await new Promise((r) => setTimeout(r, 50));
    }

    return {
      remotePostId: segmentIds[0] || undefined,
      remoteUrl: firstUrl || undefined,
      segmentIds,
    };
  },
};

export async function mastodonRegisterApp(
  instanceUrl: string,
  appUrl: string,
  fetchImpl: FetchLike = providerFetch,
  allowLocal = false,
): Promise<{ clientId: string; clientSecret: string; instanceUrl: string }> {
  const base = normalizeInstance(instanceUrl, allowLocal);
  const guarded = guardRedirects(fetchImpl, allowLocal);
  const res = await guarded(`${base}/api/v1/apps`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "CogSend",
      redirect_uris: `${appUrl.replace(/\/$/, "")}/api/connections/mastodon/callback`,
      scopes: "read write:statuses write:media",
      website: appUrl,
    }),
  });
  if (!res.ok) {
    throw Object.assign(
      new Error(
        `Mastodon app register failed (${res.status}): ${(await res.text()).slice(0, 300)}`,
      ),
      { status: res.status },
    );
  }
  const data = (await res.json()) as { client_id: string; client_secret: string };
  return { clientId: data.client_id, clientSecret: data.client_secret, instanceUrl: base };
}

export async function mastodonVerifyCredentials(
  instanceUrl: string,
  accessToken: string,
  fetchImpl: FetchLike = providerFetch,
  allowLocal = false,
): Promise<Response> {
  const base = normalizeInstance(instanceUrl, allowLocal);
  return guardRedirects(fetchImpl, allowLocal)(`${base}/api/v1/accounts/verify_credentials`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function mastodonAuthorizeUrl(
  instanceUrl: string,
  clientId: string,
  appUrl: string,
  state: string,
  allowLocal = false,
): string {
  const base = normalizeInstance(instanceUrl, allowLocal);
  const redirect = `${appUrl.replace(/\/$/, "")}/api/connections/mastodon/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    scope: "read write:statuses write:media",
    redirect_uri: redirect,
    response_type: "code",
    state,
  });
  return `${base}/oauth/authorize?${params.toString()}`;
}

export async function mastodonExchangeCode(
  instanceUrl: string,
  clientId: string,
  clientSecret: string,
  code: string,
  appUrl: string,
  fetchImpl: FetchLike = providerFetch,
  allowLocal = false,
): Promise<ConnectionCredentials & ConnectionMeta> {
  const base = normalizeInstance(instanceUrl, allowLocal);
  const redirect = `${appUrl.replace(/\/$/, "")}/api/connections/mastodon/callback`;
  const guarded = guardRedirects(fetchImpl, allowLocal);
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirect,
    scope: "read write:statuses write:media",
  });
  const res = await guarded(`${base}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw Object.assign(
      new Error(
        `Mastodon token exchange failed (${res.status}): ${(await res.text()).slice(0, 300)}`,
      ),
      { status: res.status },
    );
  }
  const token = (await res.json()) as { access_token: string };

  const meRes = await guarded(`${base}/api/v1/accounts/verify_credentials`, {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!meRes.ok)
    throw Object.assign(new Error(`Mastodon verify_credentials failed (${meRes.status})`), {
      status: meRes.status,
    });
  const me = (await meRes.json()) as {
    username: string;
    display_name: string;
    avatar: string;
    acct: string;
  };

  const limits = { maxCharacters: 500, ...(await readInstanceLimits(base, guarded)) };

  return {
    accessToken: token.access_token,
    clientId,
    clientSecret,
    instanceUrl: base,
    handle: me.acct || me.username,
    displayName: me.display_name || me.username,
    avatarUrl: me.avatar,
    ...limits,
  };
}

export type MastodonInstanceLimits = Pick<
  ConnectionMeta,
  "maxCharacters" | "videoSizeLimit" | "videoMatrixLimit" | "videoFrameRateLimit"
>;

async function readInstanceLimits(
  base: string,
  guarded: FetchLike,
): Promise<MastodonInstanceLimits | null> {
  try {
    const inst = await guarded(`${base}/api/v2/instance`);
    if (!inst.ok) return null;
    const info = (await inst.json()) as {
      configuration?: {
        statuses?: { max_characters?: number };
        media_attachments?: {
          video_size_limit?: number;
          video_matrix_limit?: number;
          video_frame_rate_limit?: number;
        };
      };
    };
    const media = info.configuration?.media_attachments ?? {};
    const positive = (n: unknown) => (typeof n === "number" && n > 0 ? n : undefined);
    const limits: MastodonInstanceLimits = {
      maxCharacters: positive(info.configuration?.statuses?.max_characters),
      videoSizeLimit: positive(media.video_size_limit),
      videoMatrixLimit: positive(media.video_matrix_limit),
      videoFrameRateLimit: positive(media.video_frame_rate_limit),
    };
    return Object.fromEntries(
      Object.entries(limits).filter(([, v]) => v !== undefined),
    ) as MastodonInstanceLimits;
  } catch {
    return null;
  }
}

export async function mastodonInstanceLimits(
  instanceUrl: string,
  fetchImpl: FetchLike = providerFetch,
  allowLocal = false,
): Promise<MastodonInstanceLimits | null> {
  const base = normalizeInstance(instanceUrl, allowLocal);
  return readInstanceLimits(base, guardRedirects(fetchImpl, allowLocal));
}
