import { useEffect, useRef, useState } from "react";
import {
  mediaSizeProblem,
  validateImageUpload,
  validateVideoUpload,
  videoMixProblem,
  type PlatformId,
} from "@ghost/publishers";
import {
  AlertCircle,
  CheckCircle2,
  Film,
  FolderOpen,
  ImagePlus,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import type { MediaItem } from "@ghost/domain";
import { useAppStore } from "../../lib/appState";
import { signMediaPaths } from "../../lib/mediaStorage";
import Icon from "../Icon";
import ModalDialog from "../ModalDialog";
import {
  abortComposerMediaUpload,
  extractR2StorageKey,
  getMediaUploadFingerprint,
  hasPendingUploadCheckpoint,
  isR2StorageKey,
  isR2UploadConfigured,
  isUploadPausedError,
  readUploadCheckpoint,
  resolveUploadAccessToken,
  uploadComposerMediaFile,
} from "../../lib/r2MediaUpload";
import { probeMp4Video, type VideoProbeResult } from "../../lib/videoProbe";
import { PLATFORM_SPECS, formatBytes, type ComposerMediaItem } from "./types";

interface MediaAttachmentBarProps {
  items: ComposerMediaItem[];
  onChange: (items: ComposerMediaItem[]) => void;
  validationError: string | null;
  workspaceId?: string;
  accessToken?: string;
}

export function computeMediaValidationError(
  items: ComposerMediaItem[],
  enabledPlatforms: PlatformId[],
): string | null {
  const videos = items.filter((item) => item.kind === "video").length;
  const images = items.filter((item) => item.kind === "image").length;
  const mixIssue = videoMixProblem(videos, images);
  if (mixIssue) {
    return videos > 1
      ? "Apenas 1 vídeo por publicação."
      : "Não é possível misturar vídeo e imagens na mesma publicação.";
  }

  for (const platform of enabledPlatforms) {
    const spec = PLATFORM_SPECS[platform];
    if (images > spec.maxImages) {
      return `${spec.label} aceita no máximo ${spec.maxImages} imagens por publicação.`;
    }
  }

  return mediaSizeProblem(enabledPlatforms, items);
}

function formatVideoDuration(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatVideoMetaSummary(item: ComposerMediaItem): string | null {
  if (item.kind !== "video") return null;
  const parts: string[] = [];
  if (item.width && item.height) {
    parts.push(`${item.width}×${item.height}`);
  }
  const dur = formatVideoDuration(item.durationSeconds);
  if (dur) {
    parts.push(dur);
  }
  if (item.codec) {
    parts.push(item.codec.toUpperCase());
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function MediaAttachmentBar({
  items,
  onChange,
  validationError,
  workspaceId = "local",
  accessToken,
}: MediaAttachmentBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<Map<string, File>>(new Map());
  const probesRef = useRef<Map<string, VideoProbeResult>>(new Map());
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const itemsRef = useRef<ComposerMediaItem[]>(items);
  itemsRef.current = items;

  const store = useAppStore((s) => s.store);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultItems, setVaultItems] = useState<MediaItem[]>([]);
  const [vaultUrls, setVaultUrls] = useState<Map<string, string>>(new Map());
  const [vaultLoading, setVaultLoading] = useState(false);

  const openVaultPicker = async () => {
    setVaultOpen(true);
    setVaultLoading(true);
    try {
      const all = await store.listMediaItems(workspaceId);
      const compatible = all.filter(
        (m) => m.mime.startsWith("image/") || m.mime === "video/mp4",
      );
      setVaultItems(compatible);
      const paths = [
        ...new Set(compatible.map((m) => m.remoteUrl).filter((p): p is string => Boolean(p))),
      ];
      if (paths.length > 0) {
        const signed = await signMediaPaths(paths, workspaceId);
        setVaultUrls(signed);
      } else {
        setVaultUrls(new Map());
      }
    } finally {
      setVaultLoading(false);
    }
  };

  const attachFromVault = (m: MediaItem) => {
    if (itemsRef.current.some((it) => it.id === m.id)) {
      setVaultOpen(false);
      return;
    }
    const isVideo = m.mime === "video/mp4" || m.mime.startsWith("video/");
    const r2Key = extractR2StorageKey(m.remoteUrl);
    const provider: ComposerMediaItem["storageProvider"] = isR2StorageKey(m.remoteUrl)
      ? "r2"
      : m.remoteUrl
        ? "supabase"
        : "local";
    const resolvedUrl = m.remoteUrl ? vaultUrls.get(m.remoteUrl) ?? undefined : undefined;
    const attached: ComposerMediaItem = {
      id: m.id,
      name: m.originalName,
      mime: m.mime,
      size: m.size,
      altText: "",
      kind: isVideo ? "video" : "image",
      storageProvider: provider,
      storageKey: r2Key ?? m.remoteUrl ?? undefined,
      url: resolvedUrl,
      uploadStatus: provider === "local" ? "local" : "uploaded",
      uploadProgress: provider === "local" ? undefined : 100,
    };
    commitItems([...itemsRef.current, attached]);
    setVaultOpen(false);
  };

  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      for (const controller of controllers.values()) {
        controller.abort();
      }
      controllers.clear();
    };
  }, []);

  const commitItems = (next: ComposerMediaItem[]) => {
    itemsRef.current = next;
    onChange(next);
  };

  const patchItem = (id: string, patch: Partial<ComposerMediaItem>) => {
    if (!itemsRef.current.some((item) => item.id === id)) return;
    const next = itemsRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item));
    commitItems(next);
  };

  const runItemUpload = async (
    id: string,
    file: File,
    kind: "image" | "video",
    probe: VideoProbeResult | null,
    altText: string,
  ) => {
    const existingController = controllersRef.current.get(id);
    if (existingController) {
      existingController.abort();
    }
    const controller = new AbortController();
    controllersRef.current.set(id, controller);

    const cp = readUploadCheckpoint(getMediaUploadFingerprint(workspaceId, file));
    const initialPercent =
      cp && cp.partCount > 0
        ? Math.min(98, Math.round((cp.completedParts.length / cp.partCount) * 100))
        : 0;

    patchItem(id, {
      uploadStatus: "uploading",
      uploadProgress: initialPercent,
      uploadError: undefined,
      hasPendingCheckpoint: Boolean(cp),
    });

    try {
      const result = await uploadComposerMediaFile({
        workspaceId,
        file,
        kind,
        altText,
        probe,
        accessToken,
        signal: controller.signal,
        onProgress: (ev) => {
          patchItem(id, {
            uploadStatus: "uploading",
            uploadProgress: ev.percent,
          });
        },
      });

      controllersRef.current.delete(id);

      if (result.mode === "local") {
        patchItem(id, {
          storageProvider: "local",
          uploadStatus: "local",
          uploadProgress: undefined,
          hasPendingCheckpoint: false,
        });
        return;
      }

      patchItem(id, {
        storageProvider: "r2",
        storageKey: result.storageKey,
        url: result.url,
        coverStorageKey: result.coverStorageKey,
        width: result.width ?? probe?.width ?? null,
        height: result.height ?? probe?.height ?? null,
        durationSeconds: result.durationSeconds ?? probe?.durationSeconds ?? null,
        codec: result.codec ?? probe?.codec ?? null,
        hasAudio: result.hasAudio ?? probe?.hasAudio,
        fastStart: result.fastStart ?? probe?.fastStart ?? null,
        uploadStatus: "uploaded",
        uploadProgress: 100,
        uploadError: undefined,
        hasPendingCheckpoint: false,
      });
    } catch (err) {
      controllersRef.current.delete(id);
      if (isUploadPausedError(err)) {
        const pausedCp = readUploadCheckpoint(getMediaUploadFingerprint(workspaceId, file));
        const pausedPercent =
          pausedCp && pausedCp.partCount > 0
            ? Math.min(98, Math.round((pausedCp.completedParts.length / pausedCp.partCount) * 100))
            : initialPercent;
        patchItem(id, {
          uploadStatus: "paused",
          uploadProgress: pausedPercent,
          uploadError: undefined,
          hasPendingCheckpoint: Boolean(pausedCp),
        });
        return;
      }

      const message = err instanceof Error ? err.message : "Erro ao enviar media.";
      patchItem(id, {
        uploadStatus: "error",
        uploadError: message,
      });
    }
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadNotice(null);

    const workerReady = isR2UploadConfigured() && Boolean(await resolveUploadAccessToken(accessToken));
    const next = [...itemsRef.current];
    const pendingTasks: Array<{ id: string; file: File; kind: "image" | "video" }> = [];

    for (const file of Array.from(fileList)) {
      const isVideo = file.type.startsWith("video/");
      let bytes: Uint8Array | undefined;
      try {
        const slice = file.slice(0, 32);
        if (typeof slice.arrayBuffer === "function") {
          bytes = new Uint8Array(await slice.arrayBuffer());
        }
      } catch {
        bytes = undefined;
      }

      const check = isVideo
        ? validateVideoUpload({ mime: file.type || "video/mp4", size: file.size, bytes })
        : validateImageUpload({ mime: file.type || "image/png", size: file.size, bytes });

      if (!check.ok) {
        setUploadNotice(`${file.name}: ${check.message}`);
        continue;
      }

      const id = crypto.randomUUID();
      const kind = isVideo ? "video" : "image";
      filesRef.current.set(id, file);

      const pendingCheckpoint =
        isVideo && workerReady && hasPendingUploadCheckpoint(workspaceId, file);
      const cp = pendingCheckpoint
        ? readUploadCheckpoint(getMediaUploadFingerprint(workspaceId, file))
        : null;
      const checkpointPercent =
        cp && cp.partCount > 0
          ? Math.min(98, Math.round((cp.completedParts.length / cp.partCount) * 100))
          : 0;

      next.push({
        id,
        name: file.name,
        mime: check.mime,
        size: file.size,
        altText: "",
        kind,
        storageProvider: workerReady ? "r2" : "local",
        uploadStatus: pendingCheckpoint
          ? "paused"
          : isVideo
            ? "probing"
            : workerReady
              ? "uploading"
              : "local",
        uploadProgress: pendingCheckpoint ? checkpointPercent : workerReady ? 0 : undefined,
        hasPendingCheckpoint: pendingCheckpoint,
        ...(cp
          ? {
            width: cp.width ?? null,
            height: cp.height ?? null,
            durationSeconds: cp.durationSeconds ?? null,
            codec: cp.codec ?? null,
            hasAudio: cp.hasAudio,
            fastStart: cp.fastStart ?? null,
          }
          : {}),
      });

      pendingTasks.push({ id, file, kind });
    }

    commitItems(next);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }

    for (const task of pendingTasks) {
      let probe: VideoProbeResult | null = null;
      if (task.kind === "video") {
        probe = await probeMp4Video(task.file);
        probesRef.current.set(task.id, probe);
        patchItem(task.id, {
          width: probe.width,
          height: probe.height,
          durationSeconds: probe.durationSeconds,
          codec: probe.codec,
          hasAudio: probe.hasAudio,
          fastStart: probe.fastStart,
        });
      }

      const currentItem = itemsRef.current.find((it) => it.id === task.id);
      if (!currentItem) continue;

      if (currentItem.hasPendingCheckpoint) {
        // Park & resume: keep paused so user explicitly clicks Retomar
        patchItem(task.id, { uploadStatus: "paused" });
        continue;
      }

      if (!workerReady) {
        patchItem(task.id, {
          storageProvider: "local",
          uploadStatus: "local",
          uploadProgress: undefined,
        });
        continue;
      }

      void runItemUpload(task.id, task.file, task.kind, probe, currentItem.altText);
    }
  };

  const handleAltChange = (id: string, altText: string) => {
    commitItems(itemsRef.current.map((item) => (item.id === id ? { ...item, altText } : item)));
  };

  const handlePause = (id: string) => {
    const controller = controllersRef.current.get(id);
    if (controller) {
      controller.abort();
    }
  };

  const handleResume = (item: ComposerMediaItem) => {
    const file = filesRef.current.get(item.id);
    if (!file) {
      setUploadNotice(`Volta a selecionar "${item.name}" para retomar o upload.`);
      return;
    }
    const probe = probesRef.current.get(item.id) ?? null;
    void runItemUpload(item.id, file, item.kind, probe, item.altText);
  };

  const handleCancelOrRemove = async (item: ComposerMediaItem) => {
    setUploadNotice(null);
    const controller = controllersRef.current.get(item.id);
    if (controller) {
      controller.abort();
      controllersRef.current.delete(item.id);
    }

    const file = filesRef.current.get(item.id);
    const isMultipartActive =
      item.kind === "video" &&
      (item.uploadStatus === "uploading" ||
        item.uploadStatus === "paused" ||
        item.hasPendingCheckpoint);

    if (isMultipartActive && file) {
      await abortComposerMediaUpload({
        workspaceId,
        file,
        accessToken,
      });
    }

    filesRef.current.delete(item.id);
    probesRef.current.delete(item.id);
    commitItems(itemsRef.current.filter((entry) => entry.id !== item.id));
  };

  const activeError = validationError ?? uploadNotice;

  return (
    <div className="space-y-3 border-t border-outline-variant pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4"
            aria-label="Selecionar ficheiros de media locais"
            onChange={(e) => void handleFilesSelected(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low"
          >
            <Icon icon={ImagePlus} size={14} />
            <span>Anexar media</span>
          </button>
          <button
            type="button"
            onClick={() => void openVaultPicker()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low"
          >
            <Icon icon={FolderOpen} size={14} />
            <span>Escolher do Acervo</span>
          </button>
          <span className="font-mono text-xs tabular-nums text-on-surface-variant">
            {items.length} anexo(s)
          </span>
        </div>
        <span className="text-xs text-on-surface-variant">
          PNG, JPEG, WebP, GIF (≤ 10 MB) ou MP4 (≤ 300 MB)
        </span>
      </div>

      {activeError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-sm border border-error/40 bg-error/5 px-3 py-2 text-xs text-error"
        >
          <Icon icon={AlertCircle} size={14} className="mt-0.5 shrink-0" />
          <span>{activeError}</span>
        </div>
      )}

      {items.length > 0 && (
        <ul className="divide-y divide-outline-variant rounded-sm border border-outline-variant bg-surface-container-low">
          {items.map((item) => {
            const videoMeta = formatVideoMetaSummary(item);
            const progress = Math.max(0, Math.min(100, item.uploadProgress ?? 0));
            const isUploading = item.uploadStatus === "uploading";
            const isProbing = item.uploadStatus === "probing";
            const isPaused = item.uploadStatus === "paused";
            const isUploaded = item.uploadStatus === "uploaded";
            const isError = item.uploadStatus === "error";
            const canCancel = isUploading || isPaused || Boolean(item.hasPendingCheckpoint);

            return (
              <li key={item.id} className="space-y-2 p-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2 min-w-0 sm:w-56">
                    <Icon
                      icon={item.kind === "video" ? Film : ImagePlus}
                      size={15}
                      className="shrink-0 text-on-surface-variant"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-on-surface" title={item.name}>
                        {item.name}
                      </p>
                      <p className="font-mono text-xs tabular-nums text-outline">
                        {formatBytes(item.size)}
                        {videoMeta ? ` · ${videoMeta}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex-1">
                    <input
                      type="text"
                      value={item.altText}
                      onChange={(e) => handleAltChange(item.id, e.target.value)}
                      placeholder="Descrição alternativa para acessibilidade..."
                      aria-label={`Texto alternativo para ${item.name}`}
                      className="min-h-[36px] w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface transition-colors focus:border-primary"
                    />
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {isUploading && (
                      <button
                        type="button"
                        onClick={() => handlePause(item.id)}
                        aria-label={`Pausar upload de ${item.name}`}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high"
                      >
                        <Icon icon={Pause} size={13} />
                        <span>Pausar</span>
                      </button>
                    )}

                    {(isPaused || isError) && (
                      <button
                        type="button"
                        onClick={() => handleResume(item)}
                        aria-label={
                          isError
                            ? `Tentar novamente upload de ${item.name}`
                            : `Retomar upload de ${item.name}`
                        }
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-active"
                      >
                        <Icon icon={isError ? RotateCcw : Play} size={13} />
                        <span>{isError ? "Tentar novamente" : "Retomar"}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleCancelOrRemove(item)}
                      aria-label={
                        canCancel
                          ? `Cancelar upload de ${item.name}`
                          : `Remover ${item.name}`
                      }
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface-variant transition-colors hover:border-error/40 hover:text-error"
                    >
                      <Icon icon={canCancel ? X : Trash2} size={13} />
                      <span>{canCancel ? "Cancelar" : "Remover"}</span>
                    </button>
                  </div>
                </div>

                {(isProbing || isUploading || isPaused || isUploaded || isError) && (
                  <div className="space-y-1">
                    {(isUploading || isPaused) && (
                      <div className="flex items-center gap-2">
                        <div
                          role="progressbar"
                          aria-valuenow={progress}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`Progresso de upload de ${item.name}`}
                          className="h-1.5 flex-1 overflow-hidden rounded-xs bg-surface-container-high"
                        >
                          <div
                            className={`h-full transition-all duration-150 ${isPaused ? "bg-warning" : "bg-primary"
                              }`}
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                          {progress}%
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      {isProbing && (
                        <span className="text-on-surface-variant">
                          A analisar metadados MP4...
                        </span>
                      )}
                      {isUploading && (
                        <span className="text-on-surface-variant">
                          A enviar para R2...
                        </span>
                      )}
                      {isPaused && (
                        <span className="font-medium text-on-surface">
                          {item.hasPendingCheckpoint
                            ? `Upload anterior pendente (${progress}%) — clica em Retomar.`
                            : `Upload pausado (${progress}%).`}
                        </span>
                      )}
                      {isUploaded && (
                        <span className="inline-flex items-center gap-1 text-success">
                          <Icon icon={CheckCircle2} size={13} />
                          <span>Armazenado em R2</span>
                        </span>
                      )}
                      {isError && (
                        <span className="text-error">
                          {item.uploadError || "Falha no upload para R2."}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ModalDialog
        open={vaultOpen}
        title="Escolher do Acervo Editorial"
        subtitle="Seleciona uma imagem ou vídeo já carregado neste workspace."
        onClose={() => setVaultOpen(false)}
        maxWidthClass="max-w-xl"
      >
        {vaultLoading ? (
          <p className="py-6 text-center text-xs text-on-surface-variant" role="status">
            A carregar ficheiros do acervo...
          </p>
        ) : vaultItems.length === 0 ? (
          <p className="py-6 text-center text-xs text-on-surface-variant">
            Sem imagens ou vídeos compatíveis no Acervo Editorial ainda.
          </p>
        ) : (
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[60vh] overflow-y-auto">
            {vaultItems.map((m) => {
              const preview = m.remoteUrl ? vaultUrls.get(m.remoteUrl) : undefined;
              const alreadyAttached = items.some((it) => it.id === m.id);
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    disabled={alreadyAttached}
                    onClick={() => attachFromVault(m)}
                    className="w-full text-left rounded-md border border-outline-variant bg-surface p-2 hover:border-primary transition-colors disabled:opacity-50 space-y-1.5"
                  >
                    <div className="h-20 w-full flex items-center justify-center rounded bg-surface-container overflow-hidden">
                      {preview && m.mime.startsWith("image/") ? (
                        <img src={preview} alt={m.originalName} className="h-full w-full object-cover" />
                      ) : (
                        <Icon icon={m.mime.startsWith("video/") ? Film : ImagePlus} size={22} className="text-on-surface-variant" />
                      )}
                    </div>
                    <p className="truncate text-xs font-medium text-on-surface" title={m.originalName}>
                      {m.originalName}
                    </p>
                    <p className="font-mono text-[11px] text-on-surface-variant">
                      {alreadyAttached ? "Já anexado" : formatBytes(m.size)}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </ModalDialog>
    </div>
  );
}
