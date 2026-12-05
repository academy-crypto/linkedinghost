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
import { useBackgroundTasksStore } from "../../stores/backgroundTasks";
import {
  extractR2StorageKey,
  getMediaUploadFingerprint,
  hasPendingUploadCheckpoint,
  isR2StorageKey,
  isR2UploadConfigured,
  readUploadCheckpoint,
  resolveUploadAccessToken,
} from "../../lib/r2MediaUpload";
import { PLATFORM_SPECS, formatBytes, type ComposerMediaItem } from "./types";

interface MediaAttachmentBarProps {
  items: ComposerMediaItem[];
  onChange: (items: ComposerMediaItem[]) => void;
  validationError: string | null;
  workspaceId?: string;
  draftKey?: string;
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
  draftKey,
  accessToken,
}: MediaAttachmentBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resumeFileInputRef = useRef<HTMLInputElement>(null);
  const resumingItemIdRef = useRef<string | null>(null);
  const itemsRef = useRef<ComposerMediaItem[]>(items);
  itemsRef.current = items;

  const store = useAppStore((s) => s.store);
  const bgUploads = useBackgroundTasksStore((s) => s.uploads);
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

  // Sincroniza estado dos uploads em segundo plano com a lista do Compositor sem abortar ao sair da rota
  useEffect(() => {
    const wsTasks = Object.values(bgUploads).filter((t) => t.workspaceId === workspaceId);
    if (wsTasks.length === 0) return;

    const byId = new Map(wsTasks.map((t) => [t.id, t]));
    let changed = false;

    const updated = itemsRef.current.map((existing) => {
      const task = byId.get(existing.id);
      if (!task) return existing;
      const ti = task.item;
      if (
        existing.uploadStatus !== ti.uploadStatus ||
        existing.uploadProgress !== ti.uploadProgress ||
        existing.uploadError !== ti.uploadError ||
        existing.storageKey !== ti.storageKey ||
        existing.url !== ti.url ||
        existing.hasPendingCheckpoint !== ti.hasPendingCheckpoint ||
        existing.width !== ti.width ||
        existing.height !== ti.height ||
        existing.durationSeconds !== ti.durationSeconds ||
        existing.codec !== ti.codec ||
        existing.hasAudio !== ti.hasAudio ||
        existing.fastStart !== ti.fastStart
      ) {
        changed = true;
        return {
          ...existing,
          storageProvider: ti.storageProvider,
          storageKey: ti.storageKey,
          url: ti.url,
          coverStorageKey: ti.coverStorageKey,
          width: ti.width,
          height: ti.height,
          durationSeconds: ti.durationSeconds,
          codec: ti.codec,
          hasAudio: ti.hasAudio,
          fastStart: ti.fastStart,
          uploadStatus: ti.uploadStatus,
          uploadProgress: ti.uploadProgress,
          uploadError: ti.uploadError,
          hasPendingCheckpoint: ti.hasPendingCheckpoint,
        };
      }
      return existing;
    });

    // Se o utilizador voltou ao Compositor no mesmo rascunho e havia uploads ativos/concluídos que ainda não estavam na lista local
    for (const task of wsTasks) {
      const matchesDraft =
        !draftKey || !task.draftKey || task.draftKey === draftKey;
      const isActiveUpload =
        task.status === "probing" ||
        task.status === "uploading" ||
        task.status === "paused";
      const isMatchingCompleted =
        (task.status === "uploaded" || task.status === "error") &&
        Boolean(draftKey && task.draftKey && task.draftKey === draftKey);
      if (
        matchesDraft &&
        (isActiveUpload || isMatchingCompleted) &&
        !updated.some((it) => it.id === task.id)
      ) {
        changed = true;
        updated.push(task.item);
      }
    }

    if (changed) {
      itemsRef.current = updated;
      onChange(updated);
    }
  }, [bgUploads, workspaceId, draftKey, onChange]);

  const commitItems = (next: ComposerMediaItem[]) => {
    itemsRef.current = next;
    onChange(next);
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadNotice(null);

    const workerReady = isR2UploadConfigured() && Boolean(await resolveUploadAccessToken(accessToken));
    const next = [...itemsRef.current];
    const pendingTasks: Array<{
      item: ComposerMediaItem;
      file: File;
      stopAfterProbeIfCheckpoint: boolean;
    }> = [];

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

      const explicitResumeId = resumingItemIdRef.current;
      resumingItemIdRef.current = null;
      const existingPausedMatch = explicitResumeId
        ? next.find((entry) => entry.id === explicitResumeId)
        : next.find(
            (entry) =>
              (entry.uploadStatus === "paused" || entry.uploadStatus === "error") &&
              entry.name === file.name &&
              entry.size === file.size &&
              !useBackgroundTasksStore.getState().hasUploadFile(entry.id),
          );

      const id = existingPausedMatch ? existingPausedMatch.id : crypto.randomUUID();
      const kind = isVideo ? "video" : "image";

      const pendingCheckpoint =
        isVideo && workerReady && hasPendingUploadCheckpoint(workspaceId, file);
      const cp = pendingCheckpoint
        ? readUploadCheckpoint(getMediaUploadFingerprint(workspaceId, file))
        : null;
      const checkpointPercent =
        cp && cp.partCount > 0
          ? Math.min(98, Math.round((cp.completedParts.length / cp.partCount) * 100))
          : 0;

      const shouldResumeImmediately = Boolean(existingPausedMatch);
      const itemEntry: ComposerMediaItem = {
        ...(existingPausedMatch ?? {}),
        id,
        name: file.name,
        mime: check.mime,
        size: file.size,
        altText: existingPausedMatch?.altText ?? "",
        kind,
        storageProvider: workerReady ? "r2" : "local",
        uploadStatus:
          pendingCheckpoint && !shouldResumeImmediately
            ? "paused"
            : isVideo
              ? "probing"
              : workerReady
                ? "uploading"
                : "local",
        uploadProgress:
          pendingCheckpoint && !shouldResumeImmediately
            ? checkpointPercent
            : workerReady
              ? Math.max(existingPausedMatch?.uploadProgress ?? 0, checkpointPercent)
              : undefined,
        hasPendingCheckpoint: pendingCheckpoint,
        uploadError: undefined,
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
      };
      if (existingPausedMatch) {
        const idx = next.findIndex((entry) => entry.id === existingPausedMatch.id);
        if (idx !== -1) next[idx] = itemEntry;
        else next.push(itemEntry);
      } else {
        next.push(itemEntry);
      }
      useBackgroundTasksStore
        .getState()
        .registerPendingUpload(workspaceId, itemEntry, file, undefined, draftKey);

      pendingTasks.push({
        item: itemEntry,
        file,
        stopAfterProbeIfCheckpoint: pendingCheckpoint && !shouldResumeImmediately,
      });
    }

    commitItems(next);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }

    for (const task of pendingTasks) {
      void useBackgroundTasksStore.getState().startUploadTask({
        id: task.item.id,
        workspaceId,
        draftKey,
        item: task.item,
        file: task.file,
        accessToken,
        localOnly: !workerReady,
        stopAfterProbeIfCheckpoint: task.stopAfterProbeIfCheckpoint,
      });
    }
  };

  const handleAltChange = (id: string, altText: string) => {
    commitItems(itemsRef.current.map((item) => (item.id === id ? { ...item, altText } : item)));
    useBackgroundTasksStore.getState().syncUploadAltText(id, altText);
  };

  const handlePause = (id: string) => {
    useBackgroundTasksStore.getState().pauseUploadTask(id);
  };

  const handleResume = (item: ComposerMediaItem) => {
    const resumed = useBackgroundTasksStore.getState().resumeUploadTask(item.id, accessToken);
    if (!resumed) {
      resumingItemIdRef.current = item.id;
      setUploadNotice(`Volta a selecionar "${item.name}" para retomar o upload.`);
      resumeFileInputRef.current?.click();
    }
  };

  const handleCancelOrRemove = async (item: ComposerMediaItem) => {
    setUploadNotice(null);
    await useBackgroundTasksStore.getState().cancelOrRemoveUploadTask(item.id, workspaceId, accessToken);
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
          <input
            ref={resumeFileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4"
            aria-label="Reanexar ficheiro para retomar upload"
            onChange={(e) => {
              void handleFilesSelected(e.target.files);
              e.target.value = "";
            }}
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
                    <p className="font-mono text-xs text-on-surface-variant">
                      {alreadyAttached ? "Já anexado" : formatBytes(m.size)}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-4 flex justify-end border-t border-outline-variant/60 pt-3">
          <button
            type="button"
            onClick={() => setVaultOpen(false)}
            className="inline-flex min-h-[36px] items-center rounded-sm border border-outline-variant bg-surface px-4 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
          >
            Fechar
          </button>
        </div>
      </ModalDialog>
    </div>
  );
}
