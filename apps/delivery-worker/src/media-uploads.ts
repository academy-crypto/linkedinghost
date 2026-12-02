/**
 * Direct R2 image upload and stateless HMAC-signed multipart video upload routes (up to 300 MiB).
 */

import {
  base64ToBytes,
  bytesToBase64,
  utf8Bytes,
  validateImageUpload,
} from "@ghost/publishers";
import {
  authenticateWorkspaceUser,
  extractBearerToken,
  HttpAuthError,
  isHttpAuthError,
  isWorkspaceAdminRole,
} from "./auth-user.js";
import {
  assertSafeStorageKey,
  hmacSha256Hex,
  signPublicMediaUrl,
  timingSafeEqualStrings,
} from "./media-store.js";

export const UPLOAD_PART_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_UPLOAD_BYTES = 300 * 1024 * 1024;
export const UPLOAD_CLAIM_TTL_MS = 24 * 60 * 60 * 1000;

export interface MediaR2HttpMetadata {
  contentType?: string;
}

export interface MediaR2Object {
  key: string;
  size: number;
  httpMetadata?: MediaR2HttpMetadata;
}

export interface MediaR2ObjectBody extends MediaR2Object {
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface MediaR2UploadedPart {
  partNumber: number;
  etag: string;
}

export interface MediaR2MultipartUpload {
  uploadId: string;
  uploadPart(
    partNumber: number,
    value: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer,
  ): Promise<MediaR2UploadedPart>;
  complete(parts: MediaR2UploadedPart[]): Promise<MediaR2Object>;
  abort(): Promise<void>;
}

export interface MediaR2Bucket {
  get(
    key: string,
    options?: { range?: { offset: number; length: number } },
  ): Promise<MediaR2ObjectBody | null>;
  put(
    key: string,
    value: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string,
    options?: { httpMetadata?: MediaR2HttpMetadata },
  ): Promise<MediaR2Object | null>;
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
    options?: { httpMetadata?: MediaR2HttpMetadata },
  ): Promise<MediaR2MultipartUpload>;
  resumeMultipartUpload(key: string, uploadId: string): MediaR2MultipartUpload;
}

export interface MediaUploadEnv {
  MEDIA?: MediaR2Bucket;
  MEDIA_SIGNING_SECRET?: string;
  INTERNAL_TICK_SECRET?: string;
  MEDIA_PUBLIC_BASE_URL?: string;
  PUBLIC_BASE_URL?: string;
  PUBLIC_APP_URL?: string;
  CORS_ALLOWED_ORIGINS?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface UploadClaim {
  uploadId: string;
  key: string;
  workspaceId: string;
  userId: string;
  mime: string;
  sizeBytes: number;
  partBytes: number;
  exp: number;
}

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error("Invalid base64url");
  }
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return base64ToBytes(b64);
}

function resolveSigningSecret(env: MediaUploadEnv): string {
  return env.MEDIA_SIGNING_SECRET?.trim() || env.INTERNAL_TICK_SECRET?.trim() || "";
}

async function claimSigningSubkey(secret: string): Promise<string> {
  return hmacSha256Hex(secret, "subkey:media-upload-claim:v1");
}

export function partCount(sizeBytes: number, partBytes = UPLOAD_PART_BYTES): number {
  return Math.max(1, Math.ceil(sizeBytes / partBytes));
}

export function expectedPartLength(
  sizeBytes: number,
  partNumber: number,
  partBytes = UPLOAD_PART_BYTES,
): number {
  const total = partCount(sizeBytes, partBytes);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > total) return -1;
  return partNumber < total ? partBytes : sizeBytes - partBytes * (total - 1);
}

export async function signUploadClaim(secret: string, claim: UploadClaim): Promise<string> {
  if (!secret) {
    throw new HttpAuthError(500, "Media signing secret is not configured", "server_misconfigured");
  }
  const payload = bytesToBase64Url(utf8Bytes(JSON.stringify(claim)));
  const sig = await hmacSha256Hex(await claimSigningSubkey(secret), payload);
  return `${payload}.${sig}`;
}

