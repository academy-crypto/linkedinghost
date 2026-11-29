import { describe, expect, it } from "vitest";
import {
  assertSafeStorageKey,
  r2MediaStore,
  servableMime,
  serveMediaBytes,
  signPublicMediaUrl,
  verifyPublicMediaSig,
  type R2BucketLike,
  type R2ObjectBodyLike,
  type R2ObjectLike,
  type R2UploadedPartLike,
} from "../src/media-store.js";

function createMockR2Bucket(): R2BucketLike {
  const objects = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const uploads = new Map<
    string,
    { key: string; contentType?: string; parts: Map<number, Uint8Array> }
  >();
  let seq = 1;

  return {
    async get(key, options) {
      const entry = objects.get(key);
      if (!entry) return null;
      const slice = options?.range
        ? entry.bytes.slice(options.range.offset, options.range.offset + options.range.length)
        : entry.bytes.slice();
      const obj: R2ObjectBodyLike = {
        key,
        size: entry.bytes.length,
        httpMetadata: { contentType: entry.contentType },
        body: new Blob([slice]).stream() as ReadableStream<Uint8Array>,
        async arrayBuffer() {
          return slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
        },
      };
      return obj;
    },
    async head(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      const obj: R2ObjectLike = {
        key,
        size: entry.bytes.length,
        httpMetadata: { contentType: entry.contentType },
      };
      return obj;
    },
    async put(key, value, options) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) {
        bytes = value.slice();
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else if (typeof value === "string") {
        bytes = new TextEncoder().encode(value);
      } else {
        bytes = new Uint8Array(await new Response(value).arrayBuffer());
      }
      objects.set(key, { bytes, contentType: options?.httpMetadata?.contentType });
      return {
        key,
        size: bytes.length,
        httpMetadata: options?.httpMetadata,
      };
    },
    async delete(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) objects.delete(k);
    },
    async createMultipartUpload(key, options) {
      const uploadId = `mp-${seq++}`;
      uploads.set(uploadId, {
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
          const upload = uploads.get(uploadId);
          if (!upload || upload.key !== key) throw new Error("Missing upload");
          let bytes: Uint8Array;
          if (value instanceof Uint8Array) bytes = value.slice();
          else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
          else bytes = new Uint8Array(await new Response(value).arrayBuffer());
          upload.parts.set(partNumber, bytes);
          const part: R2UploadedPartLike = { partNumber, etag: `etag-${partNumber}` };
          return part;
        },
        async complete(parts) {
          const upload = uploads.get(uploadId);
          if (!upload || upload.key !== key) throw new Error("Missing upload");
          const chunks = parts.map((p) => upload.parts.get(p.partNumber)!);
          const total = chunks.reduce((sum, c) => sum + c.length, 0);
          const combined = new Uint8Array(total);
          let off = 0;
          for (const chunk of chunks) {
            combined.set(chunk, off);
            off += chunk.length;
          }
          objects.set(key, { bytes: combined, contentType: upload.contentType });
          uploads.delete(uploadId);
          return {
            key,
            size: combined.length,
            httpMetadata: { contentType: upload.contentType },
          };
        },
        async abort() {
          uploads.delete(uploadId);
        },
      };
    },
  };
}

