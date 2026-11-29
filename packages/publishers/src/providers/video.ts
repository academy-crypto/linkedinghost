/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { videoMixProblem } from "../domain/media-limits.ts";
import {
  factsOfMedia,
  videoIssues,
  type VideoFacts,
  type VideoRuleMeta,
} from "../domain/video-rules.ts";
import type { MediaAttachment, MediaReader, ValidationIssue } from "./types.ts";

export function isVideoAttachment(m: { mime?: string | null }): boolean {
  return (m.mime ?? "").toLowerCase().startsWith("video/");
}

export function segmentVideo(media: MediaAttachment[] | undefined): MediaAttachment | null {
  const list = media ?? [];
  return list.length === 1 && list[0] && isVideoAttachment(list[0]) ? list[0] : null;
}

export function videoFactsOf(m: MediaAttachment): VideoFacts {
  return factsOfMedia({ ...m, meta: m.video });
}

export function videoValidation(
  platform: string,
  media: MediaAttachment[] | undefined,
  meta: VideoRuleMeta | null | undefined,
  field: string,
): ValidationIssue[] {
  const list = media ?? [];
  const videos = list.filter(isVideoAttachment);
  if (!videos.length) return [];
  const mix = videoMixProblem(videos.length, list.length - videos.length);
  if (mix) return [{ field, message: mix, code: "video_mix" }];
  return videoIssues(platform, videoFactsOf(videos[0]!), meta)
    .filter((issue) => issue.level === "error")
    .map((issue) => ({ field, message: issue.message, code: "video" }));
}

export const MISSING_VIDEO_MESSAGE = "The video file is missing from storage — attach it again";

export function requireMediaReader(reader: MediaReader | undefined): MediaReader {
  if (!reader) throw new Error("Publishing a video needs the media store");
  return reader;
}

export async function readVideoSlice(
  reader: MediaReader,
  storageKey: string,
  start: number,
  end: number,
): Promise<Uint8Array> {
  const bytes = await reader.getRange(storageKey, start, end);
  if (!bytes) throw new Error(MISSING_VIDEO_MESSAGE);
  return bytes;
}

export async function storedVideoSize(reader: MediaReader, storageKey: string): Promise<number> {
  const size = await reader.size(storageKey);
  if (size == null) throw new Error(MISSING_VIDEO_MESSAGE);
  return size;
}

export function fixedLengthBody(body: ReadableStream, size: number): ReadableStream {
  const Fixed = (globalThis as { FixedLengthStream?: new (n: number) => TransformStream })
    .FixedLengthStream;
  return Fixed ? body.pipeThrough(new Fixed(size)) : body;
}

export function wrapStream(
  before: Uint8Array,
  file: ReadableStream<Uint8Array>,
  after: Uint8Array,
): ReadableStream<Uint8Array> {
  const reader = file.getReader();
  let started = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true;
        controller.enqueue(before);
        return;
      }
      const { done, value } = await reader.read();
      if (done) {
        controller.enqueue(after);
        controller.close();
        return;
      }
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

export const PART_UPLOAD_MS = 10_000;

export async function pollVideo<T>(
  opts: {
    polls: number;
    delayMs: number;
    reserve: number;
    callsLeft?: () => number;
    timeLeft?: () => number;
  },
  check: () => Promise<T | null>,
): Promise<T | null> {
  const callsLeft = opts.callsLeft ?? (() => Infinity);
  const timeLeft = opts.timeLeft ?? (() => Infinity);
  for (let poll = 0; poll < opts.polls && callsLeft() >= opts.reserve; poll++) {
    const done = await check();
    if (done !== null) return done;
    if (poll + 1 >= opts.polls || callsLeft() < opts.reserve || timeLeft() <= opts.delayMs) break;
    await new Promise((resolve) => setTimeout(resolve, opts.delayMs));
  }
  return null;
}
