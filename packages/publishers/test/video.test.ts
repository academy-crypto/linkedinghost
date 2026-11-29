/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it } from "vitest";
import {
  linkedinProvider,
  pollVideo,
  PROCESSING_MARK,
  ProviderError,
  type FetchLike,
  type MediaAttachment,
  type MediaReader,
  type PlatformProvider,
  type PublishPending,
} from "../src/index.ts";

type Opts = NonNullable<Parameters<PlatformProvider["publish"]>[4]>;
type Handler = (req: Request) => Response | Promise<Response>;

function createMemoryMediaReader() {
  const objects = new Map<string, Uint8Array>();
  const reader: MediaReader = {
    async size(key) {
      return objects.get(key)?.length ?? null;
    },
    async getRange(key, start, end) {
      const bytes = objects.get(key);
      if (!bytes) return null;
      return bytes.slice(start, end + 1);
    },
    async open(key, range) {
      const bytes = objects.get(key);
      if (!bytes) return null;
      const slice = range ? bytes.slice(range.start, range.end + 1) : bytes;
      return {
        size: bytes.length,
        body: new ReadableStream({
          start(ctrl) {
            ctrl.enqueue(slice);
            ctrl.close();
          },
        }),
      };
    },
  };
  return {
    put(key: string, bytes: Uint8Array) {
      objects.set(key, bytes);
    },
    reader,
  };
}

function fakeNetwork(handlers: Record<string, Handler>) {
  const net = { left: Infinity, calls: [] as string[] };
  const fetchImpl: FetchLike = async (input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    net.left -= 1;
    net.calls.push(url);
    for (const [key, handler] of Object.entries(handlers)) {
      if (url.includes(key)) return handler(new Request(url, init));
    }
    return new Response(`unmocked ${url}`, { status: 404 });
  };
  return { net, fetchImpl, callsLeft: () => net.left };
}

function patterned(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i++) bytes[i] = i % 251;
  return bytes;
}

function storedVideo(size: number, cover?: Uint8Array) {
  const store = createMemoryMediaReader();
  const bytes = patterned(size);
  store.put("v.mp4", bytes);
  if (cover) store.put("cover/v.mp4", cover);
  const video: MediaAttachment = {
    storageKey: "v.mp4",
    mime: "video/mp4",
    size,
    width: 1280,
    height: 720,
    alt: "a clip",
    video: { durationMs: 10_000, videoCodec: "avc", fps: 30, faststart: true },
    ...(cover ? { coverKey: "cover/v.mp4" } : {}),
  };
  return { store, bytes, video };
}

async function expectParked(run: Promise<unknown>): Promise<ProviderError> {
  const err = await run.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ProviderError);
  const provider = err as ProviderError;
  expect(provider.code).toBe("processing");
  expect(provider.retryable).toBe(true);
  expect(provider.message).toContain(PROCESSING_MARK);
  return provider;
}

function resumeFrom(err: ProviderError): Opts["resume"] {
  const pending: PublishPending = { ...err.pending!, startedAt: Date.now() };
  return { segmentIds: [], pending };
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 9]);