describe("media-store", () => {
  it("adapts R2BucketLike for put/get/getRange/size/open/copy/multipart/delete", async () => {
    const store = r2MediaStore(createMockR2Bucket());
    const data = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
    await store.put("ws-1/sample.png", data, "image/png");

    expect(await store.size?.("ws-1/sample.png")).toBe(8);
    expect(await store.get("ws-1/sample.png")).toEqual(data);
    expect(await store.getRange?.("ws-1/sample.png", 2, 5)).toEqual(new Uint8Array([2, 3, 4, 5]));

    expect(await store.copy?.("ws-1/sample.png", "ws-1/copy.png")).toBe(true);
    expect(await store.get("ws-1/copy.png")).toEqual(data);

    const uploadId = await store.multipart!.create("ws-1/video.mp4", "video/mp4");
    const p1 = await store.multipart!.uploadPart(
      "ws-1/video.mp4",
      uploadId,
      1,
      new Uint8Array([10, 20]),
    );
    const p2 = await store.multipart!.uploadPart(
      "ws-1/video.mp4",
      uploadId,
      2,
      new Uint8Array([30, 40]),
    );
    const completedSize = await store.multipart!.complete("ws-1/video.mp4", uploadId, [p1, p2]);
    expect(completedSize).toBe(4);
    expect(await store.get("ws-1/video.mp4")).toEqual(new Uint8Array([10, 20, 30, 40]));

    await store.deleteMany?.(["ws-1/sample.png", "ws-1/copy.png"]);
    expect(await store.get("ws-1/sample.png")).toBeNull();
    expect(await store.get("ws-1/copy.png")).toBeNull();
  });

  it("validates storage keys and rejects traversal attempts", () => {
    expect(assertSafeStorageKey("ws-1/170000-abcdef.mp4")).toBe("ws-1/170000-abcdef.mp4");
    expect(() => assertSafeStorageKey("../secret")).toThrow();
    expect(() => assertSafeStorageKey("ws-1/../secret")).toThrow();
    expect(() => assertSafeStorageKey("bad\\key")).toThrow();
    expect(() => assertSafeStorageKey("bad\0key")).toThrow();
    expect(() => assertSafeStorageKey("")).toThrow();
  });

  it("signs and verifies public media URLs using HMAC-SHA256 in constant time", async () => {
    const secret = "super-secret-signing-key-for-tests";
    const now = 1_700_000_000_000;
    const urlStr = await signPublicMediaUrl(
      secret,
      "https://worker.example.com/",
      "ws-1/img.jpg",
      now,
    );
    const parsed = new URL(urlStr);
    const exp = Number(parsed.searchParams.get("exp"));
    const sig = parsed.searchParams.get("sig") ?? "";

    expect(parsed.pathname).toBe("/media/public/ws-1%2Fimg.jpg");
    expect(await verifyPublicMediaSig(secret, "ws-1/img.jpg", exp, sig, now + 1000)).toEqual({
      ok: true,
    });
    expect(await verifyPublicMediaSig(secret, "ws-1/img.jpg", exp, "bad" + sig.slice(3), now)).toEqual({
      ok: false,
      error: "Bad signature",
    });
    expect(await verifyPublicMediaSig(secret, "ws-1/other.jpg", exp, sig, now)).toEqual({
      ok: false,
      error: "Bad signature",
    });
    expect(await verifyPublicMediaSig(secret, "ws-1/img.jpg", exp, sig, exp + 1)).toEqual({
      ok: false,
      error: "URL expired",
    });
  });

  it("serves full and Range 206 responses with hardened MIME types", async () => {
    const store = r2MediaStore(createMockR2Bucket());
    const payload = new TextEncoder().encode("0123456789");
    await store.put("ws-1/clip.mp4", payload, "video/mp4");

    expect(servableMime("text/html")).toBe("application/octet-stream");
    expect(servableMime("video/mp4; codecs=avc1")).toBe("video/mp4");

    const partRes = await serveMediaBytes(
      store,
      "ws-1/clip.mp4",
      new Request("https://worker.example/media/public/clip.mp4", {
        headers: { Range: "bytes=2-5" },
      }),
      { mime: "video/mp4", cacheControl: "no-store" },
    );
    expect(partRes.status).toBe(206);
    expect(partRes.headers.get("Content-Range")).toBe("bytes 2-5/10");
    expect(await partRes.text()).toBe("2345");

    const suffixRes = await serveMediaBytes(
      store,
      "ws-1/clip.mp4",
      new Request("https://worker.example/media/public/clip.mp4", {
        headers: { Range: "bytes=-3" },
      }),
      { mime: "video/mp4", cacheControl: "no-store" },
    );
    expect(suffixRes.status).toBe(206);
    expect(suffixRes.headers.get("Content-Range")).toBe("bytes 7-9/10");
    expect(await suffixRes.text()).toBe("789");

    const badRange = await serveMediaBytes(
      store,
      "ws-1/clip.mp4",
      new Request("https://worker.example/media/public/clip.mp4", {
        headers: { Range: "bytes=99-100" },
      }),
      { mime: "video/mp4", cacheControl: "no-store" },
    );
    expect(badRange.status).toBe(416);
  });
});
