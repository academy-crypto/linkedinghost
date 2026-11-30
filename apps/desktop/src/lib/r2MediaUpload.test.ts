// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "./appState";
import * as authService from "./authService";
import { MemoryStore } from "./store";
import {
  CHECKPOINT_KEY_PREFIX,
  R2_IMAGE_MAX_BYTES,
  UploadPausedError,
  abortComposerMediaUpload,
  getMediaUploadFingerprint,
  hasPendingUploadCheckpoint,
  isUploadPausedError,
  readUploadCheckpoint,
  uploadComposerMediaFile,
} from "./r2MediaUpload";
import { probeMp4Video } from "./videoProbe";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const WORKER_URL = "https://worker.ghost.example";

function u32(n: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, n);
  return buf;
}

function ascii(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i);
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function box(type: string, ...payloads: Uint8Array[]): Uint8Array {
  const body = concatBytes(...payloads);
  return concatBytes(u32(8 + body.length), ascii(type), body);
}

function buildSyntheticMp4(opts: {
  fastStart: boolean;
  durationSeconds: number;
  width: number;
  height: number;
  codecFourCC: string;
  includeAudio: boolean;
}): File {
  const ftyp = box("ftyp", ascii("isom"), u32(512), ascii("isomiso2avc1mp41"));

  const timescale = 1000;
  const durationUnits = Math.round(opts.durationSeconds * timescale);
  // mvhd v0: 4 (ver/flags) + 4 (create) + 4 (mod) + 4 (timescale) + 4 (duration) + 80 rest
  const mvhdPayload = new Uint8Array(100);
  const mvhdView = new DataView(mvhdPayload.buffer);
  mvhdView.setUint32(12, timescale);
  mvhdView.setUint32(16, durationUnits);
  const mvhd = box("mvhd", mvhdPayload);

  // tkhd v0: width at payload+76, height at payload+80 (16.16 fixed point)
  const tkhdPayload = new Uint8Array(84);
  const tkhdView = new DataView(tkhdPayload.buffer);
  tkhdView.setUint32(76, opts.width * 65536);
  tkhdView.setUint32(80, opts.height * 65536);
  const tkhdVideo = box("tkhd", tkhdPayload);

  const hdlrVideoPayload = new Uint8Array(24);
  hdlrVideoPayload.set(ascii("vide"), 8);
  const hdlrVideo = box("hdlr", hdlrVideoPayload);

  const mdhdPayload = new Uint8Array(24);
  const mdhdView = new DataView(mdhdPayload.buffer);
  mdhdView.setUint32(12, timescale);
  mdhdView.setUint32(16, durationUnits);
  const mdhdVideo = box("mdhd", mdhdPayload);

  const sampleEntryPayload = new Uint8Array(40);
  const sampleView = new DataView(sampleEntryPayload.buffer);
  sampleView.setUint16(24, opts.width);
  sampleView.setUint16(26, opts.height);
  const sampleEntry = box(opts.codecFourCC, sampleEntryPayload);
  const stsdHeader = new Uint8Array(8);
  new DataView(stsdHeader.buffer).setUint32(4, 1);
  const stsdVideo = box("stsd", stsdHeader, sampleEntry);

  const videoTrak = box(
    "trak",
    tkhdVideo,
    box("mdia", mdhdVideo, hdlrVideo, box("minf", box("stbl", stsdVideo))),
  );

  const moovChildren: Uint8Array[] = [mvhd, videoTrak];
  if (opts.includeAudio) {
    const hdlrAudioPayload = new Uint8Array(24);
    hdlrAudioPayload.set(ascii("soun"), 8);
    const audioSampleEntry = box("mp4a", new Uint8Array(20));
    const audioStsd = box("stsd", concatBytes(u32(0), u32(1)), audioSampleEntry);
    const audioTrak = box(
      "trak",
      box("tkhd", new Uint8Array(84)),
      box("mdia", box("hdlr", hdlrAudioPayload), box("minf", box("stbl", audioStsd))),
    );
    moovChildren.push(audioTrak);
  }

  const moov = box("moov", ...moovChildren);
  const mdat = box("mdat", new Uint8Array(64));
  const bytes = opts.fastStart
    ? concatBytes(ftyp, moov, mdat)
    : concatBytes(ftyp, mdat, moov);

  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new File([copy.buffer], "clip.mp4", { type: "video/mp4", lastModified: 1700000000000 });
}

