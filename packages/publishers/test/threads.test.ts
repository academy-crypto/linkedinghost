/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it, vi } from "vitest";
import {
  formatThreadsMetaMarker,
  hasThreadsPermissionText,
  isThreadsAuthFailure,
  isThreadsMediaFetchFailure,
  isThreadsPermalink,
  parseThreadsMetaMarker,
  PublishPartialError,
  threadsAuthorizeUrl,
  threadsPostUrl,
  threadsProvider,
  threadsUpstreamError,
  validateThreadsText,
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

describe("threads validation & error markers", () => {
  it("validates 500 chars, JPEG/PNG types, 8MB cap, and max 5 links", () => {
    expect(validateThreadsText("a".repeat(500)).ok).toBe(true);
    expect(validateThreadsText("a".repeat(501)).ok).toBe(false);
    expect(threadsProvider.capabilities.supportsThreads).toBe(true);
    expect(
      threadsProvider
        .validate({
          text: "hi",
          media: [
            { mime: "image/png", size: 10 },
            { mime: "image/gif", size: 10 },
          ],
        })
        .some((i) => i.code === "bad_image_type"),
    ).toBe(true);
    expect(
      threadsProvider
        .validate({ text: "hi", media: [{ mime: "image/png", size: 9_000_000 }] })
        .some((i) => i.code === "max_image_bytes"),
    ).toBe(true);
    expect(
      threadsProvider
        .validate({
          text: [
            "https://a.com",
            "https://b.com",
            "https://c.com",
            "https://d.com",
            "https://e.com",
            "https://f.com",
          ].join(" "),
        })
        .some((i) => i.code === "max_links"),
    ).toBe(true);
  });

  it("parses Meta markers and classifies auth vs media-fetch errors", () => {
    expect(formatThreadsMetaMarker(200)).toBe(" [meta 200]");
    expect(formatThreadsMetaMarker(100, 33)).toBe(" [meta 100.33]");
    expect(parseThreadsMetaMarker("Threads container failed (400): x [meta 100.33]")).toEqual({
      code: 100,
      subcode: 33,
    });
    expect(isThreadsAuthFailure("Threads container failed (400): missing permissions [meta 200]")).toBe(
      true,
    );
    expect(
      isThreadsAuthFailure("Threads container failed (400): missing permissions [meta 100.33]"),
    ).toBe(false);
    expect(hasThreadsPermissionText("missing permissions")).toBe(false);
    expect(
      isThreadsMediaFetchFailure(
        'Threads container failed (400): {"error":{"code":100,"error_subcode":4279004}} [meta 100.4279004]',
      ),
    ).toBe(true);

    const err = threadsUpstreamError(
      "Threads container",
      400,
      JSON.stringify({ error: { code: 190, error_subcode: 463, message: "Invalid OAuth token" } }),
    );
    expect(err.code).toBe("auth");
    expect(err.message).toContain("[meta 190.463]");
  });
});

describe("threads permalinks & OAuth url", () => {
  it("builds post URLs and validates permalinks", () => {
    expect(threadsPostUrl("DdHkaqrEruo", { threadsUsername: "someone" })).toBe(
      "https://www.threads.net/@someone/post/DdHkaqrEruo",
    );
    expect(threadsPostUrl("DdHkaqrEruo", {})).toBeNull();
    expect(isThreadsPermalink("https://www.threads.com/@testuser/post/DdHkaqrEruo")).toBe(true);
    expect(isThreadsPermalink("https://www.threads.net/@testuser/post/18021145505922992")).toBe(
      false,
    );
    const authUrl = new URL(threadsAuthorizeUrl("APP", "https://app.test/", "ST"));
    expect(authUrl.origin + authUrl.pathname).toBe("https://threads.net/oauth/authorize");
    expect(authUrl.searchParams.get("scope")).toContain("threads_manage_replies");
  });
});

describe("threadsProvider.publish", () => {
  const creds = { accessToken: "tok", threadsUserId: "123", threadsUsername: "someone" };

  it("publishes text and resolves API permalink", async () => {
    const fetchImpl = mockFetch({
      "fields=permalink": () =>
        Response.json({
          permalink: "https://www.threads.com/@someone/post/DdHkaqrEruo",
          shortcode: "DdHkaqrEruo",
        }),
      "/threads_publish": () => Response.json({ id: "media-42" }),
      "/threads": () => Response.json({ id: "c-1" }),
    });
    const result = await threadsProvider.publish({ text: "hi" }, creds, undefined, fetchImpl);
    expect(result.remotePostId).toBe("media-42");
    expect(result.remoteUrl).toBe("https://www.threads.com/@someone/post/DdHkaqrEruo");
  });

  it("posts a carousel after all children finish and recreates expired children", async () => {
    vi.useFakeTimers();
    try {
      const bodies: string[] = [];
      let n = 0;
      const fetchImpl = mockFetch({
        "/threads_publish": () => Response.json({ id: "car-post" }),
        "fields=status": (req) => {
          const id = new URL(req.url).pathname.split("/").pop() ?? "";
          if (id === "child-2") return Response.json({ status: "EXPIRED" });
          return Response.json({ status: "FINISHED" });
        },
        "/threads": async (req) => {
          bodies.push(await req.text());
          n += 1;
          return Response.json({ id: `child-${n}` });
        },
      });
      const promise = threadsProvider.publish(
        {
          text: "gallery",
          media: [
            { storageKey: "k1", mime: "image/jpeg", size: 100 },
            { storageKey: "k2", mime: "image/png", size: 100 },
          ],
        },
        creds,
        undefined,
        fetchImpl,
        { mediaUrlFor: (key) => `https://cdn.test/${key}` },
      );
      await vi.runAllTimersAsync();
      const result = await promise;
      expect(result.remotePostId).toBe("car-post");
      expect(bodies).toHaveLength(4);
      expect(bodies[3]).toContain("media_type=CAROUSEL");
      expect(bodies[3]).toContain("children=child-1%2Cchild-3");
    } finally {
      vi.useRealTimers();
    }
  });

  it("carries resolved permalink on partial thread failure and aligns identity", async () => {
    let np = 0;
    const root = "https://www.threads.com/@someone/post/DdHkaqrEruo";
    const fetchImpl = mockFetch({
      "fields=permalink": () => Response.json({ permalink: root }),
      "/threads_publish": () => {
        np += 1;
        if (np > 1) return new Response("boom", { status: 500 });
        return Response.json({ id: "media-1" });
      },
      "/threads": () => Response.json({ id: `c-${np + 1}` }),
    });
    const err = await threadsProvider
      .publish(
        { text: "first", thread: [{ text: "first" }, { text: "second" }] },
        creds,
        undefined,
        fetchImpl,
      )
      .catch((e) => e);
    expect(err).toBeInstanceOf(PublishPartialError);
    expect((err as PublishPartialError).segmentIds).toEqual(["media-1"]);
    expect((err as PublishPartialError).remoteUrl).toBe(root);

    const aligned = await threadsProvider.alignCredentials!(
      { accessToken: "tok", threadsUserId: "old-id", threadsUsername: "old" },
      undefined,
      mockFetch({
        "/me?fields=": () => Response.json({ id: "real-id", username: "realname" }),
      }),
    );
    expect(aligned).toMatchObject({ threadsUserId: "real-id", threadsUsername: "realname" });
  });
});