export type VerifyUploadClaimResult =
  | { ok: true; claim: UploadClaim }
  | { ok: false; status: number; error: string };

export async function verifyUploadClaim(
  secret: string,
  token: string,
  nowMs = Date.now(),
): Promise<VerifyUploadClaimResult> {
  if (!secret) {
    return { ok: false, status: 500, error: "Media signing secret is not configured" };
  }
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1 || trimmed.indexOf(".", dotIdx + 1) !== -1) {
    return { ok: false, status: 400, error: "Malformed upload token" };
  }
  const payload = trimmed.slice(0, dotIdx);
  const sig = trimmed.slice(dotIdx + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[0-9a-f]{64}$/i.test(sig)) {
    return { ok: false, status: 403, error: "Invalid upload token signature" };
  }

  const expected = await hmacSha256Hex(await claimSigningSubkey(secret), payload);
  if (!timingSafeEqualStrings(sig.toLowerCase(), expected.toLowerCase())) {
    return { ok: false, status: 403, error: "Invalid upload token signature" };
  }

  let parsed: Partial<UploadClaim>;
  try {
    const decoded = new TextDecoder().decode(base64UrlToBytes(payload));
    parsed = JSON.parse(decoded) as Partial<UploadClaim>;
  } catch {
    return { ok: false, status: 400, error: "Malformed upload claim payload" };
  }

  if (
    typeof parsed.uploadId !== "string" ||
    !parsed.uploadId ||
    typeof parsed.key !== "string" ||
    !parsed.key ||
    typeof parsed.workspaceId !== "string" ||
    !parsed.workspaceId ||
    typeof parsed.userId !== "string" ||
    !parsed.userId ||
    typeof parsed.mime !== "string" ||
    !parsed.mime ||
    typeof parsed.sizeBytes !== "number" ||
    !Number.isInteger(parsed.sizeBytes) ||
    parsed.sizeBytes <= 0 ||
    parsed.sizeBytes > MAX_VIDEO_UPLOAD_BYTES ||
    typeof parsed.partBytes !== "number" ||
    !Number.isInteger(parsed.partBytes) ||
    parsed.partBytes <= 0 ||
    typeof parsed.exp !== "number" ||
    !Number.isFinite(parsed.exp)
  ) {
    return { ok: false, status: 400, error: "Invalid upload claim fields" };
  }

  try {
    assertSafeStorageKey(parsed.key);
  } catch {
    return { ok: false, status: 400, error: "Unsafe storage key in upload claim" };
  }

  if (parsed.exp <= nowMs) {
    return { ok: false, status: 403, error: "Upload token expired" };
  }

  return {
    ok: true,
    claim: {
      uploadId: parsed.uploadId,
      key: parsed.key,
      workspaceId: parsed.workspaceId,
      userId: parsed.userId,
      mime: parsed.mime,
      sizeBytes: parsed.sizeBytes,
      partBytes: parsed.partBytes,
      exp: parsed.exp,
    },
  };
}

function sanitizeFilename(rawName: string | undefined, fallbackExt: string): string {
  const leaf = (rawName ?? "").split(/[/\\]/).pop() ?? "";
  const cleaned = leaf
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[^a-zA-Z0-9]+/, "")
    .replace(/-+/g, "-");
  const base = cleaned || `upload.${fallbackExt}`;
  return base.slice(0, 80);
}

function buildWorkspaceMediaKey(workspaceId: string, filename: string, fallbackExt: string): string {
  if (!SAFE_SEGMENT_RE.test(workspaceId)) {
    throw new HttpAuthError(400, "Invalid workspaceId for media storage key", "invalid_workspace");
  }
  const safeName = sanitizeFilename(filename, fallbackExt);
  const key = `workspaces/${workspaceId}/media/${crypto.randomUUID()}-${safeName}`;
  return assertSafeStorageKey(key);
}

function extFromMime(mime: string): string {
  switch (mime) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/jpeg":
    default:
      return "jpg";
  }
}

