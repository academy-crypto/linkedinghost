import type { PlatformId } from "@ghost/publishers";
import type { ComposerMediaItem } from "../components/composer/types";
import { registerSessionResetHook } from "../lib/store";
import { getSafeStorage, getSessionUserId } from "./onboarding";

const AUTOSAVE_PREFIX = "ghost.draft-autosave.v1:";

export interface ComposerAutosaveDraft {
  topic: string;
  baseText: string;
  overrides: Partial<Record<PlatformId, string>>;
  enabledPlatforms: PlatformId[];
  mediaItems: ComposerMediaItem[];
  scheduleAt: string;
  selectedStoryId: string | null;
  lastSavedId: string | null;
  updatedAt: string;
}

export interface ArchitectAutosaveDraft {
  coreIdea: string;
  draftBody: string;
  selectedStoryId: string | null;
  niche: string;
  result: string;
  problem: string;
  solution: string;
  about: string;
  hashtagTopic: string;
  generatedHashtags: string[];
  headlines: string[];
  updatedAt: string;
}

interface WorkspaceAutosaveEnvelope {
  composer?: ComposerAutosaveDraft;
  architect?: ArchitectAutosaveDraft;
}

function buildKey(workspaceId: string): string {
  const uid = getSessionUserId();
  return `${AUTOSAVE_PREFIX}${uid}:${workspaceId}`;
}

function readEnvelope(workspaceId: string): WorkspaceAutosaveEnvelope {
  try {
    const raw = getSafeStorage().getItem(buildKey(workspaceId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as WorkspaceAutosaveEnvelope) : {};
  } catch {
    return {};
  }
}

function writeEnvelope(workspaceId: string, env: WorkspaceAutosaveEnvelope): void {
  try {
    const storage = getSafeStorage();
    if (!env.composer && !env.architect) {
      storage.removeItem(buildKey(workspaceId));
      return;
    }
    storage.setItem(buildKey(workspaceId), JSON.stringify(env));
  } catch {
    // storage cheio ou indisponível
  }
}

/** Remove URLs blob: efémeras que não sobrevivem a reload, preservando storageKey/R2. */
function sanitizeMediaForAutosave(items: ComposerMediaItem[]): ComposerMediaItem[] {
  return items.map((item) => {
    const next = { ...item };
    if (typeof next.url === "string" && next.url.startsWith("blob:")) {
      delete next.url;
    }
    if (next.uploadStatus === "probing") {
      next.uploadStatus = next.storageProvider === "local" ? "local" : "paused";
    }
    return next;
  });
}

export function loadComposerAutosave(workspaceId: string): ComposerAutosaveDraft | null {
  const env = readEnvelope(workspaceId);
  return env.composer ?? null;
}

export function saveComposerAutosave(
  workspaceId: string,
  draft: Omit<ComposerAutosaveDraft, "updatedAt">,
): void {
  const hasContent =
    draft.baseText.trim().length > 0 ||
    draft.topic.trim().length > 0 ||
    Object.values(draft.overrides).some((v) => Boolean(v?.trim())) ||
    draft.mediaItems.length > 0 ||
    draft.scheduleAt.trim().length > 0;

  const env = readEnvelope(workspaceId);
  if (!hasContent) {
    if (env.composer) {
      delete env.composer;
      writeEnvelope(workspaceId, env);
    }
    return;
  }

  writeEnvelope(workspaceId, {
    ...env,
    composer: {
      ...draft,
      mediaItems: sanitizeMediaForAutosave(draft.mediaItems),
      updatedAt: new Date().toISOString(),
    },
  });
}

export function clearComposerAutosave(workspaceId: string): void {
  const env = readEnvelope(workspaceId);
  if (!env.composer) return;
  delete env.composer;
  writeEnvelope(workspaceId, env);
}

export function loadArchitectAutosave(workspaceId: string): ArchitectAutosaveDraft | null {
  const env = readEnvelope(workspaceId);
  return env.architect ?? null;
}

export function saveArchitectAutosave(
  workspaceId: string,
  draft: Omit<ArchitectAutosaveDraft, "updatedAt">,
): void {
  const hasContent =
    draft.draftBody.trim().length > 0 ||
    draft.coreIdea.trim().length > 0 ||
    draft.about.trim().length > 0 ||
    draft.headlines.length > 0 ||
    draft.generatedHashtags.length > 0;

  const env = readEnvelope(workspaceId);
  if (!hasContent) {
    if (env.architect) {
      delete env.architect;
      writeEnvelope(workspaceId, env);
    }
    return;
  }

  writeEnvelope(workspaceId, {
    ...env,
    architect: {
      ...draft,
      updatedAt: new Date().toISOString(),
    },
  });
}

export function clearArchitectAutosave(workspaceId: string): void {
  const env = readEnvelope(workspaceId);
  if (!env.architect) return;
  delete env.architect;
  writeEnvelope(workspaceId, env);
}

export function purgeAllDraftAutosaves(): void {
  try {
    const storage = getSafeStorage();
    const keysToDelete: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(AUTOSAVE_PREFIX)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      storage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

registerSessionResetHook(purgeAllDraftAutosaves);
