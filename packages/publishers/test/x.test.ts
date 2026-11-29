/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it } from "vitest";
import {
  codeChallenge,
  generateCodeVerifier,
  packXPendingSecret,
  ProviderError,
  unpackXPendingSecret,
  validateXText,
  xAuthorizeUrl,
  xExchangeCode,
  xPostUrl,
  xProvider,
  xVerify,
  xWeightedLength,
  X_SCOPES,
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

describe("validateXText & xWeightedLength", () => {
  it("accepts 280 chars, rejects 281", () => {
    expect(validateXText("a".repeat(280)).ok).toBe(true);
    const over = validateXText("a".repeat(281));
    expect(over.ok).toBe(false);
    expect(over.message).toMatch(/280/);
  });

  it("counts any link as 23 and CJK/emoji as weight 2", () => {
    expect(xWeightedLength("https://example.com/a/very/long/path?with=query")).toBe(23);
    expect(xWeightedLength("see https://example.com/page.")).toBe(4 + 23 + 1);
    expect(xWeightedLength("日本")).toBe(4);
    expect(xWeightedLength("\u{1F468}\u200D\u{1F469}\u200D\u{1F467}")).toBe(2);
    expect(xWeightedLength("e\u0301")).toBe(xWeightedLength("\u00e9"));
    const link = `https://example.com/${"path/".repeat(40)}`;
    expect(validateXText(`${"a".repeat(250)} ${link}`).ok).toBe(true);
    expect(validateXText("日本語".repeat(50)).ok).toBe(false);
  });
});

describe("xProvider.validate", () => {
  it("rejects empty, over-length, >4 images, bad mimes, oversize images, and >1 cashtag", () => {
    expect(xProvider.validate({ text: "   " }).some((i) => i.code === "empty")).toBe(true);
    expect(xProvider.validate({ text: "a".repeat(281) }).some((i) => i.code === "max_length")).toBe(
      true,
    );
    expect(
      xProvider
        .validate({
          text: "hi",
          media: [1, 2, 3, 4, 5].map(() => ({ mime: "image/png", size: 10 })),
        })
        .some((i) => i.code === "max_images"),
    ).toBe(true);
    expect(
      xProvider
        .validate({ text: "hi", media: [{ mime: "image/png", size: 6_000_000 }] })
        .some((i) => i.code === "max_image_bytes"),
    ).toBe(true);
    expect(
      xProvider.validate({ text: "hi", media: [{ mime: "image/gif", size: 10_000_000 }] }).length,
    ).toBe(0);
    expect(
      xProvider
        .validate({ text: "hi", media: [{ mime: "image/bmp", size: 10 }] })
        .some((i) => i.code === "mime"),
    ).toBe(true);
    expect(
      xProvider.validate({ text: "buy $AAPL and $TSLA" }).some((i) => i.code === "max_cashtags"),
    ).toBe(true);
    expect(xProvider.validate({ text: "buy $AAPL" }).length).toBe(0);
  });

  it("enforces video length, mixed media, and GIF rules", () => {
    const video = {
      mime: "video/mp4",
      size: 1_000_000,
      video: { durationMs: 200_000, videoCodec: "avc" },
    };
    const free = xProvider.validate({ text: "hi", media: [video] });
    expect(free.map((i) => i.message)).toContain(
      "X takes videos up to 2:20 — this one is 3:20. Accounts with X Premium can post longer ones.",
    );
    expect(xProvider.validate({ text: "hi", media: [video] }, { xSubscription: "Premium" })).toEqual(
      [],
    );
    const mixed = xProvider.validate({
      text: "hi",
      media: [
        { mime: "image/gif", size: 10 },
        { mime: "image/png", size: 10 },
      ],
    });
    expect(mixed.some((i) => i.code === "gif_with_images")).toBe(true);
  });
});

describe("X PKCE & OAuth helpers", () => {
  it("generates verifier and RFC 7636 S256 challenge", async () => {
    const v = generateCodeVerifier();
    expect(v.length).toBeGreaterThanOrEqual(43);
    expect(v).toMatch(/^[A-Za-z0-9\-_]+$/);
    const challenge = await codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk");
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("packs/unpacks pending secret and builds authorize URL", () => {
    const packed = packXPendingSecret("app-secret", "verifier-123");
    expect(unpackXPendingSecret(packed)).toEqual({
      clientSecret: "app-secret",
      codeVerifier: "verifier-123",
    });
    expect(unpackXPendingSecret("legacy-secret")).toEqual({ clientSecret: "legacy-secret" });

    const url = new URL(xAuthorizeUrl("CID", "https://app.test/", "STATE", "CHALLENGE"));
    expect(url.origin + url.pathname).toBe("https://x.com/i/oauth2/authorize");
    expect(url.searchParams.get("code_challenge")).toBe("CHALLENGE");
    const scopes = url.searchParams.get("scope")?.split(" ") ?? [];
    for (const s of X_SCOPES) expect(scopes).toContain(s);
  });

  it("exchanges code and verifies profile", async () => {
    const fetchImpl = mockFetch({
      "/2/oauth2/token": async () =>
        Response.json({
          access_token: "at",
          refresh_token: "rt",
          expires_in: 7200,
          scope: X_SCOPES.join(" "),
        }),
      "/2/users/me": () =>
        Response.json({ data: { id: "42", username: "someone", name: "Some One" } }),
    });
    const out = await xExchangeCode(
      {
        clientId: "CID",
        clientSecret: "CSEC",
        code: "CODE",
        codeVerifier: "VERIFIER",
        appUrl: "https://app.test",
      },
      fetchImpl,
    );
    expect(out.accessToken).toBe("at");
    expect(out.xUserId).toBe("42");
    expect(out.handle).toBe("@someone");
    expect(await xVerify({ accessToken: "at" }, fetchImpl)).toEqual({
      displayName: "Some One",
      avatarUrl: undefined,
      handle: "@someone",
      subscriptionType: undefined,
    });
  });

  it("builds xPostUrl", () => {
    expect(xPostUrl("123", "someone")).toBe("https://x.com/someone/status/123");
    expect(xPostUrl("123")).toBe("https://x.com/i/status/123");
    expect(xPostUrl("")).toBeNull();
  });
});

describe("xProvider.publish & refresh", () => {
  it("posts text-only, uploads image with alt text, and chains threads with checkpoints", async () => {
    const calls: string[] = [];
    let tweetSeq = 0;
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = mockFetch({
      "/2/media/upload/initialize": () => {
        calls.push("init");
        return Response.json({ data: { id: "999" } });
      },
      "/2/media/upload/999/append": () => {
        calls.push("append");
        return new Response(null, { status: 204 });
      },
      "/2/media/upload/999/finalize": () => {
        calls.push("finalize");
        return Response.json({ data: { id: "999" } });
      },
      "/2/media/metadata": () => {
        calls.push("metadata");
        return Response.json({}, { status: 200 });
      },
      "/2/tweets": async (req) => {
        calls.push("tweet");
        const body = (await req.json()) as Record<string, unknown>;
        bodies.push(body);
        tweetSeq += 1;
        return Response.json({ data: { id: `t${tweetSeq}` } }, { status: 201 });
      },
    });

    const imgResult = await xProvider.publish(
      {
        text: "pic",
        media: [{ bytes: new Uint8Array([1, 2, 3, 4]), mime: "image/png", alt: "cat", size: 4 }],
      },
      { accessToken: "tok", xUserId: "42", xUsername: "someone" },
      undefined,
      fetchImpl,
    );
    expect(imgResult.remotePostId).toBe("t1");
    expect(calls).toEqual(["init", "append", "finalize", "metadata", "tweet"]);

    const checkpoints: string[][] = [];
    const threadResult = await xProvider.publish(
      { text: "a", thread: [{ text: "a" }, { text: "b" }] },
      { accessToken: "tok", xUserId: "42" },
      undefined,
      fetchImpl,
      {
        checkpoint: (state) => {
          checkpoints.push([...state.segmentIds]);
        },
      },
    );
    expect(threadResult.segmentIds).toEqual(["t2", "t3"]);
    expect(bodies[2]).toMatchObject({ reply: { in_reply_to_tweet_id: "t2" } });
    expect(checkpoints).toEqual([["t2"], ["t2", "t3"]]);
  });

  it("resumes from checkpointed segments and clamps long posts on 403", async () => {
    const texts: string[] = [];
    const resumeFetch = mockFetch({
      "/2/tweets": async (req) => {
        const body = (await req.json()) as { text?: string };
        texts.push(body.text ?? "");
        return Response.json({ data: { id: "t2" } }, { status: 201 });
      },
    });
    const resumed = await xProvider.publish(
      { text: "a", thread: [{ text: "a" }, { text: "b" }] },
      { accessToken: "tok", xUserId: "42" },
      undefined,
      resumeFetch,
      { resume: { segmentIds: ["t1"], remoteUrl: "https://x.com/i/status/t1" } },
    );
    expect(texts).toEqual(["b"]);
    expect(resumed.segmentIds).toEqual(["t1", "t2"]);

    const refused = await xProvider
      .publish(
        { text: "a".repeat(300) },
        { accessToken: "tok", xUserId: "42" },
        undefined,
        mockFetch({ "/2/tweets": () => new Response("not permitted", { status: 403 }) }),
      )
      .catch((e) => e);
    expect(refused).toBeInstanceOf(ProviderError);
    expect((refused as ProviderError).metaPatch).toEqual({ maxCharacters: 280, longPosts: false });
  });

  it("refreshes expiring tokens and rejects 400/401 refresh failures", async () => {
    const fresh = {
      accessToken: "at",
      refreshToken: "rt",
      clientId: "CID",
      expiresAt: Date.now() + 60 * 60 * 1000,
    };
    let called = 0;
    const noCall = await xProvider.refreshIfNeeded!(
      fresh,
      mockFetch({
        "/2/oauth2/token": () => {
          called += 1;
          return Response.json({ access_token: "new" });
        },
      }),
    );
    expect(noCall.accessToken).toBe("at");
    expect(called).toBe(0);

    const rotated = await xProvider.refreshIfNeeded!(
      { ...fresh, expiresAt: Date.now() + 60_000 },
      mockFetch({
        "/2/oauth2/token": () =>
          Response.json({ access_token: "new-at", refresh_token: "new-rt", expires_in: 7200 }),
      }),
    );
    expect(rotated.accessToken).toBe("new-at");
    expect(rotated.refreshToken).toBe("new-rt");

    await expect(
      xProvider.refreshIfNeeded!(
        { ...fresh, expiresAt: Date.now() - 1000 },
        mockFetch({ "/2/oauth2/token": () => new Response("invalid_grant", { status: 400 }) }),
      ),
    ).rejects.toMatchObject({ status: 401, code: "auth" });
  });
});
