/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it } from "vitest";
import {
  blueskyCreateSession,
  blueskyProvider,
  buildLinkFacets,
  encodeTid,
  jwtExpiryMs,
  sanitizeBlueskyPdsHost,
  targetRecordKey,
  TID_RE,
  validateBlueskyText,
  type FetchLike,
} from "../src/index.ts";

function mockFetch(
  handlers: Record<string, (req: Request) => Promise<Response> | Response>,
): FetchLike {
  return async (input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    for (const [key, handler] of Object.entries(handlers)) {
      if (url.includes(key)) return handler(new Request(url, init));
    }
    return new Response(`No mock for ${url}`, { status: 404 });
  };
}

describe("TID & Bluesky text validation", () => {
  it("encodes AT Protocol TIDs and deterministic target record keys", () => {
    expect(encodeTid(0, 0)).toBe("2222222222222");
    expect(encodeTid(0, 1023)).toBe("22222222222zz");
    const created = Date.UTC(2026, 8, 24, 12, 0, 0);
    const k0 = targetRecordKey("t-1", created, 0);
    const k1 = targetRecordKey("t-1", created, 1);
    expect(k0).toBe(targetRecordKey("t-1", created, 0));
    expect(k0).toMatch(TID_RE);
    expect(k1).not.toBe(k0);
  });

  it("validates 300 graphemes and 3000 UTF-8 bytes", () => {
    expect(validateBlueskyText("a".repeat(300)).ok).toBe(true);
    expect(validateBlueskyText("a".repeat(301)).ok).toBe(false);
    expect(buildLinkFacets("See https://example.com/a.")).toEqual([
      {
        index: { byteStart: 4, byteEnd: 25 },
        features: [{ $type: "app.bsky.richtext.facet#link", uri: "https://example.com/a" }],
      },
    ]);
  });

  it("rejects private PDS hosts and cleartext http", () => {
    expect(sanitizeBlueskyPdsHost("bsky.social")).toBe("https://bsky.social");
    expect(() => sanitizeBlueskyPdsHost("http://127.0.0.1:8080")).toThrow(/https|not allowed/);
    expect(() => sanitizeBlueskyPdsHost("https://169.254.169.254/")).toThrow(/not allowed/);
  });
});

describe("blueskyProvider.publish & refresh", () => {
  it("publishes text, threads with reply refs, and image blobs", async () => {
    let n = 0;
    const fetchImpl = mockFetch({
      "com.atproto.server.createSession": () =>
        Response.json({
          accessJwt: "access",
          refreshJwt: "refresh",
          did: "did:plc:test",
          handle: "test.bsky.social",
        }),
      "com.atproto.repo.uploadBlob": () =>
        Response.json({
          blob: { $type: "blob", ref: { $link: "bafyimg" }, mimeType: "image/png", size: 4 },
        }),
      "com.atproto.repo.createRecord": async (req) => {
        n += 1;
        const body = (await req.json()) as { record: { reply?: { root: { uri: string } } } };
        if (n === 2) expect(body.record.reply?.root.uri).toContain("seg1");
        return Response.json({
          uri: `at://did:plc:test/app.bsky.feed.post/seg${n}`,
          cid: `cid${n}`,
        });
      },
    });

    const thread = await blueskyProvider.publish(
      {
        text: "part 1",
        thread: [
          { text: "part 1" },
          { text: "part 2", media: [{ bytes: new Uint8Array([1, 2, 3, 4]), mime: "image/png", alt: "cat" }] },
        ],
      },
      { handle: "test.bsky.social", appPassword: "pw" },
      undefined,
      fetchImpl,
    );
    expect(thread.segmentIds).toHaveLength(2);
    expect(thread.segmentCids).toEqual(["cid1", "cid2"]);
    expect(thread.remoteUrl).toBe("https://bsky.app/profile/test.bsky.social/post/seg1");
  });

  it("recovers an already-created record via getRecord when createRecord returns duplicate/500", async () => {
    const key = targetRecordKey("target-3", Date.UTC(2026, 0, 1), 0);
    const fetchImpl = mockFetch({
      "com.atproto.server.createSession": () =>
        Response.json({
          accessJwt: "a",
          refreshJwt: "r",
          did: "did:plc:me",
          handle: "me.bsky.social",
        }),
      "com.atproto.repo.createRecord": () => new Response("Internal Server Error", { status: 500 }),
      "com.atproto.repo.getRecord": () =>
        Response.json({ uri: `at://did:plc:me/app.bsky.feed.post/${key}`, cid: "cid-9" }),
    });
    const result = await blueskyProvider.publish(
      { text: "hello" },
      { handle: "me.bsky.social", appPassword: "x", did: "did:plc:me" },
      undefined,
      fetchImpl,
      { recordKey: (i) => targetRecordKey("target-3", Date.UTC(2026, 0, 1), i) },
    );
    expect(result.remotePostId).toBe(`at://did:plc:me/app.bsky.feed.post/${key}`);
    expect(result.segmentCids).toEqual(["cid-9"]);
  });

  it("creates session with profile and refreshes stale JWTs", async () => {
    const jwt = (exp: number) =>
      `h.${btoa(JSON.stringify({ exp })).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}.s`;
    expect(jwtExpiryMs(jwt(1_900_000_000))).toBe(1_900_000_000_000);
    expect(jwtExpiryMs("bad")).toBeNull();

    let refreshes = 0;
    const fetchImpl = mockFetch({
      "com.atproto.server.createSession": () =>
        Response.json({ accessJwt: "a", refreshJwt: "r", did: "did:plc:me", handle: "me.bsky.social" }),
      "app.bsky.actor.getProfile": () => Response.json({ displayName: "Me" }),
      "com.atproto.server.refreshSession": () => {
        refreshes += 1;
        return Response.json({ accessJwt: "new", refreshJwt: "new-r", did: "did:plc:me" });
      },
    });
    const session = await blueskyCreateSession("me.bsky.social", "pw", "https://bsky.social", fetchImpl);
    expect(session.displayName).toBe("Me");

    const fresh = {
      handle: "me.bsky.social",
      appPassword: "x",
      did: "did:plc:me",
      refreshJwt: "r",
      accessJwt: jwt(Math.floor(Date.now() / 1000) + 3600),
    };
    expect(await blueskyProvider.refreshIfNeeded!(fresh, fetchImpl)).toBe(fresh);
    expect(refreshes).toBe(0);

    const stale = await blueskyProvider.refreshIfNeeded!(
      { ...fresh, accessJwt: jwt(Math.floor(Date.now() / 1000) + 60) },
      fetchImpl,
    );
    expect(refreshes).toBe(1);
    expect(stale.accessJwt).toBe("new");
  });
});
