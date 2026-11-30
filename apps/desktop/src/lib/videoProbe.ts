/**
 * Pure TypeScript ISO-BMFF (MP4) metadata probe + optional browser cover frame extractor.
 * Reads container boxes via `Blob.slice` without loading the entire video into memory.
 */

export interface VideoProbeResult {
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  codec: string | null;
  hasAudio: boolean;
  fastStart: boolean | null;
  coverBlob?: Blob;
}

interface BoxHeader {
  type: string;
  size: number;
  headerSize: number;
}

const MAX_TOP_LEVEL_BOXES = 2048;
const MAX_MOOV_BYTES = 32 * 1024 * 1024; // 32 MiB safety cap
const COVER_MAX_DIMENSION = 1280;
const COVER_EXTRACT_TIMEOUT_MS = 2500;

const VIDEO_CODEC_MAP: Record<string, string> = {
  avc1: "avc",
  avc2: "avc",
  avc3: "avc",
  avc4: "avc",
  hvc1: "hevc",
  hev1: "hevc",
  av01: "av1",
  vp09: "vp9",
  vp08: "vp8",
  mp4v: "mp4v",
};

const AUDIO_FORMATS = new Set(["mp4a", "Opus", "ac-3", "ec-3", "alac", "fLaC", "mlpa"]);

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

function readUint64AsNumber(view: DataView, offset: number): number {
  const high = view.getUint32(offset);
  const low = view.getUint32(offset + 4);
  return high * 2 ** 32 + low;
}

function parseBoxHeader(bytes: Uint8Array, offset: number, containerEnd: number): BoxHeader | null {
  if (offset + 8 > containerEnd) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rawSize = view.getUint32(offset);
  const type = readFourCC(bytes, offset + 4);

  if (rawSize === 1) {
    if (offset + 16 > containerEnd) return null;
    const largeSize = readUint64AsNumber(view, offset + 8);
    if (!Number.isFinite(largeSize) || largeSize < 16) return null;
    return { type, size: largeSize, headerSize: 16 };
  }

  if (rawSize === 0) {
    const remaining = containerEnd - offset;
    return remaining >= 8 ? { type, size: remaining, headerSize: 8 } : null;
  }

  if (rawSize < 8) return null;
  return { type, size: rawSize, headerSize: 8 };
}

function iterChildBoxes(
  bytes: Uint8Array,
  start: number,
  end: number,
  visitor: (type: string, payloadStart: number, payloadEnd: number) => void,
): void {
  let offset = start;
  let guard = 0;
  while (offset + 8 <= end && guard++ < MAX_TOP_LEVEL_BOXES) {
    const header = parseBoxHeader(bytes, offset, end);
    if (!header) break;
    const boxEnd = Math.min(end, offset + header.size);
    const payloadStart = offset + header.headerSize;
    if (payloadStart <= boxEnd) {
      visitor(header.type, payloadStart, boxEnd);
    }
    if (boxEnd <= offset) break;
    offset = boxEnd;
  }
}

function parseMvhd(bytes: Uint8Array, start: number, end: number): number | null {
  if (start + 4 > end) return null;
  const version = bytes[start]!;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (version === 0) {
    if (start + 20 > end) return null;
    const timescale = view.getUint32(start + 12);
    const duration = view.getUint32(start + 16);
    if (timescale > 0 && duration > 0) {
      return Math.round((duration / timescale) * 1000) / 1000;
    }
    return null;
  }

  if (version === 1) {
    if (start + 32 > end) return null;
    const timescale = view.getUint32(start + 20);
    const duration = readUint64AsNumber(view, start + 24);
    if (timescale > 0 && duration > 0 && Number.isFinite(duration)) {
      return Math.round((duration / timescale) * 1000) / 1000;
    }
  }

  return null;
}

function parseTkhd(
  bytes: Uint8Array,
  start: number,
  end: number,
): { width: number | null; height: number | null } {
  if (start + 4 > end) return { width: null, height: null };
  const version = bytes[start]!;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dimOffset = version === 1 ? start + 88 : version === 0 ? start + 76 : -1;
  if (dimOffset < 0 || dimOffset + 8 > end) {
    return { width: null, height: null };
  }
  const width = Math.round(view.getUint32(dimOffset) / 65536);
  const height = Math.round(view.getUint32(dimOffset + 4) / 65536);
  return {
    width: width > 0 ? width : null,
    height: height > 0 ? height : null,
  };
}

function parseMdhd(bytes: Uint8Array, start: number, end: number): number | null {
  if (start + 4 > end) return null;
  const version = bytes[start]!;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (version === 0 && start + 20 <= end) {
    const timescale = view.getUint32(start + 12);
    const duration = view.getUint32(start + 16);
    if (timescale > 0 && duration > 0) {
      return Math.round((duration / timescale) * 1000) / 1000;
    }
  } else if (version === 1 && start + 32 <= end) {
    const timescale = view.getUint32(start + 20);
    const duration = readUint64AsNumber(view, start + 24);
    if (timescale > 0 && duration > 0 && Number.isFinite(duration)) {
      return Math.round((duration / timescale) * 1000) / 1000;
    }
  }
  return null;
}

