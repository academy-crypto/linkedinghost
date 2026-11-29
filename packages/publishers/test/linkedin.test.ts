/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it, vi } from "vitest";
import {
  classifyProviderError,
  escapeLittleText,
  LINKEDIN_MAX_CHARS,
  LINKEDIN_MAX_IMAGE_BYTES,
  LINKEDIN_MAX_IMAGES,
  LINKEDIN_VERSION,
  linkedinPostUrl,
  linkedinProvider,
  ProviderError,
  validateLinkedinText,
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

const PNG_1x1 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde,
]);

const OG_HTML = `<html><head>
<meta property="og:title" content="Example Article" />
<meta property="og:description" content="An example description" />
<meta property="og:image" content="https://example.com/og.png" />
</head></html>`;

describe("LinkedIn constants & URLs", () => {
  it("exports expected LinkedIn 202609 version and limits", () => {
    expect(LINKEDIN_VERSION).toBe("202609");
    expect(LINKEDIN_MAX_CHARS).toBe(3000);
    expect(LINKEDIN_MAX_IMAGES).toBe(4);
    expect(LINKEDIN_MAX_IMAGE_BYTES).toBe(8_000_000);
  });

  it("builds permalink from URN and returns null on empty", () => {
    expect(linkedinPostUrl("urn:li:share:123")).toBe(
      "https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A123/",
    );
    expect(linkedinPostUrl("")).toBeNull();
  });
});

describe("escapeLittleText", () => {
  it("escapes every reserved character while keeping hashtags", () => {
    expect(escapeLittleText("Launch (beta) today")).toBe("Launch \\(beta\\) today");
    expect(escapeLittleText("a|b{c}@d[e]<f>*g_h~i\\j")).toBe(
      "a\\|b\\{c\\}\\@d\\[e\\]\\<f\\>\\*g\\_h\\~i\\\\j",
    );
    expect(escapeLittleText("#launch day and #2026")).toBe("#launch day and #2026");
    expect(escapeLittleText("Ship it\n#café")).toBe("Ship it\n#café");
    expect(escapeLittleText("issue #")).toBe("issue \\#");
    expect(escapeLittleText("C# and https://x.test/a#b")).toBe("C\\# and https://x.test/a\\#b");
    expect(escapeLittleText("plain text, nothing reserved.")).toBe("plain text, nothing reserved.");
  });
});

describe("LinkedIn limits & validation", () => {
  it("accepts 3000 graphemes and rejects 3001", () => {
    expect(validateLinkedinText("a".repeat(3000)).ok).toBe(true);
    const over = validateLinkedinText("a".repeat(3001));
    expect(over.ok).toBe(false);
    expect(over.message).toContain("3001 / 3000");
  });

  it("flattens threads and applies text & 4-image limits to the combined post", () => {
    expect(
      linkedinProvider.validate({
        text: "a",
        thread: [{ text: "a" }, { text: "b", media: [{ mime: "image/png", size: 10 }] }],
      }),
    ).toEqual([]);

    const long = linkedinProvider.validate({
      text: "",
      thread: [{ text: "a".repeat(2000) }, { text: "b".repeat(1500) }],
    });
    expect(long.some((i) => i.code === "max_length")).toBe(true);

    const image = { bytes: new Uint8Array([1]), mime: "image/png", size: 10 };
    const many = linkedinProvider.validate({
      text: "",
      thread: [
        { text: "a", media: [image, image, image] },
        { text: "b", media: [image, image] },
      ],
    });
    expect(many.some((i) => i.code === "max_images")).toBe(true);
  });

  it("rejects empty, webp, oversized images, mixed video+images, and non-mp4", () => {
    expect(linkedinProvider.validate({ text: "   " }).some((i) => i.code === "empty")).toBe(true);

    const webp = linkedinProvider.validate({
      text: "hi",
      media: [{ bytes: new Uint8Array([1]), mime: "image/webp", size: 10 }],
    });
    expect(webp.some((i) => i.code === "mime")).toBe(true);

    const big = linkedinProvider.validate({
      text: "hi",
      media: [{ bytes: new Uint8Array([1]), mime: "image/png", size: 8_000_001 }],
    });
    expect(big.some((i) => i.code === "max_image_bytes")).toBe(true);

    const mixed = linkedinProvider.validate({
      text: "x",
      media: [
        { mime: "video/mp4", size: 100_000 },
        { mime: "image/png", size: 10 },
      ],
    });
    expect(mixed.some((i) => i.code === "video_with_images")).toBe(true);

    const nonMp4 = linkedinProvider.validate({
      text: "x",
      media: [{ mime: "video/webm", size: 100_000 }],
    });
    expect(nonMp4.some((i) => i.code === "mime")).toBe(true);
  });
});

