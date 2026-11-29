/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it } from "vitest";
import {
  buildZernioPostBody,
  connectUrl,
  createPost,
  estimateKeyFor,
  fromZernioPlatform,
  getPost,
  getProvider,
  isZernioAccountDead,
  isZernioConnection,
  listAccounts,
  listProfiles,
  probePublishAccess,
  providerFor,
  ProviderError,
  PublishPartialError,
  toZernioPlatform,
  validateAcrossPlatforms,
  zernioApiMessage,
  zernioHttpError,
  zernioLink,
  zernioProviderFor,
  zernioRequestId,
  ZERNIO_MAX_POLLS,
  type FetchLike,
} from "../src/index.ts";

function mockFetch(
  handlers: Record<string, (req: Request) => Response | Promise<Response>>,
  seen: Request[] = [],
): FetchLike {
  return async (input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const req = new Request(url, init);
    seen.push(req);
    for (const [key, handler] of Object.entries(handlers)) {
      if (url.includes(key)) return handler(req);
    }
    return new Response(`unmocked ${url}`, { status: 404 });
  };
}

describe("zernio domain & links", () => {
  it("maps supported platforms and parses Zernio markers", () => {
    expect(toZernioPlatform("x")).toBe("twitter");
    expect(toZernioPlatform("mastodon")).toBeNull();
    expect(fromZernioPlatform("twitter")).toBe("x");
    expect(fromZernioPlatform("instagram")).toBeNull();
    expect(isZernioConnection('{"provider":"zernio"}')).toBe(true);
    expect(isZernioConnection("{}")).toBe(false);
    expect(zernioRequestId("a:0")).toBe("a-0");
    expect(isZernioAccountDead({ needsReconnection: true })).toBe(true);
    expect(isZernioAccountDead({ isActive: true })).toBe(false);

    const url = new URL(zernioLink({ path: "/pricing", placement: "docs" }));
    expect(url.origin + url.pathname).toBe("https://zernio.link/cogsend-pricing");
    expect(url.searchParams.get("utm_content")).toBe("docs");
  });
});

describe("zernio HTTP client", () => {
  it("unwraps profiles, accounts, connectUrl, createPost, getPost, and probePublishAccess", async () => {
    const seen: Request[] = [];
    const fetchImpl = mockFetch(
      {
        "/v1/profiles": () => Response.json({ profiles: [{ _id: "p1", name: "Brand" }] }),
        "/v1/accounts?": () =>
          Response.json({ accounts: [{ _id: "a1", platform: "twitter", profileId: "p1" }] }),
        "/v1/connect/twitter": () => Response.json({ authUrl: "https://x.com/oauth?x=1" }),
        "/v1/posts/post-1": () => Response.json({ post: { _id: "post-1", status: "published" } }),
        "/v1/posts": () => Response.json({ post: { _id: "post-1", status: "publishing" } }),
      },
      seen,
    );
    expect(await listProfiles({ apiKey: "zk_1", fetchImpl })).toEqual([{ _id: "p1", name: "Brand" }]);
    expect((await listAccounts({ apiKey: "zk_1", profileId: "p1", fetchImpl })).map((a) => a._id)).toEqual([
      "a1",
    ]);
    expect(
      await connectUrl({
        apiKey: "zk_1",
        platform: "twitter",
        profileId: "p1",
        redirectUrl: "https://app.test/cb",
        fetchImpl,
      }),
    ).toBe("https://x.com/oauth?x=1");
    expect((await createPost({ apiKey: "zk_1", body: { content: "hi" }, requestId: "r1", fetchImpl }))._id).toBe(
      "post-1",
    );
    expect((await getPost({ apiKey: "zk_1", postId: "post-1", fetchImpl })).status).toBe("published");
    await expect(
      probePublishAccess({
        apiKey: "zk_1",
        fetchImpl: mockFetch({ "/v1/posts": () => Response.json({ error: "ok" }, { status: 400 }) }),
      }),
    ).resolves.toBeUndefined();
  });

  it("classifies HTTP errors accurately", () => {
    expect(zernioHttpError("create post", 401, JSON.stringify({ error: "Invalid" })).code).toBe("auth");
    expect(zernioHttpError("create post", 429, "{}").code).toBe("rate_limited");
    expect(zernioHttpError("create post", 503, "down").retryable).toBe(true);
    expect(zernioHttpError("create post", 409, "{}").message).toContain("24 hours");
    const disconn = zernioHttpError(
      "create post",
      403,
      JSON.stringify({ error: "Disconnected", code: "ACCOUNT_DISCONNECTED" }),
    );
    expect(disconn.code).toBe("auth");
    expect(zernioApiMessage(disconn)).toBe("Disconnected");
  });
});