describe("LinkedIn multipart video with park & resume", () => {
  const creds = { accessToken: "tok", personUrn: "urn:li:person:abc" };

  function linkedinNetwork(statuses: string[], withThumbnail = false) {
    const parts: { url: string; bytes: Uint8Array }[] = [];
    const record = { inits: 0, finalized: null as unknown, thumbnail: null as Uint8Array | null };
    const net = fakeNetwork({
      "action=initializeUpload": async (req) => {
        record.inits += 1;
        const body = (await req.json()) as {
          initializeUploadRequest: { uploadThumbnail?: boolean };
        };
        expect(body.initializeUploadRequest.uploadThumbnail).toBe(withThumbnail);
        return Response.json({
          value: {
            uploadInstructions: [
              { uploadUrl: "https://upload.test/p1", firstByte: 0, lastByte: 5_999 },
              { uploadUrl: "https://upload.test/p2", firstByte: 6_000, lastByte: 9_999 },
            ],
            uploadToken: "up-tok",
            video: "urn:li:video:V1",
            ...(withThumbnail ? { thumbnailUploadUrl: "https://upload.test/thumb" } : {}),
          },
        });
      },
      "upload.test/thumb": async (req) => {
        record.thumbnail = new Uint8Array(await req.arrayBuffer());
        return new Response("", { status: 201 });
      },
      "upload.test/p": async (req) => {
        parts.push({ url: req.url, bytes: new Uint8Array(await req.arrayBuffer()) });
        return new Response("", { status: 201, headers: { ETag: `"etag-${parts.length}"` } });
      },
      "action=finalizeUpload": async (req) => {
        record.finalized = ((await req.json()) as { finalizeUploadRequest: unknown }).finalizeUploadRequest;
        return new Response("", { status: 200 });
      },
      "/rest/videos/": () => Response.json({ status: statuses.shift() ?? "AVAILABLE" }),
      "/rest/posts": () =>
        new Response("{}", { status: 201, headers: { "x-restli-id": "urn:li:share:1" } }),
    });
    return { ...net, parts, record };
  }

  it("sends parts across runs, reading each slice from storage, then finalizes and posts", async () => {
    const { store, bytes, video } = storedVideo(10_000);
    const n = linkedinNetwork([]);
    n.net.left = 11;
    const err = await expectParked(
      linkedinProvider.publish({ text: "clip", media: [video] }, creds, undefined, n.fetchImpl, {
        mediaReader: store.reader,
        callsLeft: n.callsLeft,
      }),
    );
    expect(n.parts.map((p) => p.url)).toEqual(["https://upload.test/p1"]);

    n.net.left = Infinity;
    const result = await linkedinProvider.publish(
      { text: "clip", media: [video] },
      creds,
      undefined,
      n.fetchImpl,
      { mediaReader: store.reader, callsLeft: n.callsLeft, resume: resumeFrom(err) },
    );
    expect(result.remotePostId).toBe("urn:li:share:1");
    expect(n.record.inits).toBe(1);
    expect(n.parts.map((p) => p.url)).toEqual([
      "https://upload.test/p1",
      "https://upload.test/p2",
    ]);
    expect(n.parts[0]?.bytes).toEqual(bytes.slice(0, 6_000));
    expect(n.parts[1]?.bytes).toEqual(bytes.slice(6_000));
    expect(n.record.finalized).toEqual({
      video: "urn:li:video:V1",
      uploadToken: "up-tok",
      uploadedPartIds: ["etag-1", "etag-2"],
    });
  });

  it("parks while LinkedIn processes, then resumes and posts when AVAILABLE", async () => {
    const { store, video } = storedVideo(10_000);
    const n = linkedinNetwork(["PROCESSING", "AVAILABLE"]);
    n.net.left = 12;
    const err = await expectParked(
      linkedinProvider.publish({ text: "clip", media: [video] }, creds, undefined, n.fetchImpl, {
        mediaReader: store.reader,
        callsLeft: n.callsLeft,
      }),
    );
    expect(err.pending?.state).toMatchObject({ finalized: true });

    n.net.left = Infinity;
    const result = await linkedinProvider.publish(
      { text: "clip", media: [video] },
      creds,
      undefined,
      n.fetchImpl,
      { mediaReader: store.reader, resume: resumeFrom(err) },
    );
    expect(result.remotePostId).toBe("urn:li:share:1");
    expect(n.parts).toHaveLength(2);
    expect(n.record.inits).toBe(1);
  });

  it("uploads cover thumbnail before finalizing and parks if low on calls", async () => {
    const { store, video } = storedVideo(10_000, JPEG);
    const n = linkedinNetwork([], true);
    n.net.left = 13;
    const err = await expectParked(
      linkedinProvider.publish({ text: "clip", media: [video] }, creds, undefined, n.fetchImpl, {
        mediaReader: store.reader,
        callsLeft: n.callsLeft,
      }),
    );
    expect(n.record.thumbnail).toBeNull();
    expect(n.record.finalized).toBeNull();
    expect(err.pending?.state).not.toHaveProperty("finalized");

    n.net.left = Infinity;
    const result = await linkedinProvider.publish(
      { text: "clip", media: [video] },
      creds,
      undefined,
      n.fetchImpl,
      { mediaReader: store.reader, resume: resumeFrom(err) },
    );
    expect(result.remotePostId).toBe("urn:li:share:1");
    expect(n.record.thumbnail).toEqual(JPEG);
    const thumbAt = n.net.calls.findIndex((u) => u.includes("upload.test/thumb"));
    const finalizeAt = n.net.calls.findIndex((u) => u.includes("action=finalizeUpload"));
    expect(thumbAt).toBeGreaterThan(-1);
    expect(thumbAt).toBeLessThan(finalizeAt);
  });

  it("throws forbidden ProviderError on PROCESSING_FAILED", async () => {
    const { store, video } = storedVideo(10_000);
    const n = linkedinNetwork(["PROCESSING_FAILED"]);
    const err = await linkedinProvider
      .publish({ text: "clip", media: [video] }, creds, undefined, n.fetchImpl, {
        mediaReader: store.reader,
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).code).toBe("forbidden");
    expect((err as ProviderError).retryable).toBe(false);
  });

  it("pollVideo respects timeLeft and stops when ready", async () => {
    let asked = 0;
    let left = 250;
    const timedOut = await pollVideo(
      { polls: 10, delayMs: 100, reserve: 0, timeLeft: () => left },
      async () => {
        asked += 1;
        left -= 100;
        return null;
      },
    );
    expect(timedOut).toBeNull();
    expect(asked).toBe(2);

    let checks = 0;
    const ready = await pollVideo({ polls: 5, delayMs: 0, reserve: 0 }, async () =>
      ++checks === 3 ? "ready" : null,
    );
    expect(ready).toBe("ready");
    expect(checks).toBe(3);
  });
});