describe("linkedinProvider.publish", () => {
  const creds = { accessToken: "tok", personUrn: "urn:li:person:abc" };

  it("publishes single image with owner-only initializeUpload and escaped commentary", async () => {
    const posts: Record<string, unknown>[] = [];
    const headersSeen: Record<string, string>[] = [];
    const fetchImpl = mockFetch({
      "/rest/images?action=initializeUpload": async (req) => {
        headersSeen.push({
          version: req.headers.get("LinkedIn-Version") ?? "",
          restli: req.headers.get("X-Restli-Protocol-Version") ?? "",
        });
        const body = (await req.json()) as { initializeUploadRequest: Record<string, unknown> };
        expect(Object.keys(body.initializeUploadRequest)).toEqual(["owner"]);
        expect(body.initializeUploadRequest.owner).toBe("urn:li:person:abc");
        return Response.json({
          value: { uploadUrl: "https://upload.test/img1", image: "urn:li:image:IMG1" },
        });
      },
      "upload.test/img1": () => new Response("", { status: 201 }),
      "/rest/posts": async (req) => {
        headersSeen.push({
          version: req.headers.get("LinkedIn-Version") ?? "",
          restli: req.headers.get("X-Restli-Protocol-Version") ?? "",
        });
        posts.push((await req.json()) as Record<string, unknown>);
        return new Response(JSON.stringify({ id: "urn:li:share:123" }), {
          status: 201,
          headers: { "x-restli-id": "urn:li:share:123", "Content-Type": "application/json" },
        });
      },
    });

    const result = await linkedinProvider.publish(
      {
        text: "One (1) image #tag",
        media: [{ bytes: new Uint8Array([1, 2]), mime: "image/png", size: 2, alt: "  A kite  " }],
      },
      creds,
      undefined,
      fetchImpl,
    );

    expect(result.remotePostId).toBe("urn:li:share:123");
    expect(result.remoteUrl).toBe("https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A123/");
    expect(headersSeen).toEqual([
      { version: "202609", restli: "2.0.0" },
      { version: "202609", restli: "2.0.0" },
    ]);
    expect(posts[0]?.commentary).toBe("One \\(1\\) image #tag");
    expect(posts[0]?.content).toEqual({
      media: { id: "urn:li:image:IMG1", altText: "A kite" },
    });
  });

  it("publishes multiImage when 2..4 images are attached", async () => {
    const posts: Record<string, unknown>[] = [];
    let n = 0;
    const fetchImpl = mockFetch({
      "/rest/images?action=initializeUpload": async () => {
        n += 1;
        return Response.json({
          value: { uploadUrl: `https://upload.test/img${n}`, image: `urn:li:image:IMG${n}` },
        });
      },
      "upload.test/img": () => new Response("", { status: 201 }),
      "/rest/posts": async (req) => {
        posts.push((await req.json()) as Record<string, unknown>);
        return new Response(null, {
          status: 201,
          headers: { "x-restli-id": "urn:li:share:multi" },
        });
      },
    });

    const img = (alt?: string) => ({
      bytes: new Uint8Array([1, 2]),
      mime: "image/jpeg",
      size: 2,
      alt,
    });

    const result = await linkedinProvider.publish(
      { text: "Gallery", media: [img("first"), img()] },
      creds,
      undefined,
      fetchImpl,
    );
    expect(result.remotePostId).toBe("urn:li:share:multi");
    expect(posts[0]?.content).toEqual({
      multiImage: {
        images: [{ id: "urn:li:image:IMG1", altText: "first" }, { id: "urn:li:image:IMG2" }],
      },
    });
  });

  it("attaches OG article card with thumbnail for URL-only posts and suppresses it when media exists", async () => {
    const contents: unknown[] = [];
    const fetchImpl = mockFetch({
      "example.com/article": () =>
        new Response(OG_HTML, { headers: { "Content-Type": "text/html" } }),
      "example.com/og.png": () =>
        new Response(PNG_1x1 as unknown as BodyInit, { headers: { "Content-Type": "image/png" } }),
      "/rest/images?action=initializeUpload": () =>
        Response.json({ value: { uploadUrl: "https://up.test/i", image: "urn:li:image:THUMB" } }),
      "up.test/i": () => new Response("", { status: 201 }),
      "/rest/posts": async (req) => {
        const body = (await req.json()) as { content?: unknown };
        contents.push(body.content);
        return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:og" } });
      },
    });

    await linkedinProvider.publish(
      { text: "Read https://example.com/article" },
      creds,
      undefined,
      fetchImpl,
    );
    expect(contents[0]).toEqual({
      article: {
        source: "https://example.com/article",
        title: "Example Article",
        description: "An example description",
        thumbnail: "urn:li:image:THUMB",
      },
    });

    await linkedinProvider.publish(
      {
        text: "See https://example.com/article",
        media: [{ bytes: new Uint8Array([1]), mime: "image/png", size: 1 }],
      },
      creds,
      undefined,
      fetchImpl,
    );
    expect((contents[1] as { media?: unknown; article?: unknown }).media).toBeTruthy();
    expect((contents[1] as { article?: unknown }).article).toBeUndefined();
  });

  it("handles checkpoint and resume without double posting", async () => {
    const recorded: Array<{ segmentIds: string[]; remoteUrl?: string | null }> = [];
    const result = await linkedinProvider.publish(
      { text: "checkpointed" },
      creds,
      undefined,
      mockFetch({
        "/rest/posts": async () =>
          new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:7" } }),
      }),
      { checkpoint: (state) => void recorded.push(state) },
    );
    expect(recorded).toEqual([
      {
        segmentIds: ["urn:li:share:7"],
        remoteUrl: "https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A7/",
      },
    ]);

    const resumed = await linkedinProvider.publish(
      { text: "checkpointed" },
      creds,
      undefined,
      async () => {
        throw new Error("must not call network on resume");
      },
      {
        resume: {
          segmentIds: ["urn:li:share:7"],
          remoteUrl: result.remoteUrl ?? null,
        },
      },
    );
    expect(resumed).toEqual({
      remotePostId: "urn:li:share:7",
      remoteUrl: "https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A7/",
    });
  });

  it("does not invent an id when LinkedIn omits x-restli-id and body id", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = await linkedinProvider.publish(
        { text: "no id" },
        creds,
        undefined,
        mockFetch({
          "/rest/posts": async () =>
            new Response(JSON.stringify({}), {
              status: 201,
              headers: { "Content-Type": "application/json" },
            }),
        }),
      );
      expect(result.remotePostId).toBeUndefined();
      expect(result.remoteUrl).toBeUndefined();
      expect(errSpy).toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
    }
  });
});