describe("zernioProviderFor & registry", () => {
  const creds = { zernioApiKey: "zk_1", zernioAccountId: "acc-1" };
  const mediaUrlFor = (key: string) => `https://media.example/${key}`;
  const fast = { pollIntervalMs: 0, maxPolls: 3 };

  it("builds single and thread Zernio post bodies", async () => {
    const body = await buildZernioPostBody({
      platform: "x",
      accountId: "acc-1",
      content: {
        text: "one",
        thread: [{ text: "one" }, { text: "two", media: [{ storageKey: "k", mime: "image/jpeg" }] }],
      },
      mediaUrlFor,
    });
    expect(body.content).toBe("one");
    expect((body.platforms as Array<{ platformSpecificData?: { threadItems?: unknown[] } }>)[0]?.platformSpecificData?.threadItems).toHaveLength(2);
  });

  it("creates, checkpoints, polls to published, and clears dead checkpoints", async () => {
    let polls = 0;
    const fetchImpl = mockFetch({
      "/v1/posts/post-1": () => {
        polls += 1;
        return Response.json({
          post: {
            _id: "post-1",
            platforms: [
              polls < 2
                ? { platform: "twitter", accountId: "acc-1", status: "publishing" }
                : {
                    platform: "twitter",
                    accountId: "acc-1",
                    status: "published",
                    platformPostId: "1234",
                    platformPostUrl: "https://x.com/u/status/1234",
                  },
            ],
          },
        });
      },
      "/v1/posts": () => Response.json({ post: { _id: "post-1", platforms: [] } }),
    });

    const result = await zernioProviderFor("x", fast).publish(
      { text: "hello" },
      creds,
      undefined,
      fetchImpl,
      { mediaUrlFor, idempotencyKey: (i) => `target-1:${i}` },
    );
    expect(result.remotePostId).toBe("1234");
    expect(ZERNIO_MAX_POLLS).toBe(8);

    const partial = await zernioProviderFor("x", fast)
      .publish(
        { text: "hello" },
        creds,
        undefined,
        mockFetch({
          "/v1/posts/post-1": () =>
            Response.json({
              post: { _id: "post-1", platforms: [{ platform: "twitter", accountId: "acc-1", status: "publishing" }] },
            }),
          "/v1/posts": () => Response.json({ post: { _id: "post-1", platforms: [] } }),
        }),
        { mediaUrlFor },
      )
      .catch((e) => e);
    expect(partial).toBeInstanceOf(PublishPartialError);

    const cleared: unknown[] = [];
    const failed = await zernioProviderFor("x", fast)
      .publish(
        { text: "hello" },
        creds,
        undefined,
        mockFetch({
          "/v1/posts/post-1": () =>
            Response.json({
              post: {
                _id: "post-1",
                platforms: [
                  {
                    platform: "twitter",
                    accountId: "acc-1",
                    status: "failed",
                    errorCategory: "auth_expired",
                    errorMessage: "Token dead",
                  },
                ],
              },
            }),
        }),
        {
          mediaUrlFor,
          resume: { segmentIds: ["post-1"] },
          checkpoint: (s) => {
            cleared.push(s);
          },
        },
      )
      .catch((e) => e);
    expect(failed).toBeInstanceOf(ProviderError);
    expect((failed as ProviderError).code).toBe("auth");
    expect(cleared).toEqual([{ segmentIds: [], remoteUrl: null }]);
  });

  it("routes via providerFor / estimateKeyFor and validates across platforms", () => {
    expect(providerFor({ platform: "x", metaJson: '{"provider":"zernio"}' })).toBe(
      zernioProviderFor("x"),
    );
    expect(providerFor({ platform: "x", metaJson: "{}" })).toBe(getProvider("x"));
    expect(estimateKeyFor({ platform: "x", metaJson: '{"provider":"zernio"}' })).toBe("zernio");
    expect(estimateKeyFor({ platform: "x", metaJson: null })).toBe("x");

    const issues = validateAcrossPlatforms({ text: "a".repeat(305) }, ["x", "bluesky", "linkedin"]);
    expect(issues.x?.some((i) => i.code === "max_length")).toBe(true);
    expect(issues.bluesky?.some((i) => i.code === "max_length")).toBe(true);
    expect(issues.linkedin).toEqual([]);
  });
});
