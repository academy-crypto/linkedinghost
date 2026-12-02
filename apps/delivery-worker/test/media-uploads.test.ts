import { describe, expect, it } from "vitest";
import { bytesToBase64 } from "@ghost/publishers";
import {
  authenticateWorkspaceUser,
  corsHeadersForRequest,
  handleCorsPreflight,
  HttpAuthError,
  withCors,
} from "../src/auth-user.js";
import {
  handleMediaUploadRoute,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_BYTES,
  signUploadClaim,
  UPLOAD_PART_BYTES,
  verifyUploadClaim,
  type MediaR2Bucket,
  type MediaR2Object,
  type MediaR2ObjectBody,
  type MediaR2UploadedPart,
  type MediaUploadEnv,
} from "../src/media-uploads.js";

function createMockR2(): {
  bucket: MediaR2Bucket;
  objects: Map<string, { bytes: Uint8Array; contentType?: string }>;
  activeUploads: Map<string, { key: string; contentType?: string; parts: Map<number, Uint8Array> }>;
  abortedUploadIds: string[];
} {
  const objects = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const activeUploads = new Map<
    string,
    { key: string; contentType?: string; parts: Map<number, Uint8Array> }
  >();
  const abortedUploadIds: string[] = [];
  let seq = 1;

  const toBytes = async (
    value: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string,
  ): Promise<Uint8Array> => {
    if (value instanceof Uint8Array) return value.slice();
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (typeof value === "string") return new TextEncoder().encode(value);
    return new Uint8Array(await new Response(value).arrayBuffer());
  };

  const bucket: MediaR2Bucket = {
    async get(key, options) {
      const entry = objects.get(key);
      if (!entry) return null;
      const slice = options?.range
        ? entry.bytes.slice(options.range.offset, options.range.offset + options.range.length)
        : entry.bytes.slice();
      const body: MediaR2ObjectBody = {
        key,
        size: entry.bytes.length,
        httpMetadata: { contentType: entry.contentType },
        body: new Blob([slice]).stream() as ReadableStream<Uint8Array>,
        async arrayBuffer() {
          return slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
        },
      };
      return body;
    },
    async put(key, value, options) {
      const bytes = await toBytes(value);
      objects.set(key, { bytes, contentType: options?.httpMetadata?.contentType });
      const obj: MediaR2Object = {
        key,
        size: bytes.length,
        httpMetadata: options?.httpMetadata,
      };
      return obj;
    },
    async delete(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) objects.delete(k);
    },
    async list(options) {
      const prefix = options?.prefix ?? "";
      const matched = [...objects.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((key) => ({ key }));
      return { objects: matched, truncated: false };
    },
    async createMultipartUpload(key, options) {
      const uploadId = `r2-up-${seq++}`;
      activeUploads.set(uploadId, {
        key,
        contentType: options?.httpMetadata?.contentType,
        parts: new Map(),
      });
      return this.resumeMultipartUpload(key, uploadId);
    },
    resumeMultipartUpload(key, uploadId) {
      return {
        uploadId,
        async uploadPart(partNumber, value) {
          const upload = activeUploads.get(uploadId);
          if (!upload || upload.key !== key) throw new Error("Upload not found");
          const bytes = await toBytes(value);
          upload.parts.set(partNumber, bytes);
          const part: MediaR2UploadedPart = { partNumber, etag: `etag-${partNumber}` };
          return part;
        },
        async complete(parts) {
          const upload = activeUploads.get(uploadId);
          if (!upload || upload.key !== key) throw new Error("Upload not found");
          const chunks = parts.map((p) => {
            const chunk = upload.parts.get(p.partNumber);
            if (!chunk || p.etag !== `etag-${p.partNumber}`) {
              throw new Error(`Missing or invalid part ${p.partNumber}`);
            }
            return chunk;
          });
          const total = chunks.reduce((sum, c) => sum + c.length, 0);
          const combined = new Uint8Array(total);
          let offset = 0;
          for (const chunk of chunks) {
            combined.set(chunk, offset);
            offset += chunk.length;
          }
          objects.set(key, { bytes: combined, contentType: upload.contentType });
          activeUploads.delete(uploadId);
          return {
            key,
            size: combined.length,
            httpMetadata: { contentType: upload.contentType },
          };
        },
        async abort() {
          activeUploads.delete(uploadId);
          abortedUploadIds.push(uploadId);
        },
      };
    },
  };

  return { bucket, objects, activeUploads, abortedUploadIds };
}

