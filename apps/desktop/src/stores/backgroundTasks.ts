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
import type { VideoProbeResult } from "../lib/videoProbe";

export type BackgroundAiTaskKind =
  | "concierge_chat"
  | "concierge_package"
  | "architect_narrative"
  | "architect_headline"
  | "architect_about"
  | "architect_hashtags";

export interface BackgroundUploadTask {
  id: string;
  workspaceId: string;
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
  targetPage: "concierge" | "architect";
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
  item: ComposerMediaItem;
  file: File;
  probe: VideoProbeResult | null;
  accessToken?: string;
}

interface RunAiTaskParams<T> {
  id?: string;
  workspaceId: string;
  kind: BackgroundAiTaskKind;
  targetPage: "concierge" | "architect";
  label: string;
  runner: () => Promise<T>;
}

interface BackgroundTasksState {
  uploads: Record<string, BackgroundUploadTask>;
  aiTasks: Record<string, BackgroundAiTask>;
  registerPendingUpload: (workspaceId: string, item: ComposerMediaItem, file: File, probe?: VideoProbeResult | null) => void;
  startUploadTask: (params: StartUploadParams) => Promise<void>;
  pauseUploadTask: (id: string) => void;
  resumeUploadTask: (id: string, accessToken?: string) => boolean;
  cancelOrRemoveUploadTask: (id: string, workspaceId: string, accessToken?: string) => Promise<void>;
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

  registerPendingUpload: (workspaceId, item, file, probe = null) => {
    uploadFiles.set(item.id, file);
    if (probe !== undefined) uploadProbes.set(item.id, probe);
    set((state) => ({
      uploads: {
        ...state.uploads,
        [item.id]: {
          id: item.id,
          workspaceId,
          item,
          status: item.uploadStatus ?? "local",
          progress: item.uploadProgress ?? 0,
          error: item.uploadError,
          updatedAt: Date.now(),
        },
      },
    }));
  },

  startUploadTask: async ({ id, workspaceId, item, file, probe, accessToken }) => {
    const prevController = activeControllers.get(id);
    if (prevController) prevController.abort();

    const controller = new AbortController();
    activeControllers.set(id, controller);
    uploadFiles.set(id, file);
    uploadProbes.set(id, probe);

    const { progress: initialPercent, hasCp } = checkpointProgress(workspaceId, file);
    const initialItem: ComposerMediaItem = {
      ...item,
      uploadStatus: "uploading",
      uploadProgress: initialPercent,
      uploadError: undefined,
      hasPendingCheckpoint: hasCp,
    };

    set((state) => ({
      uploads: {
        ...state.uploads,
        [id]: {
          id,
          workspaceId,
          item: initialItem,
          status: "uploading",
          progress: initialPercent,
          updatedAt: Date.now(),
        },
      },
    }));

    try {
      const result = await uploadComposerMediaFile({
        workspaceId,
        file,
        kind: item.kind,
        altText: item.altText,
        probe,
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
    const probe = uploadProbes.get(id) ?? null;
    void get().startUploadTask({
      id,
      workspaceId: task.workspaceId,
      item: task.item,
      file,
      probe,
      accessToken,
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
