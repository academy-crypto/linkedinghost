/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { joinThreadSegments, splitThreadSegments, updateSegment } from "./thread-segments.ts";

const X_POST_URL = String.raw`https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(i\/web|[A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,19})(?:\?[\w\-=&%~]*)?`;

const FULL_RE = new RegExp(`^${X_POST_URL}$`);
const TRAILING_RE = new RegExp(`${X_POST_URL}\\s*$`);
const ANY_RE = new RegExp(`${X_POST_URL}(?![\\w/])`, "g");

export type XPostRef = { id: string; handle: string | null };

export type XQuote = XPostRef & {
  visible: string;
  url: string;
  sep: string;
};

function handleOf(segment: string): string | null {
  return /^i(\/web)?$/i.test(segment) ? null : segment;
}

export function parseXPostUrl(url: string): XPostRef | null {
  const m = FULL_RE.exec((url ?? "").trim());
  return m ? { id: m[2]!, handle: handleOf(m[1]!) } : null;
}

export function trailingXQuote(text: string): XQuote | null {
  if (!text) return null;
  const m = TRAILING_RE.exec(text);
  if (!m) return null;
  if (m.index > 0 && !/\s/.test(text[m.index - 1] ?? "")) return null;
  let visible = text.slice(0, m.index);
  let sep = "";
  if (visible && /\s$/.test(visible)) {
    sep = visible.slice(-1);
    visible = visible.slice(0, -1);
  }
  return { visible, url: m[0].trimEnd(), id: m[2]!, handle: handleOf(m[1]!), sep };
}

export function attachXQuote(visible: string, url: string, sep = ""): string {
  if (visible === "" && sep === "") return url;
  return `${visible}${sep || "\n"}${url}`;
}

export function strayXPostLinks(text: string): Array<{ url: string; index: number }> {
  if (!text) return [];
  const trailingEnd = trailingXQuote(text) ? text.trimEnd().length : -1;
  const out: Array<{ url: string; index: number }> = [];
  ANY_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ANY_RE.exec(text)) !== null) {
    if (m.index > 0 && !/\s/.test(text[m.index - 1] ?? "")) continue;
    if (m.index + m[0].length !== trailingEnd) out.push({ url: m[0], index: m.index });
  }
  return out;
}

export function moveXPostLinkToEnd(text: string, index: number): string {
  ANY_RE.lastIndex = index;
  const m = ANY_RE.exec(text);
  if (!m || m.index !== index) return text;
  let start = m.index;
  let end = m.index + m[0].length;
  if (text[start - 1] === " ") start -= 1;
  else if (text[end] === " ") end += 1;
  const rest = (text.slice(0, start) + text.slice(end)).trimEnd();
  return attachXQuote(rest, m[0], rest ? "\n" : "");
}

export function swapXQuote(text: string, index: number): string {
  const quote = trailingXQuote(text);
  if (!quote) return moveXPostLinkToEnd(text, index);
  ANY_RE.lastIndex = index;
  const m = ANY_RE.exec(quote.visible);
  if (!m || m.index !== index) return text;
  const visible =
    quote.visible.slice(0, index) + quote.url + quote.visible.slice(index + m[0].length);
  return attachXQuote(visible, m[0], quote.sep);
}

export function keepXQuoteOnX(body: string, index: number): { x: string; global: string } | null {
  const segments = splitThreadSegments(body);
  const quote = trailingXQuote(segments[index] ?? "");
  if (!quote || !quote.visible.trim()) return null;
  return { x: body, global: joinThreadSegments(updateSegment(segments, index, quote.visible)) };
}

export function shareXQuote(
  globalBody: string,
  xBody: string,
  index: number,
): { global: string; xFollows: boolean } | null {
  const quote = trailingXQuote(splitThreadSegments(xBody)[index] ?? "");
  const segments = splitThreadSegments(globalBody);
  if (!quote || index >= segments.length) return null;
  const current = segments[index] ?? "";
  ANY_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ANY_RE.exec(current)) !== null) {
    if (m[2] === quote.id) return null;
  }
  const shared = attachXQuote(current, quote.url, current === "" ? "" : quote.sep || "\n");
  const global = joinThreadSegments(updateSegment(segments, index, shared));
  return { global, xFollows: sameSegments(global, xBody) };
}

function sameSegments(a: string, b: string): boolean {
  const left = splitThreadSegments(a);
  const right = splitThreadSegments(b);
  return (
    left.length === right.length &&
    left.every((s, i) => s.trimEnd() === (right[i] ?? "").trimEnd())
  );
}

export function quotedPostText(text: string): string {
  return text
    .replace(/(?:\s*(?:https?:\/\/t\.co\/|pic\.(?:twitter|x)\.com\/)[A-Za-z0-9]+)+\s*$/, "")
    .trim();
}

export type QuotableTarget = {
  status?: string;
  remoteUrl?: string | null;
  updatedAt?: string | Date | null;
  connection?: { platform?: string } | null;
  draft?: { baseBody?: string | null } | null;
};

export function quotableXPosts(
  targets: QuotableTarget[],
  limit = 8,
): Array<{ url: string; body: string; at: number }> {
  const seen = new Set<string>();
  const out: Array<{ url: string; body: string; at: number }> = [];
  for (const t of targets) {
    if (t.status !== "published" || t.connection?.platform !== "x") continue;
    const url = typeof t.remoteUrl === "string" ? t.remoteUrl.trim() : "";
    if (!parseXPostUrl(url) || seen.has(url)) continue;
    seen.add(url);
    const at = t.updatedAt ? new Date(t.updatedAt).getTime() : 0;
    out.push({ url, body: t.draft?.baseBody ?? "", at: Number.isNaN(at) ? 0 : at });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, limit);
}
