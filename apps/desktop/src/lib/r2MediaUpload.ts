import { useAppStore } from "./appState";
import { getSupabaseClient } from "./authService";
import type { VideoProbeResult } from "./videoProbe";

export const R2_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const R2_VIDEO_MAX_BYTES = 300 * 1024 * 1024;
export const R2_MULTIPART_PART_BYTES = 10 * 1024 * 1024;
export const CHECKPOINT_KEY_PREFIX = "ghost:r2-upload:";

export interface UploadedPartRecord {
  partNumber: number;
  etag: string;
}

export interface MultipartUploadCheckpoint {
  fingerprint: string;
  workspaceId: string;
  filename: string;
  mime: string;
  sizeBytes: number;
  lastModified: number;
  token: string;
  uploadId: string;
  key: string;
  partBytes: number;
  partCount: number;
  completedParts: UploadedPartRecord[];
  width?: number | null;
  height?: number | null;
  durationSeconds?: number | null;
  codec?: string | null;
  hasAudio?: boolean;
  fastStart?: boolean | null;
  updatedAt: number;
}

export interface UploadProgressEvent {
  phase: "uploading" | "finalizing";
  percent: number;
  uploadedBytes: number;
  totalBytes: number;
  completedPartsCount: number;
  partCount: number;
}

export interface UploadComposerMediaFileInput {
  workspaceId: string;
  file: File;
  kind: "image" | "video";
  altText?: string;
  probe?: VideoProbeResult | null;
  accessToken?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  onProgress?: (progress: UploadProgressEvent) => void;
}

export type UploadComposerMediaResult =
  | {
      mode: "local";
      storageProvider: "local";
      mime: string;
      sizeBytes: number;
      width?: number | null;
      height?: number | null;
      durationSeconds?: number | null;
      codec?: string | null;
      hasAudio?: boolean;
      fastStart?: boolean | null;
    }
  | {
      mode: "r2";
      storageProvider: "r2";
      storageKey: string;
      url: string;
      coverStorageKey: string | null;
      mime: string;
      sizeBytes: number;
      width?: number | null;
      height?: number | null;
      durationSeconds?: number | null;
      codec?: string | null;
      hasAudio?: boolean;
      fastStart?: boolean | null;
    };

export class R2UploadError extends Error {
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, opts?: { status?: number; code?: string }) {
    super(message);
    this.name = "R2UploadError";
    this.status = opts?.status;
    this.code = opts?.code;
  }
}

export class UploadPausedError extends Error {
  readonly fingerprint: string;

  constructor(fingerprint: string, message = "Upload pausado.") {
    super(message);
    this.name = "UploadPausedError";
    this.fingerprint = fingerprint;
  }
}

export function isUploadPausedError(err: unknown): boolean {
  if (err instanceof UploadPausedError) return true;
  if (err instanceof DOMException && err.name === "AbortError") return true;
  if (typeof err === "object" && err !== null && "name" in err) {
    return (err as { name?: unknown }).name === "AbortError";
  }
  return false;
}

