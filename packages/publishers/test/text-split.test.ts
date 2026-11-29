/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { describe, expect, it } from "vitest";
import {
  countGraphemes,
  flattenThreadBody,
  joinThreadSegments,
  MAX_AUTO_SEGMENTS,
  resolvePublishSegments,
  splitLongText,
  splitTextIntoSegments,
  splitThreadSegments,
  xWeightedLength,
} from "../src/index.ts";

const count = countGraphemes;

describe("splitLongText & splitTextIntoSegments", () => {
  it("returns empty for empty input and single segment when text fits", () => {
    expect(splitLongText("", 100, count)).toEqual([]);
    expect(splitLongText("   \n  ", 100, count)).toEqual([]);
    expect(splitLongText("hello world", 100, count)).toEqual(["hello world"]);
    expect(splitLongText("a\r\n\r\nb", 100, count)).toEqual(["a\n\nb"]);
  });

  it("honors explicit --- delimiter and blank-line paragraphs", () => {
    expect(splitLongText("one part here\n---\nsecond part here", 20, count)).toEqual([
      "one part here",
      "second part here",
    ]);
    expect(splitLongText("First paragraph here.\n\nSecond paragraph here.", 30, count)).toEqual([
      "First paragraph here.",
      "Second paragraph here.",
    ]);
    expect(splitLongText("One.\n\nTwo.", 30, count)).toEqual(["One.\n\nTwo."]);
  });

  it("packs sentences, wraps words, hard-slices CJK, and caps at MAX_AUTO_SEGMENTS", () => {
    const sentences =
      "This is sentence number one. This is sentence number two. This is sentence number three.";
    const packed = splitLongText(sentences, 60, count);
    expect(packed.length).toBeGreaterThan(1);
    for (const seg of packed) expect(count(seg)).toBeLessThanOrEqual(60);

    const words = "supercalifragilistic word ".repeat(12).trim();
    const wrapped = splitLongText(words, 40, count);
    for (const seg of wrapped) expect(count(seg)).toBeLessThanOrEqual(40);
    expect(wrapped.join(" ")).toBe(words);

    const cjk = "这是一段很长的中文文本没有空格也没有标点符号".repeat(4);
    const sliced = splitLongText(cjk, 20, count);
    for (const seg of sliced) expect(count(seg)).toBeLessThanOrEqual(20);
    expect(sliced.join("")).toBe(cjk);

    const huge = Array.from({ length: 80 }, (_, i) => `Post number ${i} text here.`).join("\n\n");
    const capped = splitLongText(huge, 40, count);
    expect(capped.length).toBe(MAX_AUTO_SEGMENTS);
    expect(capped.join(" ")).toContain("Post number 79");
  });

  it("supports platform defaults in splitTextIntoSegments", () => {
    const longUrlText = `${"a".repeat(250)} https://example.com/${"path/".repeat(20)}`;
    // On X, the URL only counts as 23, so it fits in 1 segment (250 + 1 + 23 = 274 <= 280).
    expect(splitTextIntoSegments(longUrlText, "x")).toHaveLength(1);
    expect(xWeightedLength(longUrlText)).toBe(274);
    // With numeric grapheme limit 280, it splits into 2 segments.
    expect(splitTextIntoSegments(longUrlText, 280).length).toBeGreaterThan(1);
    expect(splitTextIntoSegments("a".repeat(600), { platform: "threads" }).length).toBe(2);
  });

  it("handles thread segment join/split/flatten helpers", () => {
    const joined = joinThreadSegments(["one", "two"]);
    expect(splitThreadSegments(joined)).toEqual(["one", "two"]);
    expect(flattenThreadBody(joined)).toBe("one\n\ntwo");
    expect(resolvePublishSegments("first\n---\n\n---\nthird", (idx) => idx === 1)).toEqual([
      { text: "first", segmentIndex: 0 },
      { text: "", segmentIndex: 1 },
      { text: "third", segmentIndex: 2 },
    ]);
  });
});