async function buildUploadedMediaUrl(
  env: MediaUploadEnv,
  requestUrl: URL,
  storageKey: string,
  nowMs: number,
): Promise<string> {
  const cdn = env.MEDIA_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (cdn) {
    return `${cdn}/${encodeURIComponent(storageKey)}`;
  }
  const baseUrl = (env.PUBLIC_BASE_URL?.trim() || requestUrl.origin).replace(/\/+$/, "");
  const secret = resolveSigningSecret(env);
  if (secret) {
    return signPublicMediaUrl(secret, baseUrl, storageKey, nowMs);
  }
  return `${baseUrl}/media/public/${encodeURIComponent(storageKey)}`;
}

function requireMediaBucket(env: MediaUploadEnv): MediaR2Bucket {
  if (!env.MEDIA) {
    throw new HttpAuthError(503, "R2 MEDIA binding is not configured", "storage_unavailable");
  }
  return env.MEDIA;
}

function requireBearerHeader(request: Request): void {
  if (!extractBearerToken(request)) {
    throw new HttpAuthError(401, "Missing or invalid Authorization bearer token");
  }
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new HttpAuthError(400, "Invalid JSON request body", "invalid_json");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpAuthError(400, "JSON body must be an object", "invalid_json");
  }
  return parsed as Record<string, unknown>;
}