export function getDeliveryWorkerUrlForUpload(): string | null {
  const raw = import.meta.env?.VITE_DELIVERY_WORKER_URL as string | undefined;
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function isR2UploadConfigured(): boolean {
  return getDeliveryWorkerUrlForUpload() !== null;
}

export async function resolveUploadAccessToken(explicitToken?: string): Promise<string | null> {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }
  const user = useAppStore.getState().user;
  if (user?.demo) return null;
  if (user?.accessToken && user.accessToken.trim()) {
    return user.accessToken.trim();
  }
  let supabase: ReturnType<typeof getSupabaseClient> = null;
  try {
    supabase = getSupabaseClient();
  } catch {
    supabase = null;
  }
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export function getMediaUploadFingerprint(
  workspaceId: string,
  file: Pick<File, "name" | "size" | "lastModified">,
): string {
  return `${workspaceId}:${file.name}:${file.size}:${file.lastModified}`;
}

export function checkpointStorageKey(fingerprint: string): string {
  return `${CHECKPOINT_KEY_PREFIX}${fingerprint}`;
}

function getLocalStorageSafe(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readUploadCheckpoint(fingerprint: string): MultipartUploadCheckpoint | null {
  const storage = getLocalStorageSafe();
  if (!storage) return null;
  try {
    const raw = storage.getItem(checkpointStorageKey(fingerprint));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MultipartUploadCheckpoint>;
    if (
      typeof parsed.token !== "string" ||
      !parsed.token ||
      typeof parsed.uploadId !== "string" ||
      !parsed.uploadId ||
      typeof parsed.key !== "string" ||
      !parsed.key ||
      typeof parsed.partBytes !== "number" ||
      parsed.partBytes <= 0 ||
      typeof parsed.partCount !== "number" ||
      parsed.partCount < 1 ||
      !Array.isArray(parsed.completedParts)
    ) {
      return null;
    }
    return {
      fingerprint: parsed.fingerprint ?? fingerprint,
      workspaceId: parsed.workspaceId ?? "",
      filename: parsed.filename ?? "",
      mime: parsed.mime ?? "video/mp4",
      sizeBytes: Number(parsed.sizeBytes ?? 0),
      lastModified: Number(parsed.lastModified ?? 0),
      token: parsed.token,
      uploadId: parsed.uploadId,
      key: parsed.key,
      partBytes: parsed.partBytes,
      partCount: parsed.partCount,
      completedParts: parsed.completedParts.filter(
        (p): p is UploadedPartRecord =>
          Boolean(p) && typeof p.partNumber === "number" && typeof p.etag === "string",
      ),
      width: parsed.width ?? null,
      height: parsed.height ?? null,
      durationSeconds: parsed.durationSeconds ?? null,
      codec: parsed.codec ?? null,
      hasAudio: parsed.hasAudio,
      fastStart: parsed.fastStart ?? null,
      updatedAt: Number(parsed.updatedAt ?? Date.now()),
    };
  } catch {
    return null;
  }
}

export function writeUploadCheckpoint(checkpoint: MultipartUploadCheckpoint): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  try {
    storage.setItem(checkpointStorageKey(checkpoint.fingerprint), JSON.stringify(checkpoint));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearUploadCheckpoint(fingerprint: string): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  try {
    storage.removeItem(checkpointStorageKey(fingerprint));
  } catch {
    // Ignore storage errors
  }
}

export function hasPendingUploadCheckpoint(
  workspaceId: string,
  file: Pick<File, "name" | "size" | "lastModified">,
): boolean {
  const fp = getMediaUploadFingerprint(workspaceId, file);
  const cp = readUploadCheckpoint(fp);
  return Boolean(cp && cp.sizeBytes === file.size);
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown; message?: unknown };
    if (typeof data.error === "string" && data.error.trim()) return data.error;
    if (typeof data.message === "string" && data.message.trim()) return data.message;
  } catch {
    // Ignore non-JSON error body
  }
  return `${fallback} (HTTP ${response.status})`;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function buildLocalFallbackResult(
  file: File,
  kind: "image" | "video",
  probe?: VideoProbeResult | null,
): UploadComposerMediaResult {
  return {
    mode: "local",
    storageProvider: "local",
    mime: file.type || (kind === "video" ? "video/mp4" : "image/png"),
    sizeBytes: file.size,
    ...(probe
      ? {
          width: probe.width,
          height: probe.height,
          durationSeconds: probe.durationSeconds,
          codec: probe.codec,
          hasAudio: probe.hasAudio,
          fastStart: probe.fastStart,
        }
      : {}),
  };
}

function computeUploadedBytes(
  completedParts: UploadedPartRecord[],
  partBytes: number,
  totalBytes: number,
  partCount: number,
): number {
  let bytes = 0;
  for (const part of completedParts) {
    if (part.partNumber < partCount) {
      bytes += partBytes;
    } else {
      bytes += Math.max(0, totalBytes - partBytes * (partCount - 1));
    }
  }
  return Math.min(totalBytes, bytes);
}

/**
 * Orchestrates direct R2 upload for images (`<= 10 MiB`) and multipart park-and-resume
 * upload for MP4 videos (`<= 300 MiB`). Falls back cleanly to `"local"` mode when
 * `VITE_DELIVERY_WORKER_URL` or the Supabase `accessToken` is unavailable.
 */
export async function uploadComposerMediaFile(
  input: UploadComposerMediaFileInput,
): Promise<UploadComposerMediaResult> {
  const { workspaceId, file, kind, altText, probe, signal, onProgress } = input;
  const fetchImpl = input.fetchImpl ?? fetch;

  const baseUrl = getDeliveryWorkerUrlForUpload();
  const token = await resolveUploadAccessToken(input.accessToken);
  if (!baseUrl || !token) {
    return buildLocalFallbackResult(file, kind, probe);
  }

  if (signal?.aborted) {
    throw new UploadPausedError(getMediaUploadFingerprint(workspaceId, file));
  }

  if (kind === "image") {
    if (file.size > R2_IMAGE_MAX_BYTES) {
      throw new R2UploadError("Imagem excede o limite de 10 MiB para upload direto.", {
        status: 413,
        code: "image_too_large",
      });
    }

    onProgress?.({
      phase: "uploading",
      percent: 15,
      uploadedBytes: 0,
      totalBytes: file.size,
      completedPartsCount: 0,
      partCount: 1,
    });

    const formData = new FormData();
    formData.append("file", file);
    formData.append("kind", "image");
    formData.append("workspaceId", workspaceId);
    if (altText?.trim()) {
      formData.append("altText", altText.trim());
    }

    const res = await fetchImpl(`${baseUrl}/api/media/upload`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
      signal,
    });

    if (!res.ok) {
      throw new R2UploadError(
        await readErrorMessage(res, "Falha ao enviar imagem para R2"),
        { status: res.status },
      );
    }

    const data = (await res.json()) as {
      storageProvider: "r2";
      storageKey: string;
      url: string;
      mime: string;
      sizeBytes: number;
    };

    onProgress?.({
      phase: "finalizing",
      percent: 100,
      uploadedBytes: file.size,
      totalBytes: file.size,
      completedPartsCount: 1,
      partCount: 1,
    });

    return {
      mode: "r2",
      storageProvider: "r2",
      storageKey: data.storageKey,
      url: data.url,
      coverStorageKey: null,
      mime: data.mime || file.type || "image/png",
      sizeBytes: data.sizeBytes ?? file.size,
    };
  }

  // Video multipart upload (<= 300 MiB) with localStorage checkpoint park & resume
  if (file.size > R2_VIDEO_MAX_BYTES) {
    throw new R2UploadError("Vídeo excede o limite máximo de 300 MiB.", {
      status: 413,
      code: "video_too_large",
    });
  }

  const fingerprint = getMediaUploadFingerprint(workspaceId, file);
  let checkpoint = readUploadCheckpoint(fingerprint);

  if (checkpoint) {
    try {
      const statusRes = await fetchImpl(
        `${baseUrl}/api/media/multipart/status?token=${encodeURIComponent(checkpoint.token)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal,
        },
      );
      if (!statusRes.ok) {
        if (statusRes.status === 400 || statusRes.status === 403 || statusRes.status === 404) {
          clearUploadCheckpoint(fingerprint);
          checkpoint = null;
        } else {
          throw new R2UploadError(
            await readErrorMessage(statusRes, "Falha ao verificar estado do upload"),
            { status: statusRes.status },
          );
        }
      } else {
        const statusData = (await statusRes.json()) as {
          key: string;
          uploadId: string;
          sizeBytes: number;
          partBytes: number;
          partCount: number;
        };
        if (statusData.sizeBytes !== file.size) {
          clearUploadCheckpoint(fingerprint);
          checkpoint = null;
        } else {
          checkpoint = {
            ...checkpoint,
            key: statusData.key,
            uploadId: statusData.uploadId,
            partBytes: statusData.partBytes,
            partCount: statusData.partCount,
          };
        }
      }
    } catch (err) {
      if (isUploadPausedError(err)) {
        throw new UploadPausedError(fingerprint);
      }
      throw err;
    }
  }

  if (!checkpoint) {
    const startRes = await fetchImpl(`${baseUrl}/api/media/multipart/start`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        workspaceId,
        filename: file.name,
        mime: file.type || "video/mp4",
        sizeBytes: file.size,
        kind: "video",
        ...(probe?.width ? { width: probe.width } : {}),
        ...(probe?.height ? { height: probe.height } : {}),
        ...(probe?.durationSeconds ? { durationSeconds: probe.durationSeconds } : {}),
      }),
      signal,
    });

    if (!startRes.ok) {
      throw new R2UploadError(
        await readErrorMessage(startRes, "Falha ao iniciar upload multipart"),
        { status: startRes.status },
      );
    }

    const startData = (await startRes.json()) as {
      token: string;
      uploadId: string;
      key: string;
      partBytes: number;
      partCount: number;
    };

    checkpoint = {
      fingerprint,
      workspaceId,
      filename: file.name,
      mime: file.type || "video/mp4",
      sizeBytes: file.size,
      lastModified: file.lastModified,
      token: startData.token,
      uploadId: startData.uploadId,
      key: startData.key,
      partBytes: startData.partBytes || R2_MULTIPART_PART_BYTES,
      partCount: startData.partCount,
      completedParts: [],
      width: probe?.width ?? null,
      height: probe?.height ?? null,
      durationSeconds: probe?.durationSeconds ?? null,
      codec: probe?.codec ?? null,
      hasAudio: probe?.hasAudio,
      fastStart: probe?.fastStart ?? null,
      updatedAt: Date.now(),
    };
    writeUploadCheckpoint(checkpoint);
  }

  const completedMap = new Map<number, string>();
  for (const part of checkpoint.completedParts) {
    completedMap.set(part.partNumber, part.etag);
  }

  const emitProgress = (phase: "uploading" | "finalizing") => {
    const parts = Array.from(completedMap.entries()).map(([partNumber, etag]) => ({
      partNumber,
      etag,
    }));
    const uploadedBytes = computeUploadedBytes(
      parts,
      checkpoint!.partBytes,
      file.size,
      checkpoint!.partCount,
    );
    const percent =
      phase === "finalizing"
        ? 99
        : Math.min(98, Math.round((uploadedBytes / Math.max(1, file.size)) * 100));
    onProgress?.({
      phase,
      percent,
      uploadedBytes,
      totalBytes: file.size,
      completedPartsCount: parts.length,
      partCount: checkpoint!.partCount,
    });
  };

  emitProgress("uploading");

  try {
    for (let partNumber = 1; partNumber <= checkpoint.partCount; partNumber++) {
      if (completedMap.has(partNumber)) continue;
      if (signal?.aborted) {
        throw new UploadPausedError(fingerprint);
      }

      const start = (partNumber - 1) * checkpoint.partBytes;
      const end = Math.min(file.size, partNumber * checkpoint.partBytes);
      const chunk = file.slice(start, end);

      const partRes = await fetchImpl(
        `${baseUrl}/api/media/multipart/part?token=${encodeURIComponent(
          checkpoint.token,
        )}&partNumber=${partNumber}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: chunk,
          signal,
        },
      );

      if (!partRes.ok) {
        throw new R2UploadError(
          await readErrorMessage(partRes, `Falha ao enviar parte ${partNumber}`),
          { status: partRes.status },
        );
      }

      const partData = (await partRes.json()) as { partNumber: number; etag: string };
      completedMap.set(partNumber, partData.etag);

      checkpoint = {
        ...checkpoint,
        completedParts: Array.from(completedMap.entries())
          .map(([num, etag]) => ({ partNumber: num, etag }))
          .sort((a, b) => a.partNumber - b.partNumber),
        updatedAt: Date.now(),
      };
      writeUploadCheckpoint(checkpoint);
      emitProgress("uploading");
    }

    if (signal?.aborted) {
      throw new UploadPausedError(fingerprint);
    }

    emitProgress("finalizing");

    let coverBase64: string | undefined;
    let coverMime: string | undefined;
    if (probe?.coverBlob && probe.coverBlob.size > 0) {
      coverBase64 = await blobToBase64(probe.coverBlob);
      coverMime = probe.coverBlob.type || "image/jpeg";
    }

    const sortedParts = Array.from(completedMap.entries())
      .map(([partNumber, etag]) => ({ partNumber, etag }))
      .sort((a, b) => a.partNumber - b.partNumber);

    const completeRes = await fetchImpl(`${baseUrl}/api/media/multipart/complete`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        token: checkpoint.token,
        parts: sortedParts,
        ...(coverBase64 ? { coverBase64, coverMime } : {}),
        ...(probe?.width ? { width: probe.width } : {}),
        ...(probe?.height ? { height: probe.height } : {}),
        ...(probe?.durationSeconds ? { durationSeconds: probe.durationSeconds } : {}),
        ...(altText?.trim() ? { altText: altText.trim() } : {}),
      }),
      signal,
    });

    if (!completeRes.ok) {
      throw new R2UploadError(
        await readErrorMessage(completeRes, "Falha ao finalizar upload multipart"),
        { status: completeRes.status },
      );
    }

    const completeData = (await completeRes.json()) as {
      storageProvider: "r2";
      storageKey: string;
      url: string;
      coverStorageKey: string | null;
      mime: string;
      sizeBytes: number;
      width?: number | null;
      height?: number | null;
      durationSeconds?: number | null;
    };

    clearUploadCheckpoint(fingerprint);
    onProgress?.({
      phase: "finalizing",
      percent: 100,
      uploadedBytes: file.size,
      totalBytes: file.size,
      completedPartsCount: checkpoint.partCount,
      partCount: checkpoint.partCount,
    });

    return {
      mode: "r2",
      storageProvider: "r2",
      storageKey: completeData.storageKey,
      url: completeData.url,
      coverStorageKey: completeData.coverStorageKey ?? null,
      mime: completeData.mime || "video/mp4",
      sizeBytes: completeData.sizeBytes ?? file.size,
      width: completeData.width ?? probe?.width ?? null,
      height: completeData.height ?? probe?.height ?? null,
      durationSeconds: completeData.durationSeconds ?? probe?.durationSeconds ?? null,
      codec: probe?.codec ?? null,
      hasAudio: probe?.hasAudio,
      fastStart: probe?.fastStart ?? null,
    };
  } catch (err) {
    if (isUploadPausedError(err)) {
      throw new UploadPausedError(fingerprint);
    }
    throw err;
  }
}

export interface AbortComposerMediaUploadInput {
  workspaceId: string;
  file?: Pick<File, "name" | "size" | "lastModified">;
  fingerprint?: string;
  token?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Aborts an active or parked multipart upload in R2 and removes its localStorage checkpoint.
 */
export async function abortComposerMediaUpload(
  input: AbortComposerMediaUploadInput,
): Promise<void> {
  const fingerprint =
    input.fingerprint ??
    (input.file ? getMediaUploadFingerprint(input.workspaceId, input.file) : null);

  const checkpoint = fingerprint ? readUploadCheckpoint(fingerprint) : null;
  const uploadToken = input.token ?? checkpoint?.token;

  if (fingerprint) {
    clearUploadCheckpoint(fingerprint);
  }

  const baseUrl = getDeliveryWorkerUrlForUpload();
  const authToken = await resolveUploadAccessToken(input.accessToken);
  if (!baseUrl || !authToken || !uploadToken) {
    return;
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    await fetchImpl(`${baseUrl}/api/media/multipart/abort`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${authToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token: uploadToken }),
    });
  } catch {
    // Best-effort abort: local checkpoint is already cleared
  }
}