function parseHdlr(bytes: Uint8Array, start: number, end: number): string | null {
  if (start + 12 > end) return null;
  return readFourCC(bytes, start + 8);
}

function parseStsd(
  bytes: Uint8Array,
  start: number,
  end: number,
): { format: string | null; width: number | null; height: number | null } {
  if (start + 16 > end) return { format: null, width: null, height: null };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entryCount = view.getUint32(start + 4);
  if (entryCount < 1) return { format: null, width: null, height: null };

  const entryStart = start + 8;
  const entryHeader = parseBoxHeader(bytes, entryStart, end);
  if (!entryHeader) return { format: null, width: null, height: null };

  const format = entryHeader.type;
  let width: number | null = null;
  let height: number | null = null;
  if (entryStart + 36 <= end) {
    const w = view.getUint16(entryStart + 32);
    const h = view.getUint16(entryStart + 34);
    if (w > 0 && h > 0) {
      width = w;
      height = h;
    }
  }

  return { format, width, height };
}

interface ParsedMoov {
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  codec: string | null;
  hasAudio: boolean;
}

function parseMoovBox(bytes: Uint8Array): ParsedMoov {
  let mvhdDuration: number | null = null;
  let fallbackDuration: number | null = null;
  let videoWidth: number | null = null;
  let videoHeight: number | null = null;
  let videoCodec: string | null = null;
  let hasAudio = false;

  iterChildBoxes(bytes, 0, bytes.length, (type, pStart, pEnd) => {
    if (type === "mvhd") {
      const dur = parseMvhd(bytes, pStart, pEnd);
      if (dur !== null) mvhdDuration = dur;
      return;
    }

    if (type !== "trak") return;

    let tkhdDims: { width: number | null; height: number | null } = { width: null, height: null };
    let handlerType: string | null = null;
    let mdhdDuration: number | null = null;
    let stsdInfo: { format: string | null; width: number | null; height: number | null } = {
      format: null,
      width: null,
      height: null,
    };

    iterChildBoxes(bytes, pStart, pEnd, (tType, tStart, tEnd) => {
      if (tType === "tkhd") {
        tkhdDims = parseTkhd(bytes, tStart, tEnd);
        return;
      }
      if (tType !== "mdia") return;

      iterChildBoxes(bytes, tStart, tEnd, (mType, mStart, mEnd) => {
        if (mType === "hdlr") {
          handlerType = parseHdlr(bytes, mStart, mEnd);
        } else if (mType === "mdhd") {
          mdhdDuration = parseMdhd(bytes, mStart, mEnd);
        } else if (mType === "minf") {
          iterChildBoxes(bytes, mStart, mEnd, (minfType, minfStart, minfEnd) => {
            if (minfType !== "stbl") return;
            iterChildBoxes(bytes, minfStart, minfEnd, (sType, sStart, sEnd) => {
              if (sType === "stsd") {
                stsdInfo = parseStsd(bytes, sStart, sEnd);
              }
            });
          });
        }
      });
    });

    const isAudioTrack =
      handlerType === "soun" || (stsdInfo.format !== null && AUDIO_FORMATS.has(stsdInfo.format));
    if (isAudioTrack) {
      hasAudio = true;
    }

    const isVideoTrack =
      handlerType === "vide" ||
      (stsdInfo.format !== null && stsdInfo.format in VIDEO_CODEC_MAP) ||
      (!isAudioTrack && tkhdDims.width !== null && tkhdDims.height !== null);

    if (isVideoTrack) {
      if (videoWidth === null) videoWidth = tkhdDims.width ?? stsdInfo.width;
      if (videoHeight === null) videoHeight = tkhdDims.height ?? stsdInfo.height;
      if (videoCodec === null && stsdInfo.format) {
        videoCodec = VIDEO_CODEC_MAP[stsdInfo.format] ?? stsdInfo.format;
      }
      if (fallbackDuration === null && mdhdDuration !== null) {
        fallbackDuration = mdhdDuration;
      }
    }
  });

  return {
    durationSeconds: mvhdDuration ?? fallbackDuration,
    width: videoWidth,
    height: videoHeight,
    codec: videoCodec,
    hasAudio,
  };
}

/**
 * Inspects an MP4 `Blob`/`File` using `slice()` calls to read `ftyp`/`moov` boxes
 * without loading large media payloads (`mdat`) into memory.
 */