function positiveOptionalNumber(val: unknown): number | null {
  if (val === undefined || val === null) return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function verifyClaimAndWorkspace(
  request: Request,
  env: MediaUploadEnv,
  token: string,
  nowMs: number,
): Promise<{ claim: UploadClaim; userId: string; workspaceId: string }> {
  const secret = resolveSigningSecret(env);
  const verified = await verifyUploadClaim(secret, token, nowMs);
  if (!verified.ok) {
    throw new HttpAuthError(verified.status, verified.error, "invalid_upload_token");
  }

  const auth = await authenticateWorkspaceUser(request, env, verified.claim.workspaceId);
  if (auth.workspaceId !== verified.claim.workspaceId || auth.userId !== verified.claim.userId) {
    throw new HttpAuthError(403, "Upload token does not belong to this user or workspace");
  }

  return { claim: verified.claim, userId: auth.userId, workspaceId: auth.workspaceId };
}

function methodNotAllowed(allow: string): Response {
  return Response.json(
    { error: "Method not allowed" },
    { status: 405, headers: { Allow: allow } },
  );
}

async function handleDirectImageUpload(
  request: Request,
  env: MediaUploadEnv,
  url: URL,
  nowMs: number,
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST");
  requireBearerHeader(request);

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "Expected multipart/form-data" }, { status: 400 });
  }

  const rawWorkspaceId = formData.get("workspaceId");
  const explicitWorkspaceId = typeof rawWorkspaceId === "string" ? rawWorkspaceId : undefined;
  const auth = await authenticateWorkspaceUser(request, env, explicitWorkspaceId);

  const kindRaw = formData.get("kind");
  const kind = typeof kindRaw === "string" && kindRaw.trim() ? kindRaw.trim().toLowerCase() : "image";
  if (kind !== "image" && kind !== "cover") {
    return Response.json(
      { error: "Direct upload supports only image or cover kinds; use multipart for video" },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  if (
    !file ||
    typeof file !== "object" ||
    typeof (file as Blob).arrayBuffer !== "function" ||
    typeof (file as Blob).size !== "number"
  ) {
    return Response.json({ error: "Missing file field" }, { status: 400 });
  }

  const blob = file as Blob & { name?: string };
  if (blob.size <= 0) {
    return Response.json({ error: "Empty file" }, { status: 400 });
  }
  if (blob.size > MAX_IMAGE_UPLOAD_BYTES) {
    return Response.json({ error: "Image exceeds 10 MiB limit" }, { status: 413 });
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.byteLength <= 0) {
    return Response.json({ error: "Empty file" }, { status: 400 });
  }
  if (bytes.byteLength > MAX_IMAGE_UPLOAD_BYTES) {
    return Response.json({ error: "Image exceeds 10 MiB limit" }, { status: 413 });
  }

  const validation = validateImageUpload({
    mime: blob.type || "",
    size: bytes.byteLength,
    maxBytes: MAX_IMAGE_UPLOAD_BYTES,
    bytes,
  });
  if (!validation.ok) {
    return Response.json({ error: validation.message }, { status: 400 });
  }

  const bucket = requireMediaBucket(env);
  const storageKey = buildWorkspaceMediaKey(
    auth.workspaceId,
    blob.name || `${kind}.${extFromMime(validation.mime)}`,
    extFromMime(validation.mime),
  );

  await bucket.put(storageKey, bytes, { httpMetadata: { contentType: validation.mime } });
  const mediaUrl = await buildUploadedMediaUrl(env, url, storageKey, nowMs);

  return Response.json({
    storageProvider: "r2",
    storageKey,
    url: mediaUrl,
    mime: validation.mime,
    sizeBytes: bytes.byteLength,
  });
}

async function handleMultipartStart(
  request: Request,
  env: MediaUploadEnv,
  nowMs: number,
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST");
  requireBearerHeader(request);

  const body = await readJsonBody(request);
  const explicitWorkspaceId =
    typeof body.workspaceId === "string" ? body.workspaceId : undefined;
  const auth = await authenticateWorkspaceUser(request, env, explicitWorkspaceId);

  const filename = typeof body.filename === "string" ? body.filename.trim() : "";
  if (!filename) {
    return Response.json({ error: "filename is required" }, { status: 400 });
  }

  const rawMime = typeof body.mime === "string" ? body.mime : "";
  const normalizedMime = rawMime.toLowerCase().split(";")[0]?.trim() ?? "";
  if (normalizedMime !== "video/mp4") {
    return Response.json(
      { error: `Unsupported video type: ${rawMime || "unknown"} (use video/mp4)` },
      { status: 400 },
    );
  }

  const sizeBytes = Number(body.sizeBytes);
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) {
    return Response.json({ error: "sizeBytes must be a positive integer" }, { status: 400 });
  }
  if (sizeBytes > MAX_VIDEO_UPLOAD_BYTES) {
    return Response.json({ error: "Video exceeds 300 MiB limit" }, { status: 413 });
  }

  const secret = resolveSigningSecret(env);
  if (!secret) {
    return Response.json({ error: "Media signing secret is not configured" }, { status: 500 });
  }

  const bucket = requireMediaBucket(env);
  const key = buildWorkspaceMediaKey(auth.workspaceId, filename, "mp4");
  const upload = await bucket.createMultipartUpload(key, {
    httpMetadata: { contentType: "video/mp4" },
  });

  const claim: UploadClaim = {
    uploadId: upload.uploadId,
    key,
    workspaceId: auth.workspaceId,
    userId: auth.userId,
    mime: "video/mp4",
    sizeBytes,
    partBytes: UPLOAD_PART_BYTES,
    exp: nowMs + UPLOAD_CLAIM_TTL_MS,
  };

  const token = await signUploadClaim(secret, claim);
  return Response.json({
    token,
    uploadId: upload.uploadId,
    key,
    partBytes: UPLOAD_PART_BYTES,
    partCount: partCount(sizeBytes, UPLOAD_PART_BYTES),
  });
}

async function handleMultipartStatus(
  request: Request,
  env: MediaUploadEnv,
  url: URL,
  nowMs: number,
): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET");
  requireBearerHeader(request);

  const token = url.searchParams.get("token")?.trim() ?? "";
  if (!token) {
    return Response.json({ error: "token query parameter is required" }, { status: 400 });
  }

  const { claim } = await verifyClaimAndWorkspace(request, env, token, nowMs);
  return Response.json({
    key: claim.key,
    uploadId: claim.uploadId,
    mime: claim.mime,
    sizeBytes: claim.sizeBytes,
    partBytes: claim.partBytes,
    partCount: partCount(claim.sizeBytes, claim.partBytes),
    exp: claim.exp,
  });
}

