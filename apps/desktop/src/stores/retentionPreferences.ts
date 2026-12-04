import { create } from "zustand";
import { registerSessionResetHook } from "../lib/store";
import { getSafeStorage, getSessionUserId } from "./onboarding";

const STORAGE_KEY_PREFIX = "ghost.retention-prefs.v1:";

interface RetentionPrefsPayload {
  pausedUntilByWorkspace: Record<string, string | null>;
  dismissedWelcomeBackByWorkspace: Record<string, string>;
  celebratedMilestonesByWorkspace: Record<string, string[]>;
}

const EMPTY_PAYLOAD: RetentionPrefsPayload = {
  pausedUntilByWorkspace: {},
  dismissedWelcomeBackByWorkspace: {},
  celebratedMilestonesByWorkspace: {},
};

function currentStorageKey(): string {
  return `${STORAGE_KEY_PREFIX}${getSessionUserId()}`;
}

function readStoredPrefs(): RetentionPrefsPayload {
  try {
    const raw = getSafeStorage().getItem(currentStorageKey());
    if (!raw) return { ...EMPTY_PAYLOAD };
    const parsed = JSON.parse(raw) as Partial<RetentionPrefsPayload>;
    return {
      pausedUntilByWorkspace: parsed.pausedUntilByWorkspace ?? {},
      dismissedWelcomeBackByWorkspace: parsed.dismissedWelcomeBackByWorkspace ?? {},
      celebratedMilestonesByWorkspace: parsed.celebratedMilestonesByWorkspace ?? {},
    };
  } catch {
    return { ...EMPTY_PAYLOAD };
  }
}

function writeStoredPrefs(payload: RetentionPrefsPayload): void {
  try {
    getSafeStorage().setItem(currentStorageKey(), JSON.stringify(payload));
  } catch {
    // ignore storage unavailable
  }
}

interface RetentionPreferencesState extends RetentionPrefsPayload {
  setPauseDays: (workspaceId: string, days: number | null) => string | null;
  syncPauseFromWorkspace: (workspaceId: string, pausedUntil: string | null | undefined) => void;
  dismissWelcomeBack: (workspaceId: string) => void;
  isWelcomeBackDismissedRecently: (workspaceId: string) => boolean;
  markMilestoneCelebrated: (workspaceId: string, key: string) => void;
  reloadForSession: () => void;
  resetAll: () => void;
}

export const useRetentionPreferencesStore = create<RetentionPreferencesState>((set, get) => ({
  ...readStoredPrefs(),

  setPauseDays: (workspaceId, days) => {
    const until =
      days !== null && days > 0
        ? new Date(Date.now() + days * 86_400_000).toISOString()
        : null;
    const nextMap = { ...get().pausedUntilByWorkspace, [workspaceId]: until };
    const payload: RetentionPrefsPayload = {
      pausedUntilByWorkspace: nextMap,
      dismissedWelcomeBackByWorkspace: get().dismissedWelcomeBackByWorkspace,
      celebratedMilestonesByWorkspace: get().celebratedMilestonesByWorkspace,
    };
    writeStoredPrefs(payload);
    set({ pausedUntilByWorkspace: nextMap });
    return until;
  },

  syncPauseFromWorkspace: (workspaceId, pausedUntil) => {
    if (pausedUntil === undefined) return;
    const current = get().pausedUntilByWorkspace[workspaceId] ?? null;
    if (current === pausedUntil) return;
    const nextMap = { ...get().pausedUntilByWorkspace, [workspaceId]: pausedUntil };
    const payload: RetentionPrefsPayload = {
      pausedUntilByWorkspace: nextMap,
      dismissedWelcomeBackByWorkspace: get().dismissedWelcomeBackByWorkspace,
      celebratedMilestonesByWorkspace: get().celebratedMilestonesByWorkspace,
    };
    writeStoredPrefs(payload);
    set({ pausedUntilByWorkspace: nextMap });
  },

  dismissWelcomeBack: (workspaceId) => {
    const nextMap = {
      ...get().dismissedWelcomeBackByWorkspace,
      [workspaceId]: new Date().toISOString(),
    };
    const payload: RetentionPrefsPayload = {
      pausedUntilByWorkspace: get().pausedUntilByWorkspace,
      dismissedWelcomeBackByWorkspace: nextMap,
      celebratedMilestonesByWorkspace: get().celebratedMilestonesByWorkspace,
    };
    writeStoredPrefs(payload);
    set({ dismissedWelcomeBackByWorkspace: nextMap });
  },

  isWelcomeBackDismissedRecently: (workspaceId) => {
    const iso = get().dismissedWelcomeBackByWorkspace[workspaceId];
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return Number.isFinite(t) && Date.now() - t < 7 * 86_400_000;
  },

  markMilestoneCelebrated: (workspaceId, key) => {
    const prev = get().celebratedMilestonesByWorkspace[workspaceId] ?? [];
    if (prev.includes(key)) return;
    const nextMap = {
      ...get().celebratedMilestonesByWorkspace,
      [workspaceId]: [...prev, key],
    };
    const payload: RetentionPrefsPayload = {
      pausedUntilByWorkspace: get().pausedUntilByWorkspace,
      dismissedWelcomeBackByWorkspace: get().dismissedWelcomeBackByWorkspace,
      celebratedMilestonesByWorkspace: nextMap,
    };
    writeStoredPrefs(payload);
    set({ celebratedMilestonesByWorkspace: nextMap });
  },

  reloadForSession: () => {
    set({ ...readStoredPrefs() });
  },

  resetAll: () => {
    try {
      const storage = getSafeStorage();
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(STORAGE_KEY_PREFIX)) keys.push(k);
      }
      for (const k of keys) storage.removeItem(k);
    } catch {
      // ignore
    }
    set({ ...EMPTY_PAYLOAD });
  },
}));

registerSessionResetHook(() => {
  useRetentionPreferencesStore.getState().resetAll();
});
