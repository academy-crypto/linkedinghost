import { create } from "zustand";
import type { ComposerMediaItem } from "../components/composer/types";
import {
  abortComposerMediaUpload,
  getMediaUploadFingerprint,
  isUploadPausedError,
  readUploadCheckpoint,
  uploadComposerMediaFile,
} from "../lib/r2MediaUpload";
import { registerSessionResetHook } from "../lib/store";
import { probeMp4Video, type VideoProbeResult } from "../lib/videoProbe";

export type BackgroundAiTaskKind =
  | "concierge_chat"
  | "concierge_package"
  | "architect_narrative"
  | "architect_headline"
  | "architect_about"
  | "architect_hashtags"
  | "composer_adapt"
  | "calendar_topic";

export interface BackgroundUploadTask {
  id: string;
  workspaceId: string;
  draftKey?: string;
  item: ComposerMediaItem;
  status: "probing" | "uploading" | "paused" | "uploaded" | "error" | "local";
  progress: number;
  error?: string;
  updatedAt: number;
}

export interface BackgroundAiTask {
  id: string;
  workspaceId: string;
  kind: BackgroundAiTaskKind;
  targetPage: "concierge" | "architect" | "calendar" | "composer";
  label: string;
  status: "running" | "done" | "error";
  result?: unknown;
  error?: string;
  consumed: boolean;
  createdAt: number;
  completedAt?: number;
}

interface StartUploadParams {
  id: string;
  workspaceId: string;
  draftKey?: string;
  item: ComposerMediaItem;
  file: File;
  probe?: VideoProbeResult | null;
  accessToken?: string;
  localOnly?: boolean;
  stopAfterProbeIfCheckpoint?: boolean;
}

interface RunAiTaskParams<T> {
  id?: string;
  workspaceId: string;
  kind: BackgroundAiTaskKind;
  targetPage: "concierge" | "architect" | "calendar" | "composer";
  label: string;
  runner: () => Promise<T>;
}

interface BackgroundTasksState {
  uploads: Record<string, BackgroundUploadTask>;
  aiTasks: Record<string, BackgroundAiTask>;
  registerPendingUpload: (
    workspaceId: string,
    item: ComposerMediaItem,
    file: File,
    probe?: VideoProbeResult | null,
    draftKey?: string,
  ) => void;
  startUploadTask: (params: StartUploadParams) => Promise<void>;
  pauseUploadTask: (id: string) => void;
  resumeUploadTask: (id: string, accessToken?: string) => boolean;
  cancelOrRemoveUploadTask: (id: string, workspaceId: string, accessToken?: string) => Promise<void>;
  dismissCompletedUploadsForWorkspace: (workspaceId: string, draftKey?: string) => void;
  syncUploadAltText: (id: string, altText: string) => void;
  hasUploadFile: (id: string) => boolean;
  runAiTask: <T>(params: RunAiTaskParams<T>) => Promise<T>;
  markAiTaskConsumed: (id: string) => void;
  dismissTask: (id: string) => void;
  resetAll: () => void;
}

const activeControllers = new Map<string, AbortController>();
const uploadFiles = new Map<string, File>();
const uploadProbes = new Map<string, VideoProbeResult | null>();

function checkpointProgress(workspaceId: string, file: File): { progress: number; hasCp: boolean } {
  const cp = readUploadCheckpoint(getMediaUploadFingerprint(workspaceId, file));
  if (cp && cp.partCount > 0) {
    return {
      progress: Math.min(98, Math.round((cp.completedParts.length / cp.partCount) * 100)),
      hasCp: true,
    };
  }
  return { progress: 0, hasCp: false };
}

