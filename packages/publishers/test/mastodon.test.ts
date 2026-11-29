/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it } from "vitest";
import {
  mastodonAuthorizeUrl,
  mastodonExchangeCode,
  mastodonInstanceLimits,
  mastodonProvider,
  mastodonRegisterApp,
  mastodonWeightedLength,
  parsePollConfig,
  sanitizeMastodonInstanceUrl,
  validateMastodonText,
  validatePollConfig,
  waitForMastodonMedia,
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

describe("mastodon validation, polls & instance guard", () => {
  it("counts URLs as 23 and spoilerText toward character limit", () => {
    expect(mastodonWeightedLength("See https://example.com/very/long/url/here")).toBe(4 + 23);
    expect(validateMastodonText("a".repeat(500)).ok).toBe(true);
    expect(validateMastodonText("a".repeat(501)).ok).toBe(false);
    const issues = mastodonProvider.validate(
      { text: "body text", options: { spoilerText: "w".repeat(495) } },
      { maxCharacters: 500 },
    );
    expect(issues.map((i) => i.code)).toContain("max_length");
  });

  it("validates polls and rejects poll combined with media", () => {
    expect(validatePollConfig({ options: [" yes ", "no"], expiresIn: 3600 })).toEqual({
      ok: true,
      config: { options: ["yes", "no"], expiresIn: 3600, multiple: undefined, hideTotals: undefined },
    });
    expect(parsePollConfig({ options: ["only"], expiresIn: 3600 })).toBeNull();
    expect(
      mastodonProvider.validate({
        text: "x",
        media: [{ bytes: new Uint8Array([1]), mime: "image/png" }],
        options: { poll: { options: ["a", "b"], expiresIn: 3600 } },
      })[0]?.code,
    ).toBe("poll_with_media");
  });

  it("blocks private hosts and cleartext http unless allowLocal", () => {
    expect(sanitizeMastodonInstanceUrl("mastodon.social")).toBe("https://mastodon.social");
    expect(() => sanitizeMastodonInstanceUrl("http://127.0.0.1")).toThrow();
    expect(sanitizeMastodonInstanceUrl("http://127.0.0.1:3000", true)).toBe("http://127.0.0.1:3000");
  });
});

describe("mastodonProvider.publish & OAuth helpers", () => {
  it("publishes status, polls on first post only, threads and resumes with Idempotency-Key", async () => {
    const seen: Array<{ body: Record<string, unknown>; key: string | null }> = [];
    let n = 0;
    const fetchImpl = mockFetch({
      "/api/v1/statuses": async (req) => {
        n += 1;
        seen.push({
          body: (await req.json()) as Record<string, unknown>,
          key: req.headers.get("Idempotency-Key"),
        });
        return Response.json({ id: `s${n}`, url: `https://mastodon.test/@u/s${n}` });
      },
    });
    const poll = { options: ["yes", "no"], expiresIn: 3600 };
    const result = await mastodonProvider.publish(
      { text: "pick", thread: [{ text: "pick", options: { poll } }, { text: "more" }] },
      { accessToken: "tok", instanceUrl: "https://mastodon.test" },
      undefined,
      fetchImpl,
      { idempotencyKey: (i) => `t:${i}` },
    );
    expect(result.segmentIds).toEqual(["s1", "s2"]);
    expect(seen[0]!.key).toBe("t:0");
    expect(seen[0]!.body.poll).toBeDefined();
    expect(seen[1]!.body.poll).toBeUndefined();
    expect(seen[1]!.body.in_reply_to_id).toBe("s1");
  });

  it("polls 206 media until 200", async () => {
    let polls = 0;
    await waitForMastodonMedia(
      "https://mastodon.test",
      "t",
      "m-1",
      mockFetch({
        "/api/v1/media/": () => {
          polls += 1;
          return polls < 3 ? new Response("{}", { status: 206 }) : Response.json({ id: "m-1" });
        },
      }),
      { attempts: 5, delayMs: 0 },
    );
    expect(polls).toBe(3);
  });

  it("registers app, exchanges code, and reads instance limits", async () => {
    const fetchImpl = mockFetch({
      "/api/v1/apps": () => Response.json({ client_id: "cid", client_secret: "csec" }),
      "/oauth/token": () => Response.json({ access_token: "at" }),
      "/api/v1/accounts/verify_credentials": () =>
        Response.json({ username: "u", display_name: "User", avatar: "https://a/x.png", acct: "u" }),
      "/api/v2/instance": () =>
        Response.json({
          configuration: {
            statuses: { max_characters: 1000 },
            media_attachments: { video_size_limit: 50_000_000 },
          },
        }),
    });
    const app = await mastodonRegisterApp("https://mastodon.test", "https://app.test", fetchImpl);
    expect(app.clientId).toBe("cid");
    expect(mastodonAuthorizeUrl("https://mastodon.test", "cid", "https://app.test", "st")).toContain(
      "client_id=cid",
    );
    const exchanged = await mastodonExchangeCode(
      "https://mastodon.test",
      "cid",
      "csec",
      "code",
      "https://app.test",
      fetchImpl,
    );
    expect(exchanged.maxCharacters).toBe(1000);
    expect(exchanged.videoSizeLimit).toBe(50_000_000);
    expect(await mastodonInstanceLimits("https://mastodon.test", fetchImpl)).toEqual({
      maxCharacters: 1000,
      videoSizeLimit: 50_000_000,
    });
  });
});