async function handleMultipartPart(
  request: Request,
  env: MediaUploadEnv,
  url: URL,
  nowMs: number,
): Promise<Response> {
  if (request.method !== "PUT") return methodNotAllowed("PUT");
  requireBearerHeader(request);

  const token = url.searchParams.get("token")?.trim() ?? "";
  if (!token) {
    return Response.json({ error: "token query parameter is required" }, { status: 400 });
  }

  const partNumberRaw = url.searchParams.get("partNumber");
  const partNumber = Number(partNumberRaw);
  if (!partNumberRaw || !Number.isInteger(partNumber) || partNumber < 1) {
    return Response.json({ error: "partNumber must be a positive integer" }, { status: 400 });
  }

  const { claim } = await verifyClaimAndWorkspace(request, env, token, nowMs);
  const expectedLen = expectedPartLength(claim.sizeBytes, partNumber, claim.partBytes);
  if (expectedLen <= 0) {
    return Response.json({ error: `partNumber ${partNumber} is out of range` }, { status: 400 });
  }

  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader !== null) {
    const declaredLen = Number(contentLengthHeader);
    if (Number.isFinite(declaredLen) && declaredLen !== expectedLen) {
      return Response.json(
        { error: `Expected part length ${expectedLen}, got ${declaredLen}` },
        { status: 400 },
      );
    }
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength !== expectedLen) {
    return Response.json(
      { error: `Expected part length ${expectedLen}, got ${bytes.byteLength}` },
      { status: 400 },
    );
  }

  const bucket = requireMediaBucket(env);
  const uploaded = await bucket.resumeMultipartUpload(claim.key, claim.uploadId).uploadPart(
    partNumber,
    bytes,
  );

  return Response.json({
    partNumber: uploaded.partNumber,
    etag: uploaded.etag,
  });
}

function decodeBase64Image(raw: string, explicitMime?: unknown): { bytes: Uint8Array; mime: string } {
  let b64 = raw.trim();
  let mime = typeof explicitMime === "string" ? explicitMime.trim() : "image/jpeg";
  const dataUrlMatch = /^data:([^;]+);base64,(.+)$/i.exec(b64);
  if (dataUrlMatch) {
    if (!explicitMime && dataUrlMatch[1]) {
      mime = dataUrlMatch[1].trim();
    }
    b64 = dataUrlMatch[2] ?? "";
  }
  const bytes = base64ToBytes(b64);
  return { bytes, mime };
}