export const useBackgroundTasksStore = create<BackgroundTasksState>((set, get) => ({
  uploads: {},
  aiTasks: {},

  registerPendingUpload: (workspaceId, item, file, probe, draftKey) => {
    uploadFiles.set(item.id, file);
    if (probe !== undefined && probe !== null) {
      uploadProbes.set(item.id, probe);
    }
    set((state) => ({
      uploads: {
        ...state.uploads,
        [item.id]: {
          id: item.id,
          workspaceId,
          draftKey,
          item,
          status: item.uploadStatus ?? "local",
          progress: item.uploadProgress ?? 0,
          error: item.uploadError,
          updatedAt: Date.now(),
        },
      },
    }));
  },

  startUploadTask: async ({
    id,
    workspaceId,
    draftKey,
    item,
    file,
    probe,
    accessToken,
    localOnly = false,
    stopAfterProbeIfCheckpoint = false,
  }) => {
    const prevController = activeControllers.get(id);
    if (prevController) prevController.abort();

    const controller = new AbortController();
    activeControllers.set(id, controller);
    uploadFiles.set(id, file);

    let resolvedProbe: VideoProbeResult | null =
      probe !== undefined ? probe : uploadProbes.get(id) ?? null;
    const needsProbe =
      item.kind === "video" && probe === undefined && uploadProbes.get(id) == null;

    const { progress: initialPercent, hasCp } = checkpointProgress(workspaceId, file);
    const initialStatus: BackgroundUploadTask["status"] = needsProbe
      ? "probing"
      : localOnly
        ? "local"
        : "uploading";

    const initialItem: ComposerMediaItem = {
      ...item,
      uploadStatus: initialStatus,
      uploadProgress: localOnly ? undefined : initialPercent,
      uploadError: undefined,
      hasPendingCheckpoint: hasCp || item.hasPendingCheckpoint,
    };

    set((state) => ({
      uploads: {
        ...state.uploads,
        [id]: {
          id,
          workspaceId,
          draftKey: draftKey ?? state.uploads[id]?.draftKey,
          item: initialItem,
          status: initialStatus,
          progress: localOnly ? 0 : initialPercent,
          updatedAt: Date.now(),
        },
      },
    }));

    if (needsProbe) {
      try {
        resolvedProbe = await probeMp4Video(file);
      } catch {
        resolvedProbe = null;
      }

      if (controller.signal.aborted) {
        activeControllers.delete(id);
        set((state) => {
          const existing = state.uploads[id];
          if (!existing) return state;
          const { progress: pausedPercent, hasCp: pausedHasCp } = checkpointProgress(workspaceId, file);
          return {
            uploads: {
              ...state.uploads,
              [id]: {
                ...existing,
                status: "paused",
                progress: pausedPercent,
                item: {
                  ...existing.item,
                  uploadStatus: "paused",
                  uploadProgress: pausedPercent,
                  hasPendingCheckpoint: pausedHasCp,
                },
                updatedAt: Date.now(),
              },
            },
          };
        });
        return;
      }

      uploadProbes.set(id, resolvedProbe);
      set((state) => {
        const existing = state.uploads[id];
        if (!existing) return state;
        const metaItem: ComposerMediaItem = {
          ...existing.item,
          ...(resolvedProbe
            ? {
                width: resolvedProbe.width,
                height: resolvedProbe.height,
                durationSeconds: resolvedProbe.durationSeconds,
                codec: resolvedProbe.codec,
                hasAudio: resolvedProbe.hasAudio,
                fastStart: resolvedProbe.fastStart,
              }
            : {}),
        };
        return {
          uploads: {
            ...state.uploads,
            [id]: {
              ...existing,
              item: metaItem,
              updatedAt: Date.now(),
            },
          },
        };
      });
    } else if (probe !== undefined) {
      uploadProbes.set(id, probe);
    }

    if (stopAfterProbeIfCheckpoint && (hasCp || item.hasPendingCheckpoint)) {
      activeControllers.delete(id);
      set((state) => {
        const existing = state.uploads[id];
        if (!existing) return state;
        return {
          uploads: {
            ...state.uploads,
            [id]: {
              ...existing,
              status: "paused",
              progress: initialPercent,
              item: {
                ...existing.item,
                uploadStatus: "paused",
                uploadProgress: initialPercent,
                hasPendingCheckpoint: true,
              },
              updatedAt: Date.now(),
            },
          },
        };
      });
      return;
    }

    if (localOnly) {
      activeControllers.delete(id);
      set((state) => {
        const existing = state.uploads[id];
        if (!existing) return state;
        return {
          uploads: {
            ...state.uploads,
            [id]: {
              ...existing,
              status: "local",
              progress: 0,
              error: undefined,
              item: {
                ...existing.item,
                storageProvider: "local",
                uploadStatus: "local",
                uploadProgress: undefined,
                hasPendingCheckpoint: false,
              },
              updatedAt: Date.now(),
            },
          },
        };
      });
      return;
    }

    set((state) => {
      const existing = state.uploads[id];
      if (!existing || existing.status === "uploading") return state;
      return {
        uploads: {
          ...state.uploads,
          [id]: {
            ...existing,
            status: "uploading",
            progress: initialPercent,
            item: {
              ...existing.item,
              uploadStatus: "uploading",
              uploadProgress: initialPercent,
            },
            updatedAt: Date.now(),
          },
        },
      };
    });

    try {
      const result = await uploadComposerMediaFile({
        workspaceId,
        file,
        kind: item.kind,
        altText: item.altText,
        probe: resolvedProbe,
        accessToken,
        signal: controller.signal,
        onProgress: (ev) => {
          set((state) => {
            const existing = state.uploads[id];
            if (!existing) return state;
            return {
              uploads: {
                ...state.uploads,
                [id]: {
                  ...existing,
                  status: "uploading",
                  progress: ev.percent,
                  item: {
                    ...existing.item,
                    uploadStatus: "uploading",
                    uploadProgress: ev.percent,
                  },
                  updatedAt: Date.now(),
                },
              },
            };
          });
        },
      });

      activeControllers.delete(id);

      set((state) => {
        const existing = state.uploads[id];
        if (!existing) return state;

        if (result.mode === "local") {
          return {
            uploads: {
              ...state.uploads,
              [id]: {
                ...existing,
                status: "local",
                progress: 0,
                error: undefined,
                item: {
                  ...existing.item,
                  storageProvider: "local",
                  uploadStatus: "local",
                  uploadProgress: undefined,
                  hasPendingCheckpoint: false,
                },
                updatedAt: Date.now(),
              },
            },
          };
        }

        return {
          uploads: {
            ...state.uploads,
            [id]: {
              ...existing,
              status: "uploaded",
              progress: 100,
              error: undefined,
              item: {
                ...existing.item,
                storageProvider: "r2",
                storageKey: result.storageKey,
                url: result.url,
                coverStorageKey: result.coverStorageKey,
                width: result.width ?? resolvedProbe?.width ?? null,
                height: result.height ?? resolvedProbe?.height ?? null,
                durationSeconds: result.durationSeconds ?? resolvedProbe?.durationSeconds ?? null,
                codec: result.codec ?? resolvedProbe?.codec ?? null,
                hasAudio: result.hasAudio ?? resolvedProbe?.hasAudio,
                fastStart: result.fastStart ?? resolvedProbe?.fastStart ?? null,
                uploadStatus: "uploaded",
                uploadProgress: 100,
                uploadError: undefined,
                hasPendingCheckpoint: false,
              },
              updatedAt: Date.now(),
            },
          },
        };
      });
    } catch (err) {
      activeControllers.delete(id);
      if (isUploadPausedError(err)) {
        const { progress: pausedPercent, hasCp: pausedHasCp } = checkpointProgress(workspaceId, file);
        set((state) => {
          const existing = state.uploads[id];
          if (!existing) return state;
          return {
            uploads: {
              ...state.uploads,
              [id]: {
                ...existing,
                status: "paused",
                progress: pausedPercent,
                error: undefined,
                item: {
                  ...existing.item,
                  uploadStatus: "paused",
                  uploadProgress: pausedPercent,
                  uploadError: undefined,
                  hasPendingCheckpoint: pausedHasCp,
                },
                updatedAt: Date.now(),
              },
            },
          };
        });
        return;
      }

      const message = err instanceof Error ? err.message : "Erro ao enviar media.";
      set((state) => {
        const existing = state.uploads[id];
        if (!existing) return state;
        return {
          uploads: {
            ...state.uploads,
            [id]: {
              ...existing,
              status: "error",
              error: message,
              item: {
                ...existing.item,
                uploadStatus: "error",
                uploadError: message,
              },
              updatedAt: Date.now(),
            },
          },
        };
      });
    }
  },

  pauseUploadTask: (id) => {
    const controller = activeControllers.get(id);
    if (controller) controller.abort();
  },

  resumeUploadTask: (id, accessToken) => {
    const file = uploadFiles.get(id);
    const task = get().uploads[id];
    if (!file || !task) return false;
    const probe = uploadProbes.has(id) ? (uploadProbes.get(id) ?? null) : undefined;
    void get().startUploadTask({
      id,
      workspaceId: task.workspaceId,
      item: task.item,
      file,
      probe,
      accessToken,
      stopAfterProbeIfCheckpoint: false,
    });
    return true;
  },

  cancelOrRemoveUploadTask: async (id, workspaceId, accessToken) => {
    const controller = activeControllers.get(id);
    if (controller) {
      controller.abort();
      activeControllers.delete(id);
    }

    const existing = get().uploads[id]?.item;
    const file = uploadFiles.get(id);
    const isMultipartActive =
      existing &&
      existing.kind === "video" &&
      (existing.uploadStatus === "uploading" ||
        existing.uploadStatus === "paused" ||
        Boolean(existing.hasPendingCheckpoint));

    if (isMultipartActive && file) {
      await abortComposerMediaUpload({ workspaceId, file, accessToken });
    }

    uploadFiles.delete(id);
    uploadProbes.delete(id);

    set((state) => {
      if (!state.uploads[id]) return state;
      const next = { ...state.uploads };
      delete next[id];
      return { uploads: next };
    });
  },

  syncUploadAltText: (id, altText) => {
    set((state) => {
      const existing = state.uploads[id];
      if (!existing) return state;
      return {
        uploads: {
          ...state.uploads,
          [id]: {
            ...existing,
            item: { ...existing.item, altText },
            updatedAt: Date.now(),
          },
        },
      };
    });
  },

  hasUploadFile: (id) => uploadFiles.has(id),

  runAiTask: async ({ id, workspaceId, kind, targetPage, label, runner }) => {
    const taskId = id ?? `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({
      aiTasks: {
        ...state.aiTasks,
        [taskId]: {
          id: taskId,
          workspaceId,
          kind,
          targetPage,
          label,
          status: "running",
          consumed: false,
          createdAt: Date.now(),
        },
      },
    }));

    try {
      const result = await runner();
      set((state) => {
        const current = state.aiTasks[taskId];
        if (!current) return state;
        return {
          aiTasks: {
            ...state.aiTasks,
            [taskId]: {
              ...current,
              status: "done",
              result,
              error: undefined,
              completedAt: Date.now(),
            },
          },
        };
      });
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erro na tarefa em segundo plano.";
      set((state) => {
        const current = state.aiTasks[taskId];
        if (!current) return state;
        return {
          aiTasks: {
            ...state.aiTasks,
            [taskId]: {
              ...current,
              status: "error",
              error: message,
              completedAt: Date.now(),
            },
          },
        };
      });
      throw err;
    }
  },

  markAiTaskConsumed: (id) => {
    set((state) => {
      const current = state.aiTasks[id];
      if (!current) return state;
      return {
        aiTasks: {
          ...state.aiTasks,
          [id]: { ...current, consumed: true },
        },
      };
    });
  },

  dismissTask: (id) => {
    set((state) => {
      const nextUploads = { ...state.uploads };
      const nextAi = { ...state.aiTasks };
      delete nextUploads[id];
      delete nextAi[id];
      return { uploads: nextUploads, aiTasks: nextAi };
    });
  },

  dismissCompletedUploadsForWorkspace: (workspaceId, draftKey) => {
    set((state) => {
      let changed = false;
      const nextUploads = { ...state.uploads };
      for (const [id, task] of Object.entries(nextUploads)) {
        if (task.workspaceId !== workspaceId) continue;
        if (draftKey && task.draftKey && task.draftKey !== draftKey) continue;
        if (task.status === "uploaded" || task.status === "local" || task.status === "error") {
          delete nextUploads[id];
          uploadFiles.delete(id);
          uploadProbes.delete(id);
          changed = true;
        }
      }
      return changed ? { uploads: nextUploads } : state;
    });
  },

  resetAll: () => {
    for (const controller of activeControllers.values()) {
      controller.abort();
    }
    activeControllers.clear();
    uploadFiles.clear();
    uploadProbes.clear();
    set({ uploads: {}, aiTasks: {} });
  },
}));

registerSessionResetHook(() => {
  useBackgroundTasksStore.getState().resetAll();
});