function createMockSupabaseFetch(opts?: {
  usersByToken?: Record<string, string>;
  memberships?: Array<{ user_id: string; workspace_id: string; role: string }>;
}): typeof fetch {
  const usersByToken = opts?.usersByToken ?? {
    "jwt-user-1": "user-1",
    "jwt-user-2": "user-2",
  };
  const memberships = opts?.memberships ?? [
    { user_id: "user-1", workspace_id: "ws-1", role: "owner" },
    { user_id: "user-1", workspace_id: "ws-2", role: "member" },
  ];

  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    const headers = new Headers(init?.headers);

    if (url.pathname === "/auth/v1/user") {
      if (headers.get("apikey") !== "srv-key-secret") {
        return Response.json({ error: "Missing apikey" }, { status: 401 });
      }
      const auth = headers.get("Authorization") ?? "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      const userId = usersByToken[token];
      if (!userId) {
        return Response.json({ error: "Invalid JWT" }, { status: 401 });
      }
      return Response.json({ id: userId });
    }

    if (url.pathname === "/rest/v1/workspace_members") {
      if (headers.get("Authorization") !== "Bearer srv-key-secret") {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      const userFilter = url.searchParams.get("user_id") ?? "";
      const wsFilter = url.searchParams.get("workspace_id") ?? "";
      const targetUserId = userFilter.startsWith("eq.") ? userFilter.slice(3) : "";
      const targetWsId = wsFilter.startsWith("eq.") ? wsFilter.slice(3) : "";

      const matched = memberships.filter(
        (m) => m.user_id === targetUserId && (!targetWsId || m.workspace_id === targetWsId),
      );
      return Response.json(
        matched.slice(0, 1).map((m) => ({ workspace_id: m.workspace_id, role: m.role })),
      );
    }

    return new Response("Not found", { status: 404 });
  }) as typeof fetch;
}

function pngBytes(size = 16): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(Math.max(16, size));
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return out;
}

function jpegBytes(size = 16): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(Math.max(16, size));
  out.set([0xff, 0xd8, 0xff, 0xe0]);
  return out;
}