async function handleMultipartComplete(
  request: Request,
  env: MediaUploadEnv,
  url: URL,
  nowMs: number,
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST");
  requireBearerHeader(request);

  const body = await readJsonBody(request);
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) {
    return Response.json({ error: "token is required" }, { status: 400 });
  }

  const { claim, workspaceId } = await verifyClaimAndWorkspace(request, env, token, nowMs);
  const totalParts = partCount(claim.sizeBytes, claim.partBytes);

  if (!Array.isArray(body.parts) || body.parts.length !== totalParts) {
    return Response.json(
      { error: `Expected ${totalParts} uploaded parts` },
      { status: 400 },
    );
  }

  const seen = new Set<number>();
  const normalizedParts: MediaR2UploadedPart[] = [];
  for (const item of body.parts) {
    if (!item || typeof item !== "object") {
      return Response.json({ error: "Invalid part descriptor" }, { status: 400 });
    }
    const p = item as { partNumber?: unknown; etag?: unknown };
    const num = Number(p.partNumber);
    const etag = typeof p.etag === "string" ? p.etag.trim() : "";
    if (!Number.isInteger(num) || num < 1 || num > totalParts || !etag || seen.has(num)) {
      return Response.json({ error: "Invalid or duplicate part descriptor" }, { status: 400 });
    }
    seen.add(num);
    normalizedParts.push({ partNumber: num, etag });
  }

  normalizedParts.sort((a, b) => a.partNumber - b.partNumber);

  const bucket = requireMediaBucket(env);
  const completed = await bucket
    .resumeMultipartUpload(claim.key, claim.uploadId)
    .complete(normalizedParts);

  if (Number.isFinite(completed.size) && completed.size !== claim.sizeBytes) {
    await bucket.delete(claim.key).catch(() => {});
    return Response.json(
      {
        error: `Completed object size ${completed.size} does not match expected ${claim.sizeBytes}`,
      },
      { status: 400 },
    );
  }

  let coverStorageKey: string | null = null;
  if (typeof body.coverBase64 === "string" && body.coverBase64.trim().length > 0) {
    let decoded: { bytes: Uint8Array; mime: string };
    try {
      decoded = decodeBase64Image(body.coverBase64, body.coverMime);
    } catch {
      return Response.json({ error: "Invalid coverBase64 encoding" }, { status: 400 });
    }

    if (decoded.bytes.byteLength > MAX_IMAGE_UPLOAD_BYTES) {
      return Response.json({ error: "Cover image exceeds 10 MiB limit" }, { status: 413 });
    }

    const coverCheck = validateImageUpload({
      mime: decoded.mime,
      size: decoded.bytes.byteLength,
      maxBytes: MAX_IMAGE_UPLOAD_BYTES,
      bytes: decoded.bytes,
    });
    if (!coverCheck.ok) {
      return Response.json({ error: coverCheck.message }, { status: 400 });
    }

    coverStorageKey = buildWorkspaceMediaKey(
      workspaceId,
      `cover.${extFromMime(coverCheck.mime)}`,
      extFromMime(coverCheck.mime),
    );
    await bucket.put(coverStorageKey, decoded.bytes, {
      httpMetadata: { contentType: coverCheck.mime },
    });
  }

  const mediaUrl = await buildUploadedMediaUrl(env, url, claim.key, nowMs);

  return Response.json({
    storageProvider: "r2",
    storageKey: claim.key,
    url: mediaUrl,
    coverStorageKey,
    mime: claim.mime,
    sizeBytes: claim.sizeBytes,
    width: positiveOptionalNumber(body.width),
    height: positiveOptionalNumber(body.height),
    durationSeconds: positiveOptionalNumber(body.durationSeconds),
  });
}

async function handleMultipartAbort(
  request: Request,
  env: MediaUploadEnv,
  nowMs: number,
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST");
  requireBearerHeader(request);

  const body = await readJsonBody(request);
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) {
    return Response.json({ error: "token is required" }, { status: 400 });
  }

  const { claim } = await verifyClaimAndWorkspace(request, env, token, nowMs);
  const bucket = requireMediaBucket(env);
  await bucket.resumeMultipartUpload(claim.key, claim.uploadId).abort();

  return Response.json({
    ok: true,
    key: claim.key,
    uploadId: claim.uploadId,
  });
}

async function handleMediaDelete(
  request: Request,
  env: MediaUploadEnv,
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST");
  requireBearerHeader(request);

  const body = await readJsonBody(request);
  const explicitWorkspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : undefined;
  const rawKey = typeof body.key === "string" ? body.key.trim() : "";
  const rawCoverKey = typeof body.coverStorageKey === "string" ? body.coverStorageKey.trim() : "";
  if (!rawKey) {
    return Response.json({ error: "key is required" }, { status: 400 });
  }

  const key = assertSafeStorageKey(rawKey);
  const coverKey = rawCoverKey ? assertSafeStorageKey(rawCoverKey) : null;

  const auth = await authenticateWorkspaceUser(request, env, explicitWorkspaceId);
  if (!isWorkspaceAdminRole(auth.role)) {
    throw new HttpAuthError(
      403,
      "Apenas proprietários ou administradores podem eliminar ficheiros.",
      "forbidden",
    );
  }

  const expectedPrefix = `workspaces/${auth.workspaceId}/`;
  if (!key.startsWith(expectedPrefix) || (coverKey && !coverKey.startsWith(expectedPrefix))) {
    throw new HttpAuthError(403, "Acesso negado a este ficheiro.", "forbidden");
  }

  const bucket = requireMediaBucket(env);
  const keysToDelete = coverKey ? [key, coverKey] : [key];
  await bucket.delete(keysToDelete);

  return Response.json({
    ok: true,
    deleted: keysToDelete,
  });
}