export async function probeIsoBmff(
  file: Blob,
): Promise<Omit<VideoProbeResult, "coverBlob">> {
  const empty: Omit<VideoProbeResult, "coverBlob"> = {
    durationSeconds: null,
    width: null,
    height: null,
    codec: null,
    hasAudio: false,
    fastStart: null,
  };

  if (!file || typeof file.slice !== "function" || file.size < 8) {
    return empty;
  }

  let offset = 0;
  let seenFtyp = false;
  let seenMdat = false;
  let fastStart: boolean | null = null;
  let moovPayload: Uint8Array | null = null;
  let boxesVisited = 0;

  while (offset + 8 <= file.size && boxesVisited++ < MAX_TOP_LEVEL_BOXES) {
    const probeLen = Math.min(16, file.size - offset);
    const headerBuf = await file.slice(offset, offset + probeLen).arrayBuffer();
    const headerBytes = new Uint8Array(headerBuf);
    const header = parseBoxHeader(headerBytes, 0, file.size - offset);
    if (!header) break;

    const boxEnd = Math.min(file.size, offset + header.size);

    if (header.type === "ftyp") {
      seenFtyp = true;
    } else if (header.type === "mdat") {
      seenMdat = true;
    } else if (header.type === "moov") {
      fastStart = !seenMdat;
      const payloadSize = boxEnd - (offset + header.headerSize);
      if (payloadSize > 0 && payloadSize <= MAX_MOOV_BYTES) {
        const moovBuf = await file
          .slice(offset + header.headerSize, boxEnd)
          .arrayBuffer();
        moovPayload = new Uint8Array(moovBuf);
      }
      break;
    }

    if (boxEnd <= offset) break;
    offset = boxEnd;
  }

  if (!moovPayload) {
    return {
      ...empty,
      fastStart: seenFtyp ? fastStart : null,
    };
  }

  const parsed = parseMoovBox(moovPayload);
  return {
    durationSeconds: parsed.durationSeconds,
    width: parsed.width,
    height: parsed.height,
    codec: parsed.codec,
    hasAudio: parsed.hasAudio,
    fastStart,
  };
}

interface BrowserCoverOutcome {
  coverBlob?: Blob;
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
}

async function extractBrowserCoverAndFallbackMeta(file: Blob): Promise<BrowserCoverOutcome> {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return {};
  }

  // Bail immediately in non-rendering test environments (e.g. jsdom without canvas 2D).
  const probeCanvas = document.createElement("canvas");
  if (!probeCanvas || typeof probeCanvas.getContext !== "function") {
    return {};
  }
  const probeCtx = probeCanvas.getContext("2d");
  if (!probeCtx) {
    return {};
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";

  try {
    return await new Promise<BrowserCoverOutcome>((resolve) => {
      let settled = false;
      const finish = (outcome: BrowserCoverOutcome) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        video.removeAttribute("src");
        try {
          video.load();
        } catch {
          // ignore cleanup failures
        }
        resolve(outcome);
      };

      const timer = setTimeout(() => finish({}), COVER_EXTRACT_TIMEOUT_MS);

      video.onerror = () => finish({});

      video.onloadedmetadata = () => {
        const duration =
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.round(video.duration * 1000) / 1000
            : null;
        const width = video.videoWidth > 0 ? video.videoWidth : null;
        const height = video.videoHeight > 0 ? video.videoHeight : null;

        const seekTarget = duration ? Math.min(0.5, Math.max(0, duration * 0.1)) : 0;
        if (seekTarget > 0) {
          video.currentTime = seekTarget;
        } else {
          // Seek to 0 still triggers onseeked or we can wait for loadeddata
          video.currentTime = 0;
        }

        const captureFrame = () => {
          try {
            const vw = video.videoWidth || width || 0;
            const vh = video.videoHeight || height || 0;
            if (vw <= 0 || vh <= 0) {
              finish({ durationSeconds: duration, width, height });
              return;
            }
            const scale = Math.min(1, COVER_MAX_DIMENSION / Math.max(vw, vh));
            const cw = Math.max(1, Math.round(vw * scale));
            const ch = Math.max(1, Math.round(vh * scale));
            probeCanvas.width = cw;
            probeCanvas.height = ch;
            probeCtx.drawImage(video, 0, 0, cw, ch);
            probeCanvas.toBlob(
              (blob) => {
                finish({
                  coverBlob: blob ?? undefined,
                  durationSeconds: duration,
                  width,
                  height,
                });
              },
              "image/jpeg",
              0.82,
            );
          } catch {
            finish({ durationSeconds: duration, width, height });
          }
        };

        video.onseeked = captureFrame;
        video.onloadeddata = () => {
          if (seekTarget === 0) captureFrame();
        };
      };

      video.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Probes an MP4 video file for ISO-BMFF metadata and (when running in a real browser)
 * extracts a JPEG cover frame. Never throws on malformed or partial files.
 */
export async function probeMp4Video(file: Blob): Promise<VideoProbeResult> {
  const iso = await probeIsoBmff(file).catch(() => ({
    durationSeconds: null,
    width: null,
    height: null,
    codec: null,
    hasAudio: false,
    fastStart: null,
  }));

  const browserMeta = await extractBrowserCoverAndFallbackMeta(file).catch(
    (): BrowserCoverOutcome => ({}),
  );

  return {
    durationSeconds: iso.durationSeconds ?? browserMeta.durationSeconds ?? null,
    width: iso.width ?? browserMeta.width ?? null,
    height: iso.height ?? browserMeta.height ?? null,
    codec: iso.codec,
    hasAudio: iso.hasAudio,
    fastStart: iso.fastStart,
    ...(browserMeta.coverBlob ? { coverBlob: browserMeta.coverBlob } : {}),
  };
}
