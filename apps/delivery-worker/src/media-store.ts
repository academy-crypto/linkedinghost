/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import type { MediaStore } from "@ghost/publishers";

export const PUBLIC_MEDIA_TTL_MS = 2 * 60 * 60_000;
export const PUBLIC_MEDIA_MAX_TTL_MS = 24 * 60 * 60_000;

export interface R2HttpMetadataLike {
  contentType?: string;
}

export interface R2ObjectLike {
  key: string;
  size: number;
  httpMetadata?: R2HttpMetadataLike;
}

export interface R2ObjectBodyLike extends R2ObjectLike {
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2UploadedPartLike {
  partNumber: number;
  etag: string;
}

export interface R2MultipartUploadLike {
  uploadId: string;
  uploadPart(
    partNumber: number,
    value: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer,
  ): Promise<R2UploadedPartLike>;
  complete(parts: R2UploadedPartLike[]): Promise<R2ObjectLike>;
  abort(): Promise<void>;
}

export interface R2BucketLike {
  get(
    key: string,
    options?: { range?: { offset: number; length: number } },
  ): Promise<R2ObjectBodyLike | null>;
  head(key: string): Promise<R2ObjectLike | null>;
  put(
    key: string,
    value: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string,
    options?: { httpMetadata?: R2HttpMetadataLike },
  ): Promise<R2ObjectLike | null>;
  delete(keys: string | string[]): Promise<void>;
  list?(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{
    objects: Array<{ key: string }>;
    truncated: boolean;
    cursor?: string;
  }>;
  createMultipartUpload(
    key: string,
    options?: { httpMetadata?: R2HttpMetadataLike },
  ): Promise<R2MultipartUploadLike>;
  resumeMultipartUpload(key: string, uploadId: string): R2MultipartUploadLike;
}

const encoder = new TextEncoder();

export function utf8Bytes(text: string): Uint8Array {
  return encoder.encode(text);
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  return timingSafeEqualBytes(utf8Bytes(a), utf8Bytes(b));
}

const HMAC_KEY_CACHE_MAX = 32;
const hmacKeys = new Map<string, Promise<CryptoKey>>();

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const cached = hmacKeys.get(secret);
  if (cached) return cached;
  const pending = crypto.subtle
    .importKey(
      "raw",
      utf8Bytes(secret) as BufferSource,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    )
    .catch((err) => {
      hmacKeys.delete(secret);
      throw err;
    });
  hmacKeys.set(secret, pending);
  if (hmacKeys.size > HMAC_KEY_CACHE_MAX) {
    const oldest = hmacKeys.keys().next().value;
    if (oldest !== undefined && oldest !== secret) hmacKeys.delete(oldest);
  }
  return pending;
}

export async function hmacSha256Hex(secret: string, value: string): Promise<string> {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, utf8Bytes(value) as BufferSource);
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function mediaMessageFor(key: string, exp: number): string {
  return `media-public:${key}:${exp}`;
}

async function mediaSigningSubkey(secret: string): Promise<string> {
  return hmacSha256Hex(secret, "subkey:media-url:v1");
}

export async function signPublicMediaUrl(
  secret: string,
  baseUrl: string,
  storageKey: string,
  nowMs = Date.now(),
): Promise<string> {
  assertSafeStorageKey(storageKey);
  const exp = nowMs + PUBLIC_MEDIA_TTL_MS;
  const sig = await hmacSha256Hex(
    await mediaSigningSubkey(secret),
    mediaMessageFor(storageKey, exp),
  );
  return `${baseUrl.replace(/\/+$/, "")}/media/public/${encodeURIComponent(
    storageKey,
  )}?exp=${exp}&sig=${sig}`;
}

export async function verifyPublicMediaSig(
  secret: string,
  storageKey: string,
  exp: number,
  sig: string,
  nowMs = Date.now(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!secret) return { ok: false, error: "Media signing secret not configured" };
  if (!Number.isInteger(exp) || exp <= nowMs) return { ok: false, error: "URL expired" };
  if (exp - nowMs > PUBLIC_MEDIA_MAX_TTL_MS) {
    return { ok: false, error: "URL lifetime too long" };
  }
  const expected = await hmacSha256Hex(
    await mediaSigningSubkey(secret),
    mediaMessageFor(storageKey, exp),
  );
  if (!timingSafeEqualStrings(sig, expected)) {
    return { ok: false, error: "Bad signature" };
  }
  return { ok: true };
}

const SAFE_KEY_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

export function assertSafeStorageKey(key: string): string {
  if (!key || key.length > 256 || key.includes("\0") || key.includes("\\")) {
    throw Object.assign(new Error("Invalid key"), { status: 400 });
  }
  const segments = key.split("/");
  if (segments.length === 0 || segments.length > 6) {
    throw Object.assign(new Error("Invalid key"), { status: 400 });
  }
  for (const seg of segments) {
    if (seg === "." || seg === ".." || !SAFE_KEY_SEGMENT_RE.test(seg)) {
      throw Object.assign(new Error("Invalid key"), { status: 400 });
    }
  }
  return key;
}

const SERVABLE_MIME_RE = /^(image\/(jpeg|png|webp|gif)|video\/mp4)$/;

export function servableMime(mime: string | null | undefined): string {
  const normalized = (mime || "").toLowerCase().split(";")[0]?.trim() ?? "";
  return SERVABLE_MIME_RE.test(normalized) ? normalized : "application/octet-stream";
}

export function r2MediaStore(bucket: R2BucketLike): MediaStore {
  return {
    multipart: {
      async create(key, mime) {
        const upload = await bucket.createMultipartUpload(key, {
          httpMetadata: { contentType: mime },
        });
        return upload.uploadId;
      },
      async uploadPart(key, uploadId, partNumber, body) {
        const part = await bucket
          .resumeMultipartUpload(key, uploadId)
          .uploadPart(partNumber, body as ReadableStream<Uint8Array> | Uint8Array);
        return { partNumber: part.partNumber, etag: part.etag };
      },
      async complete(key, uploadId, parts) {
        const done = await bucket.resumeMultipartUpload(key, uploadId).complete(parts);
        return done.size;
      },
      async abort(key, uploadId) {
        await bucket.resumeMultipartUpload(key, uploadId).abort();
      },
    },
    async copy(from, to) {
      const obj = await bucket.get(from);
      if (!obj) return false;
      await bucket.put(to, obj.body, { httpMetadata: obj.httpMetadata });
      return true;
    },
    async get(key) {
      const obj = await bucket.get(key);
      if (!obj) return null;
      return new Uint8Array(await obj.arrayBuffer());
    },
    async getRange(key, start, end) {
      const obj = await bucket.get(key, {
        range: { offset: start, length: end - start + 1 },
      });
      if (!obj) return null;
      return new Uint8Array(await obj.arrayBuffer());
    },
    async size(key) {
      const obj = await bucket.head(key);
      return obj?.size ?? null;
    },
    async open(key, range) {
      const obj = await bucket.get(
        key,
        range ? { range: { offset: range.start, length: range.end - range.start + 1 } } : undefined,
      );
      if (!obj) return null;
      return { body: obj.body, size: obj.size };
    },
    async put(key, bytes, mime) {
      await bucket.put(key, bytes, { httpMetadata: { contentType: mime } });
    },
    async delete(key) {
      await bucket.delete(key);
    },
    async deleteMany(keys) {
      if (!keys.length) return;
      await bucket.delete(keys);
    },
  };
}

async function streamToBytes(body: ReadableStream | Uint8Array): Promise<Uint8Array> {
  if (body instanceof Uint8Array) return body;
  return new Uint8Array(await new Response(body).arrayBuffer());
}

export function memoryMediaStore(
  map = new Map<string, { bytes: Uint8Array; mime: string }>(),
): MediaStore & { mimeOf(key: string): string | null } {
  const uploads = new Map<
    string,
    { key: string; mime: string; parts: Map<number, Uint8Array> }
  >();
  let uploadSeq = 1;
  return {
    mimeOf(key) {
      return map.get(key)?.mime ?? null;
    },
    multipart: {
      async create(key, mime) {
        const uploadId = `up-${uploadSeq++}`;
        uploads.set(uploadId, { key, mime, parts: new Map() });
        return uploadId;
      },
      async uploadPart(key, uploadId, partNumber, body) {
        const upload = uploads.get(uploadId);
        if (!upload || upload.key !== key) throw new Error("No such upload");
        upload.parts.set(partNumber, await streamToBytes(body));
        return { partNumber, etag: `etag-${partNumber}` };
      },
      async complete(key, uploadId, parts) {
        const upload = uploads.get(uploadId);
        if (!upload || upload.key !== key) throw new Error("No such upload");
        const chunks = parts.map((p) => {
          const chunk = upload.parts.get(p.partNumber);
          if (!chunk || p.etag !== `etag-${p.partNumber}`) throw new Error("Bad part");
          return chunk;
        });
        const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
        map.set(key, { bytes, mime: upload.mime });
        uploads.delete(uploadId);
        return bytes.length;
      },
      async abort(_key, uploadId) {
        uploads.delete(uploadId);
      },
    },
    async copy(from, to) {
      const found = map.get(from);
      if (!found) return false;
      map.set(to, { bytes: found.bytes.slice(), mime: found.mime });
      return true;
    },
    async get(key) {
      return map.get(key)?.bytes ?? null;
    },
    async getRange(key, start, end) {
      const bytes = map.get(key)?.bytes;
      if (!bytes) return null;
      return bytes.slice(start, end + 1);
    },
    async size(key) {
      return map.get(key)?.bytes.length ?? null;
    },
    async open(key, range) {
      const bytes = map.get(key)?.bytes;
      if (!bytes) return null;
      const slice = range ? bytes.slice(range.start, range.end + 1) : bytes.slice();
      return { body: new Blob([slice]).stream() as ReadableStream<Uint8Array>, size: bytes.length };
    },
    async put(key, bytes, mime) {
      map.set(key, { bytes, mime });
    },
    async delete(key) {
      map.delete(key);
    },
    async deleteMany(keys) {
      for (const key of keys) map.delete(key);
    },
  };
}

export async function serveMediaBytes(
  store: MediaStore,
  key: string,
  request: Request | undefined,
  opts: { mime: string | null | undefined; cacheControl: string },
): Promise<Response> {
  const baseHeaders = {
    "Content-Type": servableMime(opts.mime),
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": opts.cacheControl,
  };
  const range = request?.headers.get("Range");
  if (!range && store.open) {
    const whole = await store.open(key);
    if (!whole) return new Response("Not found", { status: 404 });
    return new Response(whole.body, {
      headers: { ...baseHeaders, "Content-Length": String(whole.size) },
    });
  }
  const total = (await store.size?.(key)) ?? (await store.get(key))?.length ?? null;
  if (total === null) return new Response("Not found", { status: 404 });
  if (!range) {
    const bytes = store.getRange ? await store.getRange(key, 0, total - 1) : await store.get(key);
    if (!bytes) return new Response("Not found", { status: 404 });
    return new Response(bytes as unknown as BodyInit, {
      headers: { ...baseHeaders, "Content-Length": String(bytes.length) },
    });
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m) {
    return new Response("Range unsatisfiable", {
      status: 416,
      headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
    });
  }
  let start: number;
  let end: number;
  if (!m[1] && m[2]) {
    const n = Number(m[2]);
    if (!Number.isInteger(n) || n < 1) {
      return new Response("Range unsatisfiable", {
        status: 416,
        headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
      });
    }
    start = Math.max(0, total - n);
    end = total - 1;
  } else {
    start = m[1] ? Number(m[1]) : 0;
    end = m[2] ? Number(m[2]) : total - 1;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || start >= total) {
    return new Response("Range unsatisfiable", {
      status: 416,
      headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
    });
  }
  const clamped = Math.min(end, total - 1);
  const partHeaders = {
    ...baseHeaders,
    "Content-Range": `bytes ${start}-${clamped}/${total}`,
    "Content-Length": String(clamped - start + 1),
  };
  if (store.open) {
    const part = await store.open(key, { start, end: clamped });
    if (!part) return new Response("Not found", { status: 404 });
    return new Response(part.body, { status: 206, headers: partHeaders });
  }
  const bytes = store.getRange
    ? await store.getRange(key, start, clamped)
    : ((await store.get(key))?.slice(start, clamped + 1) ?? null);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(bytes as unknown as BodyInit, {
    status: 206,
    headers: { ...partHeaders, "Content-Length": String(bytes.length) },
  });
}