describe("videoProbe + r2MediaUpload", () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({
      user: {
        id: "user-1",
        email: "editor@teste.pt",
        demo: false,
        accessToken: "jwt-session-123",
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe("probeMp4Video (ISO-BMFF)", () => {
    it("lê duração, resolução, codec, áudio e fastStart=true quando moov vem antes de mdat", async () => {
      const mp4 = buildSyntheticMp4({
        fastStart: true,
        durationSeconds: 42.5,
        width: 1920,
        height: 1080,
        codecFourCC: "avc1",
        includeAudio: true,
      });

      const result = await probeMp4Video(mp4);
      expect(result).toEqual({
        durationSeconds: 42.5,
        width: 1920,
        height: 1080,
        codec: "avc",
        hasAudio: true,
        fastStart: true,
      });
    });

    it("deteta fastStart=false quando mdat antecede moov e suporta hevc sem áudio", async () => {
      const mp4 = buildSyntheticMp4({
        fastStart: false,
        durationSeconds: 12,
        width: 1080,
        height: 1920,
        codecFourCC: "hvc1",
        includeAudio: false,
      });

      const result = await probeMp4Video(mp4);
      expect(result).toEqual({
        durationSeconds: 12,
        width: 1080,
        height: 1920,
        codec: "hevc",
        hasAudio: false,
        fastStart: false,
      });
    });

    it("degrada graciosamente em ficheiros não-MP4 sem lançar", async () => {
      const junk = new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])], "bad.mp4", {
        type: "video/mp4",
      });
      const result = await probeMp4Video(junk);
      expect(result).toEqual({
        durationSeconds: null,
        width: null,
        height: null,
        codec: null,
        hasAudio: false,
        fastStart: null,
      });
    });
  });

  describe("uploadComposerMediaFile", () => {
    it("mantém fallback local quando VITE_DELIVERY_WORKER_URL ou accessToken faltam", async () => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", "");
      const fetchSpy = vi.fn();

      const img = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "photo.png", {
        type: "image/png",
      });
      const res = await uploadComposerMediaFile({
        workspaceId: WS_ID,
        file: img,
        kind: "image",
        fetchImpl: fetchSpy as unknown as typeof fetch,
      });

      expect(res.mode).toBe("local");
      expect(res.storageProvider).toBe("local");
      expect(fetchSpy).not.toHaveBeenCalled();

      // Com URL configurado mas utilizador demo sem token -> também fallback local
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", WORKER_URL);
      useAppStore.setState({
        user: { id: "demo-1", email: "demo@teste.pt", demo: true },
      });
      const demoRes = await uploadComposerMediaFile({
        workspaceId: WS_ID,
        file: img,
        kind: "image",
        fetchImpl: fetchSpy as unknown as typeof fetch,
      });
      expect(demoRes.mode).toBe("local");
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("faz upload direto de imagem <= 10 MiB para POST /api/media/upload", async () => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", `${WORKER_URL}/`);

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            storageProvider: "r2",
            storageKey: `workspaces/${WS_ID}/media/img-1.png`,
            url: `${WORKER_URL}/media/public/img-1.png`,
            mime: "image/png",
            sizeBytes: 16,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      const file = new File([new Uint8Array(16)], "diagram.png", { type: "image/png" });
      const res = await uploadComposerMediaFile({
        workspaceId: WS_ID,
        file,
        kind: "image",
        altText: "Diagrama de arquitetura",
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [reqUrl, reqInit] = fetchMock.mock.calls[0]!;
      expect(reqUrl).toBe(`${WORKER_URL}/api/media/upload`);
      expect(reqInit.method).toBe("POST");
      expect(reqInit.headers).toEqual({ Authorization: "Bearer jwt-session-123" });
      const form = reqInit.body as FormData;
      expect(form.get("kind")).toBe("image");
      expect(form.get("workspaceId")).toBe(WS_ID);
      expect(form.get("altText")).toBe("Diagrama de arquitetura");

      expect(res).toEqual({
        mode: "r2",
        storageProvider: "r2",
        storageKey: `workspaces/${WS_ID}/media/img-1.png`,
        url: `${WORKER_URL}/media/public/img-1.png`,
        coverStorageKey: null,
        mime: "image/png",
        sizeBytes: 16,
      });
    });

    it("rejeita imagem acima de 10 MiB antes de contactar o worker", async () => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", WORKER_URL);
      const fetchMock = vi.fn();
      const bigImg = new File([new Uint8Array(10)], "big.png", { type: "image/png" });
      Object.defineProperty(bigImg, "size", { value: R2_IMAGE_MAX_BYTES + 1 });

      await expect(
        uploadComposerMediaFile({
          workspaceId: WS_ID,
          file: bigImg,
          kind: "image",
          fetchImpl: fetchMock as unknown as typeof fetch,
        }),
      ).rejects.toThrow(/10 MiB/i);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("executa multipart completo (start -> parts -> complete + cover) e limpa checkpoint", async () => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", WORKER_URL);
      const videoBytes = new Uint8Array(250);
      const videoFile = new File([videoBytes], "demo.mp4", {
        type: "video/mp4",
        lastModified: 1700000100000,
      });
      const coverBlob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], {
        type: "image/jpeg",
      });

      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === `${WORKER_URL}/api/media/multipart/start`) {
          return new Response(
            JSON.stringify({
              token: "tok-mp-1",
              uploadId: "up-1",
              key: `workspaces/${WS_ID}/media/vid-1.mp4`,
              partBytes: 100,
              partCount: 3,
            }),
            { status: 200 },
          );
        }
        if (url.startsWith(`${WORKER_URL}/api/media/multipart/part`)) {
          const parsed = new URL(url);
          const partNum = Number(parsed.searchParams.get("partNumber"));
          return new Response(
            JSON.stringify({ partNumber: partNum, etag: `etag-${partNum}` }),
            { status: 200 },
          );
        }
        if (url === `${WORKER_URL}/api/media/multipart/complete`) {
          const body = JSON.parse(String(init?.body)) as {
            token: string;
            parts: Array<{ partNumber: number; etag: string }>;
            coverBase64?: string;
            coverMime?: string;
            width?: number;
            height?: number;
            durationSeconds?: number;
            altText?: string;
          };
          expect(body.token).toBe("tok-mp-1");
          expect(body.parts).toEqual([
            { partNumber: 1, etag: "etag-1" },
            { partNumber: 2, etag: "etag-2" },
            { partNumber: 3, etag: "etag-3" },
          ]);
          expect(body.coverBase64).toBeTruthy();
          expect(body.coverMime).toBe("image/jpeg");
          expect(body.width).toBe(1280);
          expect(body.height).toBe(720);
          expect(body.durationSeconds).toBe(18.5);
          expect(body.altText).toBe("Demo vídeo");

          return new Response(
            JSON.stringify({
              storageProvider: "r2",
              storageKey: `workspaces/${WS_ID}/media/vid-1.mp4`,
              url: `${WORKER_URL}/media/public/vid-1.mp4`,
              coverStorageKey: `workspaces/${WS_ID}/media/cover-1.jpg`,
              mime: "video/mp4",
              sizeBytes: 250,
              width: 1280,
              height: 720,
              durationSeconds: 18.5,
            }),
            { status: 200 },
          );
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

      const progressPercents: number[] = [];
      const res = await uploadComposerMediaFile({
        workspaceId: WS_ID,
        file: videoFile,
        kind: "video",
        altText: "Demo vídeo",
        probe: {
          durationSeconds: 18.5,
          width: 1280,
          height: 720,
          codec: "avc",
          hasAudio: true,
          fastStart: true,
          coverBlob,
        },
        fetchImpl: fetchMock as unknown as typeof fetch,
        onProgress: (p) => progressPercents.push(p.percent),
      });

      expect(res).toEqual({
        mode: "r2",
        storageProvider: "r2",
        storageKey: `workspaces/${WS_ID}/media/vid-1.mp4`,
        url: `${WORKER_URL}/media/public/vid-1.mp4`,
        coverStorageKey: `workspaces/${WS_ID}/media/cover-1.jpg`,
        mime: "video/mp4",
        sizeBytes: 250,
        width: 1280,
        height: 720,
        durationSeconds: 18.5,
        codec: "avc",
        hasAudio: true,
        fastStart: true,
      });
      expect(progressPercents.at(-1)).toBe(100);

      const fp = getMediaUploadFingerprint(WS_ID, videoFile);
      expect(readUploadCheckpoint(fp)).toBeNull();
      expect(hasPendingUploadCheckpoint(WS_ID, videoFile)).toBe(false);
    });

    it("suporta park & resume: pausa via AbortController, persiste partes e retoma saltando partes concluídas", async () => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", WORKER_URL);
      const videoFile = new File([new Uint8Array(250)], "resume.mp4", {
        type: "video/mp4",
        lastModified: 1700000200000,
      });
      const fp = getMediaUploadFingerprint(WS_ID, videoFile);
      const controller = new AbortController();

      const uploadedPartsInRun1: number[] = [];
      const fetchRun1 = vi.fn(async (url: string) => {
        if (url === `${WORKER_URL}/api/media/multipart/start`) {
          return new Response(
            JSON.stringify({
              token: "tok-resume",
              uploadId: "up-resume",
              key: `workspaces/${WS_ID}/media/resume.mp4`,
              partBytes: 100,
              partCount: 3,
            }),
            { status: 200 },
          );
        }
        if (url.startsWith(`${WORKER_URL}/api/media/multipart/part`)) {
          const partNum = Number(new URL(url).searchParams.get("partNumber"));
          uploadedPartsInRun1.push(partNum);
          if (partNum === 2) {
            controller.abort();
            throw new DOMException("Aborted", "AbortError");
          }
          return new Response(
            JSON.stringify({ partNumber: partNum, etag: `etag-${partNum}` }),
            { status: 200 },
          );
        }
        throw new Error(`Unexpected URL in run1: ${url}`);
      });

      await expect(
        uploadComposerMediaFile({
          workspaceId: WS_ID,
          file: videoFile,
          kind: "video",
          signal: controller.signal,
          fetchImpl: fetchRun1 as unknown as typeof fetch,
        }),
      ).rejects.toSatisfy((err: unknown) => err instanceof UploadPausedError && isUploadPausedError(err));

      expect(uploadedPartsInRun1).toEqual([1, 2]);
      expect(hasPendingUploadCheckpoint(WS_ID, videoFile)).toBe(true);
      const savedCp = readUploadCheckpoint(fp);
      expect(savedCp?.completedParts).toEqual([{ partNumber: 1, etag: "etag-1" }]);
      expect(localStorage.getItem(`${CHECKPOINT_KEY_PREFIX}${fp}`)).toBeTruthy();

      // Run 2: retoma -> consulta /status e só envia partes 2 e 3!
      const uploadedPartsInRun2: number[] = [];
      const fetchRun2 = vi.fn(async (url: string) => {
        if (url === `${WORKER_URL}/api/media/multipart/status?token=tok-resume`) {
          return new Response(
            JSON.stringify({
              key: `workspaces/${WS_ID}/media/resume.mp4`,
              uploadId: "up-resume",
              mime: "video/mp4",
              sizeBytes: 250,
              partBytes: 100,
              partCount: 3,
              exp: Date.now() + 60_000,
            }),
            { status: 200 },
          );
        }
        if (url.startsWith(`${WORKER_URL}/api/media/multipart/part`)) {
          const partNum = Number(new URL(url).searchParams.get("partNumber"));
          uploadedPartsInRun2.push(partNum);
          return new Response(
            JSON.stringify({ partNumber: partNum, etag: `etag-${partNum}` }),
            { status: 200 },
          );
        }
        if (url === `${WORKER_URL}/api/media/multipart/complete`) {
          return new Response(
            JSON.stringify({
              storageProvider: "r2",
              storageKey: `workspaces/${WS_ID}/media/resume.mp4`,
              url: `${WORKER_URL}/media/public/resume.mp4`,
              coverStorageKey: null,
              mime: "video/mp4",
              sizeBytes: 250,
            }),
            { status: 200 },
          );
        }
        throw new Error(`Unexpected URL in run2: ${url}`);
      });

      const resumed = await uploadComposerMediaFile({
        workspaceId: WS_ID,
        file: videoFile,
        kind: "video",
        fetchImpl: fetchRun2 as unknown as typeof fetch,
      });

      expect(uploadedPartsInRun2).toEqual([2, 3]);
      expect(resumed.mode).toBe("r2");
      expect(readUploadCheckpoint(fp)).toBeNull();
    });

    it("descarta checkpoint expirado quando /status responde 403 e inicia novo upload", async () => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", WORKER_URL);
      const videoFile = new File([new Uint8Array(80)], "expired.mp4", {
        type: "video/mp4",
        lastModified: 1700000300000,
      });
      const fp = getMediaUploadFingerprint(WS_ID, videoFile);
      localStorage.setItem(
        `${CHECKPOINT_KEY_PREFIX}${fp}`,
        JSON.stringify({
          fingerprint: fp,
          workspaceId: WS_ID,
          filename: "expired.mp4",
          mime: "video/mp4",
          sizeBytes: 80,
          lastModified: 1700000300000,
          token: "tok-expired",
          uploadId: "up-old",
          key: `workspaces/${WS_ID}/media/old.mp4`,
          partBytes: 100,
          partCount: 1,
          completedParts: [{ partNumber: 1, etag: "etag-old" }],
          updatedAt: Date.now() - 1000,
        }),
      );

      const fetchMock = vi.fn(async (url: string) => {
        if (url.startsWith(`${WORKER_URL}/api/media/multipart/status`)) {
          return new Response(JSON.stringify({ error: "Upload token expired" }), { status: 403 });
        }
        if (url === `${WORKER_URL}/api/media/multipart/start`) {
          return new Response(
            JSON.stringify({
              token: "tok-fresh",
              uploadId: "up-fresh",
              key: `workspaces/${WS_ID}/media/fresh.mp4`,
              partBytes: 100,
              partCount: 1,
            }),
            { status: 200 },
          );
        }
        if (url.startsWith(`${WORKER_URL}/api/media/multipart/part`)) {
          return new Response(JSON.stringify({ partNumber: 1, etag: "etag-new-1" }), { status: 200 });
        }
        if (url === `${WORKER_URL}/api/media/multipart/complete`) {
          return new Response(
            JSON.stringify({
              storageProvider: "r2",
              storageKey: `workspaces/${WS_ID}/media/fresh.mp4`,
              url: `${WORKER_URL}/media/public/fresh.mp4`,
              coverStorageKey: null,
              mime: "video/mp4",
              sizeBytes: 80,
            }),
            { status: 200 },
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const res = await uploadComposerMediaFile({
        workspaceId: WS_ID,
        file: videoFile,
        kind: "video",
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      expect(res.mode).toBe("r2");
      if (res.mode === "r2") {
        expect(res.storageKey).toBe(`workspaces/${WS_ID}/media/fresh.mp4`);
      }
      expect(readUploadCheckpoint(fp)).toBeNull();
    });

    it("abortComposerMediaUpload chama /api/media/multipart/abort e limpa checkpoint local", async () => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", WORKER_URL);
      const videoFile = new File([new Uint8Array(80)], "abort.mp4", {
        type: "video/mp4",
        lastModified: 1700000400000,
      });
      const fp = getMediaUploadFingerprint(WS_ID, videoFile);
      localStorage.setItem(
        `${CHECKPOINT_KEY_PREFIX}${fp}`,
        JSON.stringify({
          fingerprint: fp,
          workspaceId: WS_ID,
          filename: "abort.mp4",
          mime: "video/mp4",
          sizeBytes: 80,
          lastModified: 1700000400000,
          token: "tok-abort",
          uploadId: "up-abort",
          key: `workspaces/${WS_ID}/media/abort.mp4`,
          partBytes: 100,
          partCount: 1,
          completedParts: [],
          updatedAt: Date.now(),
        }),
      );

      const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));

      await abortComposerMediaUpload({
        workspaceId: WS_ID,
        file: videoFile,
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      expect(fetchMock).toHaveBeenCalledWith(
        `${WORKER_URL}/api/media/multipart/abort`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ token: "tok-abort" }),
        }),
      );
      expect(readUploadCheckpoint(fp)).toBeNull();
    });

    it("P2-7: re-resolve JWT via getSession() antes das partes e repete parte em HTTP 401", async () => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", WORKER_URL);
      const videoFile = new File([new Uint8Array(180)], "refresh-jwt.mp4", {
        type: "video/mp4",
        lastModified: 1700000900000,
      });

      let sessionCalls = 0;
      const getSessionMock = vi.fn(async () => {
        sessionCalls += 1;
        // Nas primeiras chamadas devolve token v1; ao renovar devolve token v2
        const token = sessionCalls >= 4 ? "jwt-fresh-v2" : "jwt-stale-v1";
        return { data: { session: { access_token: token } } };
      });
      const refreshSessionMock = vi.fn(async () => ({
        data: { session: { access_token: "jwt-fresh-v2" } },
      }));

      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        auth: {
          getSession: getSessionMock,
          refreshSession: refreshSessionMock,
        },
      } as unknown as ReturnType<typeof authService.getSupabaseClient>);

      const partAuthHeaders: string[] = [];
      let part2Failures = 0;
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization ?? "";
        if (url === `${WORKER_URL}/api/media/multipart/start`) {
          return new Response(
            JSON.stringify({
              token: "tok-jwt",
              uploadId: "up-jwt",
              key: `workspaces/${WS_ID}/media/refresh-jwt.mp4`,
              partBytes: 100,
              partCount: 2,
            }),
            { status: 200 },
          );
        }
        if (url.startsWith(`${WORKER_URL}/api/media/multipart/part`)) {
          const partNum = Number(new URL(url).searchParams.get("partNumber"));
          partAuthHeaders.push(`${partNum}:${authHeader}`);
          if (partNum === 2 && part2Failures === 0) {
            part2Failures += 1;
            return new Response(JSON.stringify({ error: "JWT expired" }), { status: 401 });
          }
          return new Response(JSON.stringify({ partNumber: partNum, etag: `etag-${partNum}` }), { status: 200 });
        }
        if (url === `${WORKER_URL}/api/media/multipart/complete`) {
          expect(authHeader).toBe("Bearer jwt-fresh-v2");
          return new Response(
            JSON.stringify({
              storageProvider: "r2",
              storageKey: `workspaces/${WS_ID}/media/refresh-jwt.mp4`,
              url: `${WORKER_URL}/media/public/refresh-jwt.mp4`,
              coverStorageKey: null,
              mime: "video/mp4",
              sizeBytes: 180,
            }),
            { status: 200 },
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const res = await uploadComposerMediaFile({
        workspaceId: WS_ID,
        file: videoFile,
        kind: "video",
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      expect(res.mode).toBe("r2");
      expect(getSessionMock).toHaveBeenCalled();
      expect(partAuthHeaders).toEqual([
        "1:Bearer jwt-stale-v1",
        "2:Bearer jwt-stale-v1",
        "2:Bearer jwt-fresh-v2",
      ]);
    });

    it("P2-1: purgeOnLogout limpa checkpoints ghost:r2-upload:* via registerSessionResetHook", () => {
      localStorage.setItem(`${CHECKPOINT_KEY_PREFIX}ws-a:clip.mp4:100:1`, "{}");
      localStorage.setItem("other.key", "keep");

      const store = new MemoryStore();
      store.purgeOnLogout();

      expect(localStorage.getItem(`${CHECKPOINT_KEY_PREFIX}ws-a:clip.mp4:100:1`)).toBeNull();
      expect(localStorage.getItem("other.key")).toBe("keep");
    });
  });
});