describe("LinkedIn error classification (401 / 403 / 429 / timeout unconfirmed)", () => {
  const creds = { accessToken: "tok", personUrn: "urn:li:person:abc" };

  it("classifies 401 as auth (non-retryable), 403 as forbidden (non-retryable), 429 as rate_limited (retryable)", async () => {
    for (const [status, expectedCode, expectedRetryable] of [
      [401, "auth", false],
      [403, "forbidden", false],
      [429, "rate_limited", true],
    ] as const) {
      const fetchImpl = mockFetch({
        "/rest/posts": async () => new Response("err body", { status }),
      });
      const err = await linkedinProvider
        .publish({ text: "hi" }, creds, undefined, fetchImpl)
        .catch((e: unknown) => e);
      expect(classifyProviderError(err)).toEqual({
        status,
        code: expectedCode,
        retryable: expectedRetryable,
      });
    }
  });

  it("turns network/timeout errors on /rest/posts into unconfirmedPostError (non-retryable)", async () => {
    const err = await linkedinProvider
      .publish({ text: "no answer" }, creds, undefined, async () => {
        throw Object.assign(new Error("Provider request timed out"), { status: 504 });
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({
      code: "unconfirmed",
      retryable: false,
    });
    expect((err as Error).message).toContain("may have been published");
    expect(classifyProviderError(err)).toEqual({
      status: undefined,
      code: "unconfirmed",
      retryable: false,
    });
  });

  it("throws auth ProviderError when accessToken or personUrn is missing", async () => {
    await expect(
      linkedinProvider.publish({ text: "hi" }, {}, undefined, mockFetch({})),
    ).rejects.toMatchObject({ code: "auth", retryable: false });

    await expect(
      linkedinProvider.publish({ text: "hi" }, { accessToken: "tok" }, undefined, mockFetch({})),
    ).rejects.toMatchObject({ code: "auth", retryable: false });
  });
});
