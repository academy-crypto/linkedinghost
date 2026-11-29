/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it } from "vitest";
import {
  fetchOgImage,
  fetchOpenGraph,
  OG_HTML_MAX_BYTES,
  parseOpenGraphHtml,
  type FetchLike,
} from "../src/index.ts";

describe("parseOpenGraphHtml", () => {
  it("prefers og: tags over twitter/title fallback and blocks private image hosts", () => {
    const html = `
      <html><head>
      <title>Fallback</title>
      <meta property="og:title" content="Alex's Blog &amp; Notes" />
      <meta property="og:description" content="OG Desc" />
      <meta property="og:image" content="/img/og.png" />
      <meta property="og:site_name" content="Example" />
      </head></html>`;
    const og = parseOpenGraphHtml(html, "https://example.com/page");
    expect(og.title).toBe("Alex's Blog & Notes");
    expect(og.description).toBe("OG Desc");
    expect(og.image).toBe("https://example.com/img/og.png");
    expect(og.siteName).toBe("Example");

    const privateImg = parseOpenGraphHtml(
      `<meta property="og:image" content="http://127.0.0.1/x.png" />`,
      "https://example.com/",
    );
    expect(privateImg.image).toBeNull();
  });
});

describe("OpenGraph SSRF & size hardening", () => {
  it("rejects invalid URLs and blocks redirects to private/metadata hosts", async () => {
    const dummy: FetchLike = async () => new Response("x", { status: 200 });
    const badErr = await fetchOpenGraph("not a url", dummy).then(
      () => null,
      (e: unknown) => e as { status?: number },
    );
    expect(badErr?.status).toBe(400);

    const evil: FetchLike = async (input) => {
      if (String(input).includes("public.test")) {
        return new Response("", {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        });
      }
      return new Response("secret", { status: 200, headers: { "Content-Type": "text/html" } });
    };
    const ssrfErr = await fetchOpenGraph("https://public.test/x", evil).then(
      () => null,
      (e: unknown) => e as { status?: number },
    );
    expect(ssrfErr?.status).toBe(400);

    const imgEvil: FetchLike = async (input) => {
      if (String(input).includes("cdn.test")) {
        return new Response("", {
          status: 302,
          headers: { location: "http://127.0.0.1/evil.png" },
        });
      }
      return new Response(new Uint8Array([1, 2, 3]) as unknown as BodyInit, {
        headers: { "Content-Type": "image/png" },
      });
    };
    expect(await fetchOgImage("https://cdn.test/og.png", imgEvil)).toBeNull();
  });

  it("caps oversized HTML and streamed OG images", async () => {
    const tooBig: FetchLike = async () =>
      new Response("x", {
        status: 200,
        headers: {
          "content-type": "text/html",
          "content-length": String(OG_HTML_MAX_BYTES + 1),
        },
      });
    const htmlErr = await fetchOpenGraph("https://public.test/big", tooBig).then(
      () => null,
      (e: unknown) => e as { status?: number; message?: string },
    );
    expect(htmlErr?.status).toBe(400);
    expect(htmlErr?.message).toMatch(/too large/i);

    const chunk = new Uint8Array(64 * 1024).fill(1);
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(ctrl) {
        ctrl.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const hugeImg: FetchLike = async () =>
      new Response(stream, { status: 200, headers: { "Content-Type": "image/png" } });
    expect(await fetchOgImage("https://public.test/huge.png", hugeImg)).toBeNull();
    expect(cancelled).toBe(true);
  });
});
