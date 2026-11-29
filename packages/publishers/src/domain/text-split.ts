/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import type { PlatformId } from "./platforms.ts";
import { THREAD_DELIMITER } from "./thread-segments.ts";
import {
  countGraphemes,
  LINKEDIN_MAX_CHARS,
  mastodonWeightedLength,
  THREADS_MAX_CHARS,
  X_MAX_CHARS,
  xWeightedLength,
} from "./validation/text.ts";

/**
 * Split pasted text into thread segments that each fit a per-post character
 * cap. Split points, best first: explicit `---` delimiter, blank-line
 * paragraphs, sentence boundaries, then word wraps. A single unbreakable run
 * (URL, CJK without spaces) is hard-sliced at grapheme boundaries.
 *
 * Lossy on purpose about whitespace: joined sentences get single spaces, and
 * a paragraph that fits a post keeps its own post.
 */
export const MAX_AUTO_SEGMENTS = 30;

/** Grapheme iterator with Intl.Segmenter, falling back to code points. */
function graphemes(text: string): string[] {
  try {
    return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map(
      (s) => s.segment,
    );
  } catch {
    // Old runtimes without Intl.Segmenter: code points (splits ZWJ emoji).
    return [...text];
  }
}

function hardSliceByCount(text: string, maxChars: number, count: (s: string) => number): string[] {
  const parts: string[] = [];
  let current = "";
  for (const g of graphemes(text)) {
    if (current && count(current + g) > maxChars) {
      parts.push(current);
      current = g;
    } else {
      current += g;
    }
  }
  if (current) parts.push(current);
  return parts;
}

export function splitLongText(
  text: string,
  maxChars: number,
  count: (s: string) => number,
): string[] {
  const trimmed = (text || "").replace(/\r\n/g, "\n").trim();
  if (!trimmed) return [];
  if (count(trimmed) <= maxChars) return [trimmed];

  // 1) An explicit delimiter is user intent — always honor it.
  let blocks = trimmed.includes(THREAD_DELIMITER) ? trimmed.split(THREAD_DELIMITER) : [trimmed];
  // 2) Paragraph breaks are the next best split point.
  blocks = blocks.flatMap((b) => b.split(/\n{2,}/));

  const out: string[] = [];
  let current = "";
  const flush = () => {
    const t = current.trim();
    if (t) out.push(t);
    current = "";
  };

  for (const block of blocks) {
    const t = block.trim();
    if (!t) continue;
    const merged = current ? `${current}\n\n${t}` : t;
    if (count(merged) <= maxChars) {
      current = merged;
      continue;
    }
    flush();
    // Sentence-ish boundaries (newlines act as boundaries too).
    const sentences = t.match(/[^.!?\n]+[.!?]+["')\]]*\s*|[^.!?\n]+/g) ?? [t];
    for (const raw of sentences) {
      const sentence = raw.trim();
      if (!sentence) continue;
      const candidate = current ? `${current} ${sentence}` : sentence;
      if (count(candidate) <= maxChars) {
        current = candidate;
        continue;
      }
      flush();
      if (count(sentence) <= maxChars) {
        current = sentence;
        continue;
      }
      // Sentence alone exceeds a post: wrap on words.
      for (const word of sentence.split(/\s+/)) {
        const withWord = current ? `${current} ${word}` : word;
        if (count(withWord) <= maxChars) {
          current = withWord;
          continue;
        }
        flush();
        if (count(word) <= maxChars) {
          current = word;
        } else {
          // One run longer than a whole post (URL/CJK): hard slice.
          const pieces = hardSliceByCount(word, maxChars, count);
          for (let i = 0; i < pieces.length; i++) {
            const piece = pieces[i]!;
            if (i < pieces.length - 1) out.push(piece);
            else current = piece;
          }
        }
      }
    }
    flush();
  }
  flush();

  if (!out.length) return [trimmed];
  // Safety valve for pathological pastes: keep everything; the tail post may
  // stay over the cap (the gauge shows it) rather than dropping text.
  if (out.length > MAX_AUTO_SEGMENTS) {
    const head = out.slice(0, MAX_AUTO_SEGMENTS - 1);
    head.push(out.slice(MAX_AUTO_SEGMENTS - 1).join("\n\n"));
    return head;
  }
  return out;
}

const PLATFORM_SPLIT_DEFAULTS: Record<
  PlatformId,
  { maxChars: number; count: (s: string) => number }
> = {
  x: { maxChars: X_MAX_CHARS, count: xWeightedLength },
  threads: { maxChars: THREADS_MAX_CHARS, count: countGraphemes },
  bluesky: { maxChars: 300, count: countGraphemes },
  mastodon: { maxChars: 500, count: mastodonWeightedLength },
  linkedin: { maxChars: LINKEDIN_MAX_CHARS, count: countGraphemes },
};

export interface SplitTextOptions {
  platform?: PlatformId;
  maxChars?: number;
  count?: (segment: string) => number;
}

/**
 * Convenience wrapper around `splitLongText` that accepts a platform id,
 * explicit character limit, or options object and defaults to platform-native
 * length rules (X weighted length, Mastodon URL-weighted length, or graphemes).
 */
export function splitTextIntoSegments(
  text: string,
  platformOrLimit: PlatformId | number | SplitTextOptions = "x",
  countFn?: (segment: string) => number,
): string[] {
  if (typeof platformOrLimit === "number") {
    return splitLongText(text, platformOrLimit, countFn ?? countGraphemes);
  }
  if (typeof platformOrLimit === "string") {
    const defaults = PLATFORM_SPLIT_DEFAULTS[platformOrLimit];
    return splitLongText(text, defaults.maxChars, countFn ?? defaults.count);
  }
  const defaults = platformOrLimit.platform
    ? PLATFORM_SPLIT_DEFAULTS[platformOrLimit.platform]
    : { maxChars: X_MAX_CHARS, count: countGraphemes };
  const maxChars = platformOrLimit.maxChars ?? defaults.maxChars;
  const count = platformOrLimit.count ?? countFn ?? defaults.count;
  return splitLongText(text, maxChars, count);
}