describe("auth-user & CORS helpers", () => {
  const baseEnv = {
    SUPABASE_URL: "https://proj.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "srv-key-secret",
    fetchImpl: createMockSupabaseFetch(),
  };

  it("rejects missing or invalid JWT with 401", async () => {
    await expect(
      authenticateWorkspaceUser(new Request("https://worker.example/api/media/upload"), baseEnv),
    ).rejects.toMatchObject({ status: 401 });

    await expect(
      authenticateWorkspaceUser(
        new Request("https://worker.example/api/media/upload", {
          headers: { Authorization: "Bearer bad-jwt" },
        }),
        baseEnv,
      ),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("rejects non-member workspace and users with no workspace with 403", async () => {
    await expect(
      authenticateWorkspaceUser(
        new Request("https://worker.example/api/media/upload?workspaceId=ws-forbidden", {
          headers: { Authorization: "Bearer jwt-user-1" },
        }),
        baseEnv,
      ),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      authenticateWorkspaceUser(
        new Request("https://worker.example/api/media/upload", {
          headers: { Authorization: "Bearer jwt-user-2" },
        }),
        baseEnv,
      ),
    ).rejects.toBeInstanceOf(HttpAuthError);
  });

  it("resolves explicit, query, header, or default workspace membership", async () => {
    const defaultWs = await authenticateWorkspaceUser(
      new Request("https://worker.example/api/media/upload", {
        headers: { Authorization: "Bearer jwt-user-1" },
      }),
      baseEnv,
    );
    expect(defaultWs).toEqual({ userId: "user-1", workspaceId: "ws-1", role: "owner" });

    const secondWs = await authenticateWorkspaceUser(
      new Request("https://worker.example/api/media/upload", {
        headers: { Authorization: "Bearer jwt-user-1", "X-Workspace-Id": "ws-2" },
      }),
      baseEnv,
    );
    expect(secondWs).toEqual({ userId: "user-1", workspaceId: "ws-2", role: "member" });
  });

  it("builds CORS headers, wraps responses, and handles OPTIONS preflight", () => {
    const req = new Request("https://worker.example/api/media/upload", {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:1420" },
    });

    const preflight = handleCorsPreflight(req, {
      CORS_ALLOWED_ORIGINS: "http://localhost:1420,https://app.ghost.dev",
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:1420");
    expect(preflight.headers.get("Access-Control-Allow-Methods")).toBe(
      "GET, POST, PUT, DELETE, OPTIONS",
    );
    expect(preflight.headers.get("Access-Control-Allow-Headers")).toBe(
      "Authorization, Content-Type",
    );

    const blocked = corsHeadersForRequest(
      new Request("https://worker.example/api/media/upload", {
        headers: { Origin: "https://evil.example" },
      }),
      { CORS_ALLOWED_ORIGINS: "http://localhost:1420" },
    );
    expect(blocked["Access-Control-Allow-Origin"]).toBeUndefined();

    const wrapped = withCors(Response.json({ ok: true }, { status: 201 }), req, {});
    expect(wrapped.status).toBe(201);
    expect(wrapped.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:1420");
  });
});

describe("media-uploads R2 direct & multipart", () => {
  const nowMs = 1_700_000_000_000;

  function makeEnv(r2: MediaR2Bucket, overrides: Partial<MediaUploadEnv> = {}): MediaUploadEnv {
    return {
      MEDIA: r2,
      MEDIA_SIGNING_SECRET: "media-upload-signing-secret-123456",
      PUBLIC_BASE_URL: "https://worker.example",
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "srv-key-secret",
      fetchImpl: createMockSupabaseFetch(),
      now: () => nowMs,
      ...overrides,
    };
  }

  it("returns null for non-media routes and enforces 401/403 on media routes", async () => {
    const r2 = createMockR2();
    const env = makeEnv(r2.bucket);

    const unrelated = await handleMediaUploadRoute(
      new Request("https://worker.example/api/connections"),
      env,
      new URL("https://worker.example/api/connections"),
    );
    expect(unrelated).toBeNull();

    const unauth = await handleMediaUploadRoute(
      new Request("https://worker.example/api/media/multipart/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: "clip.mp4", mime: "video/mp4", sizeBytes: 1024 }),
      }),
      env,
      new URL("https://worker.example/api/media/multipart/start"),
    );
    expect(unauth?.status).toBe(401);

    const forbidden = await handleMediaUploadRoute(
      new Request("https://worker.example/api/media/multipart/start", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          workspaceId: "ws-other",
          filename: "clip.mp4",
          mime: "video/mp4",
          sizeBytes: 1024,
        }),
      }),
      env,
      new URL("https://worker.example/api/media/multipart/start"),
    );
    expect(forbidden?.status).toBe(403);
  });

  it("uploads direct images up to 10 MiB and rejects oversized or invalid files", async () => {
    const r2 = createMockR2();
    const env = makeEnv(r2.bucket);

    const imgBytes = pngBytes(64);
    const form = new FormData();
    form.set("workspaceId", "ws-2");
    form.set("kind", "image");
    form.set("file", new File([imgBytes], "My Photo!.png", { type: "image/png" }));

    const url = new URL("https://worker.example/api/media/upload");
    const res = await handleMediaUploadRoute(
      new Request(url, {
        method: "POST",
        headers: { Authorization: "Bearer jwt-user-1" },
        body: form,
      }),
      env,
      url,
    );
    expect(res?.status).toBe(200);
    const payload = (await res!.json()) as {
      storageProvider: string;
      storageKey: string;
      url: string;
      mime: string;
      sizeBytes: number;
    };
    expect(payload.storageProvider).toBe("r2");
    expect(payload.storageKey).toMatch(/^workspaces\/ws-2\/media\/[0-9a-f-]+-My-Photo-.png$/);
    expect(payload.url).toContain("https://worker.example/media/public/");
    expect(payload.mime).toBe("image/png");
    expect(payload.sizeBytes).toBe(64);
    expect(r2.objects.get(payload.storageKey)?.bytes).toEqual(imgBytes);

    // Reject > 10 MiB image
    const tooBigForm = new FormData();
    tooBigForm.set(
      "file",
      new File([pngBytes(MAX_IMAGE_UPLOAD_BYTES + 1)], "huge.png", { type: "image/png" }),
    );
    const tooBigRes = await handleMediaUploadRoute(
      new Request(url, {
        method: "POST",
        headers: { Authorization: "Bearer jwt-user-1" },
        body: tooBigForm,
      }),
      env,
      url,
    );
    expect(tooBigRes?.status).toBe(413);

    // Reject spoofed/non-image bytes
    const spoofForm = new FormData();
    spoofForm.set(
      "file",
      new File([new TextEncoder().encode("<script>alert(1)</script>")], "evil.png", {
        type: "image/png",
      }),
    );
    const spoofRes = await handleMediaUploadRoute(
      new Request(url, {
        method: "POST",
        headers: { Authorization: "Bearer jwt-user-1" },
        body: spoofForm,
      }),
      env,
      url,
    );
    expect(spoofRes?.status).toBe(400);
  });

  it("completes full multipart lifecycle (start -> status -> part 1..N -> complete + cover)", async () => {
    const r2 = createMockR2();
    const env = makeEnv(r2.bucket);

    const part1Size = UPLOAD_PART_BYTES;
    const part2Size = 128 * 1024;
    const totalSize = part1Size + part2Size;

    const part1Bytes = new Uint8Array(part1Size);
    part1Bytes.fill(0xaa);
    const part2Bytes = new Uint8Array(part2Size);
    part2Bytes.fill(0xbb);

    // 1. Start
    const startUrl = new URL("https://worker.example/api/media/multipart/start");
    const startRes = await handleMediaUploadRoute(
      new Request(startUrl, {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          workspaceId: "ws-1",
          filename: "demo-clip.mp4",
          mime: "video/mp4",
          sizeBytes: totalSize,
          width: 1920,
          height: 1080,
          durationSeconds: 32.5,
        }),
      }),
      env,
      startUrl,
    );
    expect(startRes?.status).toBe(200);
    const startData = (await startRes!.json()) as {
      token: string;
      uploadId: string;
      key: string;
      partBytes: number;
      partCount: number;
    };
    expect(startData.partBytes).toBe(UPLOAD_PART_BYTES);
    expect(startData.partCount).toBe(2);
    expect(startData.key).toMatch(/^workspaces\/ws-1\/media\/[0-9a-f-]+-demo-clip.mp4$/);

    // 2. Status (park & resume verification)
    const statusUrl = new URL(
      `https://worker.example/api/media/multipart/status?token=${encodeURIComponent(startData.token)}`,
    );
    const statusRes = await handleMediaUploadRoute(
      new Request(statusUrl, {
        method: "GET",
        headers: { Authorization: "Bearer jwt-user-1" },
      }),
      env,
      statusUrl,
    );
    expect(statusRes?.status).toBe(200);
    expect(await statusRes!.json()).toMatchObject({
      key: startData.key,
      uploadId: startData.uploadId,
      mime: "video/mp4",
      sizeBytes: totalSize,
      partBytes: UPLOAD_PART_BYTES,
      partCount: 2,
    });

    // 3. Upload parts 1 and 2
    const p1Url = new URL(
      `https://worker.example/api/media/multipart/part?token=${encodeURIComponent(startData.token)}&partNumber=1`,
    );
    const p1Res = await handleMediaUploadRoute(
      new Request(p1Url, {
        method: "PUT",
        headers: { Authorization: "Bearer jwt-user-1" },
        body: part1Bytes,
      }),
      env,
      p1Url,
    );
    expect(p1Res?.status).toBe(200);
    const p1 = (await p1Res!.json()) as { partNumber: number; etag: string };

    const p2Url = new URL(
      `https://worker.example/api/media/multipart/part?token=${encodeURIComponent(startData.token)}&partNumber=2`,
    );
    const p2Res = await handleMediaUploadRoute(
      new Request(p2Url, {
        method: "PUT",
        headers: { Authorization: "Bearer jwt-user-1" },
        body: part2Bytes,
      }),
      env,
      p2Url,
    );
    expect(p2Res?.status).toBe(200);
    const p2 = (await p2Res!.json()) as { partNumber: number; etag: string };

    // 4. Complete + cover image
    const coverBytes = jpegBytes(32);
    const completeUrl = new URL("https://worker.example/api/media/multipart/complete");
    const completeRes = await handleMediaUploadRoute(
      new Request(completeUrl, {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          token: startData.token,
          parts: [p2, p1], // Out-of-order input should be sorted safely
          coverBase64: bytesToBase64(coverBytes),
          coverMime: "image/jpeg",
          width: 1920,
          height: 1080,
          durationSeconds: 32.5,
          altText: "Product walkthrough",
        }),
      }),
      env,
      completeUrl,
    );
    expect(completeRes?.status).toBe(200);
    const completeData = (await completeRes!.json()) as {
      storageProvider: string;
      storageKey: string;
      url: string;
      coverStorageKey: string | null;
      mime: string;
      sizeBytes: number;
      width: number | null;
      height: number | null;
      durationSeconds: number | null;
    };

    expect(completeData).toMatchObject({
      storageProvider: "r2",
      storageKey: startData.key,
      mime: "video/mp4",
      sizeBytes: totalSize,
      width: 1920,
      height: 1080,
      durationSeconds: 32.5,
    });
    expect(completeData.coverStorageKey).toMatch(/^workspaces\/ws-1\/media\/[0-9a-f-]+-cover\.jpg$/);

    const storedVideo = r2.objects.get(startData.key);
    expect(storedVideo?.bytes.length).toBe(totalSize);
    expect(storedVideo?.bytes[0]).toBe(0xaa);
    expect(storedVideo?.bytes[part1Size]).toBe(0xbb);

    const storedCover = r2.objects.get(completeData.coverStorageKey!);
    expect(storedCover?.bytes).toEqual(coverBytes);
  });

  it("rejects >300 MiB videos, bad part lengths/numbers, tampered/expired tokens, and wrong user", async () => {
    const r2 = createMockR2();
    const env = makeEnv(r2.bucket, {
      INTERNAL_TICK_SECRET: "fallback-secret-1234567890",
      MEDIA_SIGNING_SECRET: undefined,
      fetchImpl: createMockSupabaseFetch({
        usersByToken: {
          "jwt-user-1": "user-1",
          "jwt-user-2": "user-2",
        },
        memberships: [
          { user_id: "user-1", workspace_id: "ws-1", role: "owner" },
          { user_id: "user-2", workspace_id: "ws-1", role: "member" },
        ],
      }),
    });

    // Reject > 300 MiB video
    const startUrl = new URL("https://worker.example/api/media/multipart/start");
    const overLimitRes = await handleMediaUploadRoute(
      new Request(startUrl, {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          filename: "huge.mp4",
          mime: "video/mp4",
          sizeBytes: MAX_VIDEO_UPLOAD_BYTES + 1,
        }),
      }),
      env,
      startUrl,
    );
    expect(overLimitRes?.status).toBe(413);

    // Start a 1 MiB video using fallback INTERNAL_TICK_SECRET
    const startRes = await handleMediaUploadRoute(
      new Request(startUrl, {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          filename: "small.mp4",
          mime: "video/mp4",
          sizeBytes: 1024,
        }),
      }),
      env,
      startUrl,
    );
    expect(startRes?.status).toBe(200);
    const { token } = (await startRes!.json()) as { token: string };

    // Out-of-range partNumber
    const badPartNumUrl = new URL(
      `https://worker.example/api/media/multipart/part?token=${encodeURIComponent(token)}&partNumber=2`,
    );
    const badPartNumRes = await handleMediaUploadRoute(
      new Request(badPartNumUrl, {
        method: "PUT",
        headers: { Authorization: "Bearer jwt-user-1" },
        body: new Uint8Array(1024),
      }),
      env,
      badPartNumUrl,
    );
    expect(badPartNumRes?.status).toBe(400);

    // Wrong byte length for part 1
    const wrongLenUrl = new URL(
      `https://worker.example/api/media/multipart/part?token=${encodeURIComponent(token)}&partNumber=1`,
    );
    const wrongLenRes = await handleMediaUploadRoute(
      new Request(wrongLenUrl, {
        method: "PUT",
        headers: { Authorization: "Bearer jwt-user-1" },
        body: new Uint8Array(512),
      }),
      env,
      wrongLenUrl,
    );
    expect(wrongLenRes?.status).toBe(400);

    // Tampered token signature
    const tampered = token.slice(0, -4) + (token.endsWith("0000") ? "1111" : "0000");
    const tamperedUrl = new URL(
      `https://worker.example/api/media/multipart/status?token=${encodeURIComponent(tampered)}`,
    );
    const tamperedRes = await handleMediaUploadRoute(
      new Request(tamperedUrl, {
        method: "GET",
        headers: { Authorization: "Bearer jwt-user-1" },
      }),
      env,
      tamperedUrl,
    );
    expect(tamperedRes?.status).toBe(403);

    // Token belonging to user-1 used by user-2 in same workspace
    const hijackUrl = new URL(
      `https://worker.example/api/media/multipart/status?token=${encodeURIComponent(token)}`,
    );
    const hijackRes = await handleMediaUploadRoute(
      new Request(hijackUrl, {
        method: "GET",
        headers: { Authorization: "Bearer jwt-user-2" },
      }),
      env,
      hijackUrl,
    );
    expect(hijackRes?.status).toBe(403);

    // Expired token
    const expiredToken = await signUploadClaim("fallback-secret-1234567890", {
      uploadId: "up-expired",
      key: "workspaces/ws-1/media/clip.mp4",
      workspaceId: "ws-1",
      userId: "user-1",
      mime: "video/mp4",
      sizeBytes: 1024,
      partBytes: UPLOAD_PART_BYTES,
      exp: nowMs - 1,
    });
    const verifiedExpired = await verifyUploadClaim(
      "fallback-secret-1234567890",
      expiredToken,
      nowMs,
    );
    expect(verifiedExpired).toMatchObject({ ok: false, status: 403 });
  });

  it("aborts multipart upload and cleans up active upload state", async () => {
    const r2 = createMockR2();
    const env = makeEnv(r2.bucket);

    const startUrl = new URL("https://worker.example/api/media/multipart/start");
    const startRes = await handleMediaUploadRoute(
      new Request(startUrl, {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          filename: "cancel-me.mp4",
          mime: "video/mp4",
          sizeBytes: 2048,
        }),
      }),
      env,
      startUrl,
    );
    const { token, uploadId } = (await startRes!.json()) as { token: string; uploadId: string };
    expect(r2.activeUploads.has(uploadId)).toBe(true);

    const abortUrl = new URL("https://worker.example/api/media/multipart/abort");
    const abortRes = await handleMediaUploadRoute(
      new Request(abortUrl, {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ token }),
      }),
      env,
      abortUrl,
    );
    expect(abortRes?.status).toBe(200);
    expect(await abortRes!.json()).toMatchObject({ ok: true, uploadId });
    expect(r2.activeUploads.has(uploadId)).toBe(false);
    expect(r2.abortedUploadIds).toContain(uploadId);
  });

  it("signs workspace R2 keys via POST /api/media/sign and rejects cross-workspace keys", async () => {
    const r2 = createMockR2();
    const env = makeEnv(r2.bucket);
    const key = "workspaces/ws-1/media/sample-image.png";

    const signRes = await handleMediaUploadRoute(
      new Request("https://worker.example/api/media/sign", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ workspaceId: "ws-1", keys: [key] }),
      }),
      env,
      new URL("https://worker.example/api/media/sign"),
    );
    expect(signRes?.status).toBe(200);
    const signedBody = (await signRes!.json()) as { urls: Record<string, string> };
    expect(signedBody.urls[key]).toContain("/media/public/");

    const crossRes = await handleMediaUploadRoute(
      new Request("https://worker.example/api/media/sign", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          workspaceId: "ws-1",
          keys: ["workspaces/ws-2/media/secret.png"],
        }),
      }),
      env,
      new URL("https://worker.example/api/media/sign"),
    );
    expect(crossRes?.status).toBe(403);
  });

  it("enforces owner/admin RBAC and workspace prefix on POST /api/media/delete", async () => {
    const r2 = createMockR2();
    const env = makeEnv(r2.bucket);
    const keyWs1 = "workspaces/ws-1/media/asset.png";
    const coverWs1 = "workspaces/ws-1/media/asset-cover.jpg";
    const keyWs2 = "workspaces/ws-2/media/member-asset.png";
    await r2.bucket.put(keyWs1, pngBytes());
    await r2.bucket.put(coverWs1, jpegBytes());
    await r2.bucket.put(keyWs2, pngBytes());

    // Member in ws-2 cannot delete -> 403
    const memberDelete = await handleMediaUploadRoute(
      new Request("https://worker.example/api/media/delete", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ workspaceId: "ws-2", key: keyWs2 }),
      }),
      env,
      new URL("https://worker.example/api/media/delete"),
    );
    expect(memberDelete?.status).toBe(403);
    expect(r2.objects.has(keyWs2)).toBe(true);

    // Owner of ws-1 cannot delete ws-2 key -> 403
    const crossDelete = await handleMediaUploadRoute(
      new Request("https://worker.example/api/media/delete", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ workspaceId: "ws-1", key: keyWs2 }),
      }),
      env,
      new URL("https://worker.example/api/media/delete"),
    );
    expect(crossDelete?.status).toBe(403);
    expect(r2.objects.has(keyWs2)).toBe(true);

    // Owner of ws-1 deletes key + coverStorageKey -> 200
    const ownerDelete = await handleMediaUploadRoute(
      new Request("https://worker.example/api/media/delete", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          workspaceId: "ws-1",
          key: keyWs1,
          coverStorageKey: coverWs1,
        }),
      }),
      env,
      new URL("https://worker.example/api/media/delete"),
    );
    expect(ownerDelete?.status).toBe(200);
    expect(await ownerDelete!.json()).toMatchObject({
      ok: true,
      deleted: [keyWs1, coverWs1],
    });
    expect(r2.objects.has(keyWs1)).toBe(false);
    expect(r2.objects.has(coverWs1)).toBe(false);
  });

  it("purges all workspace R2 keys on POST /api/media/delete-workspace for owners only", async () => {
    const r2 = createMockR2();
    const env = makeEnv(r2.bucket);
    await r2.bucket.put("workspaces/ws-1/media/a.png", pngBytes());
    await r2.bucket.put("workspaces/ws-1/media/b.jpg", jpegBytes());
    await r2.bucket.put("workspaces/ws-2/media/keep.png", pngBytes());

    const memberRes = await handleMediaUploadRoute(
      new Request("https://worker.example/api/media/delete-workspace", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ workspaceId: "ws-2" }),
      }),
      env,
      new URL("https://worker.example/api/media/delete-workspace"),
    );
    expect(memberRes?.status).toBe(403);
    expect(r2.objects.has("workspaces/ws-2/media/keep.png")).toBe(true);

    const ownerRes = await handleMediaUploadRoute(
      new Request("https://worker.example/api/media/delete-workspace", {
        method: "POST",
        headers: {
          Authorization: "Bearer jwt-user-1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ workspaceId: "ws-1" }),
      }),
      env,
      new URL("https://worker.example/api/media/delete-workspace"),
    );
    expect(ownerRes?.status).toBe(200);
    expect(await ownerRes!.json()).toEqual({ ok: true, deletedCount: 2 });
    expect(r2.objects.has("workspaces/ws-1/media/a.png")).toBe(false);
    expect(r2.objects.has("workspaces/ws-1/media/b.jpg")).toBe(false);
    expect(r2.objects.has("workspaces/ws-2/media/keep.png")).toBe(true);
  });
});