async function handleWorkspaceMediaDelete(
  request: Request,
  env: MediaUploadEnv,
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST");
  requireBearerHeader(request);

  const body = await readJsonBody(request);
  const explicitWorkspaceId =
    typeof body.workspaceId === "string" ? body.workspaceId.trim() : undefined;
  const auth = await authenticateWorkspaceUser(request, env, explicitWorkspaceId);
  if (auth.role !== "owner") {
    throw new HttpAuthError(
      403,
      "Apenas o proprietário pode eliminar todos os ficheiros deste workspace.",
      "forbidden",
    );
  }

  const bucket = requireMediaBucket(env);
  if (!bucket.list) {
    return Response.json({ ok: true, deletedCount: 0 });
  }

  const prefix = `workspaces/${auth.workspaceId}/`;
  let cursor: string | undefined;
  let deletedCount = 0;

  do {
    const page = await bucket.list({ prefix, cursor, limit: 500 });
    const keys = page.objects
      .map((obj) => obj.key)
      .filter((key) => key.startsWith(prefix));
    if (keys.length > 0) {
      await bucket.delete(keys);
      deletedCount += keys.length;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  return Response.json({ ok: true, deletedCount });
}

async function handleMediaSign(
  request: Request,
  env: MediaUploadEnv,
  url: URL,
  nowMs: number,
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST");
  requireBearerHeader(request);

  const body = await readJsonBody(request);
  const explicitWorkspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : undefined;
  const auth = await authenticateWorkspaceUser(request, env, explicitWorkspaceId);

  if (!Array.isArray(body.keys)) {
    return Response.json({ error: "keys array is required" }, { status: 400 });
  }

  const expectedPrefix = `workspaces/${auth.workspaceId}/`;
  const uniqueKeys = Array.from(
    new Set(
      body.keys
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim()),
    ),
  ).slice(0, 50);

  const urls: Record<string, string> = {};
  for (const rawKey of uniqueKeys) {
    const key = assertSafeStorageKey(rawKey);
    if (!key.startsWith(expectedPrefix)) {
      throw new HttpAuthError(403, "Acesso negado a um ou mais ficheiros.", "forbidden");
    }
    urls[key] = await buildUploadedMediaUrl(env, url, key, nowMs);
  }

  return Response.json({ urls });
}

export async function handleMediaUploadRoute(
  request: Request,
  env: MediaUploadEnv,
  url: URL,
): Promise<Response | null> {
  const path = url.pathname;
  if (!path.startsWith("/api/media/")) return null;

  const nowMs = env.now?.() ?? Date.now();

  try {
    switch (path) {
      case "/api/media/upload":
        return await handleDirectImageUpload(request, env, url, nowMs);
      case "/api/media/delete":
        return await handleMediaDelete(request, env);
      case "/api/media/delete-workspace":
        return await handleWorkspaceMediaDelete(request, env);
      case "/api/media/sign":
        return await handleMediaSign(request, env, url, nowMs);
      case "/api/media/multipart/start":
        return await handleMultipartStart(request, env, nowMs);
      case "/api/media/multipart/status":
        return await handleMultipartStatus(request, env, url, nowMs);
      case "/api/media/multipart/part":
        return await handleMultipartPart(request, env, url, nowMs);
      case "/api/media/multipart/complete":
        return await handleMultipartComplete(request, env, url, nowMs);
      case "/api/media/multipart/abort":
        return await handleMultipartAbort(request, env, nowMs);
      default:
        return null;
    }
  } catch (err) {
    if (isHttpAuthError(err)) {
      return Response.json({ error: err.message, code: err.code }, { status: err.status });
    }
    const message = err instanceof Error ? err.message : "Media upload request failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
