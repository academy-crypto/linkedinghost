import { create } from "zustand";
import { persist, createJSONStorage, type StateStorage } from "zustand/middleware";
import type { PersonaType, StoryCategory, Workspace } from "@ghost/domain";

let customStorage: Storage | null = null;

export function setOnboardingStorageAdapter(storage: Storage | null): void {
  customStorage = storage;
}

const inMemoryMap = new Map<string, string>();
const inMemoryStorage: Storage = {
  getItem: (key: string) => inMemoryMap.get(key) ?? null,
  setItem: (key: string, value: string) => {
    inMemoryMap.set(key, String(value));
  },
  removeItem: (key: string) => {
    inMemoryMap.delete(key);
  },
  clear: () => {
    inMemoryMap.clear();
  },
  key: (index: number) => Array.from(inMemoryMap.keys())[index] ?? null,
  get length() {
    return inMemoryMap.size;
  },
};

export const getSafeStorage = (): Storage => {
  if (customStorage) return customStorage;
  if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  if (typeof localStorage !== "undefined") return localStorage;
  if (typeof globalThis !== "undefined" && (globalThis as unknown as { localStorage?: Storage }).localStorage) {
    return (globalThis as unknown as { localStorage: Storage }).localStorage;
  }
  return inMemoryStorage;
};

export function getSessionUserId(): string {
  try {
    const raw = getSafeStorage().getItem("ghost.session");
    if (!raw) return "anon";
    const parsed = JSON.parse(raw);
    return typeof parsed?.id === "string" && parsed.id ? parsed.id : "anon";
  } catch {
    return "anon";
  }
}

/** Storage com escopo estrito por user_id (LEAK-01) para evitar vazamento cross-user. */
export const userScopedStorage: StateStorage = {
  getItem: (name: string): string | null => {
    const uid = getSessionUserId();
    return getSafeStorage().getItem(`${name}.v1:${uid}`);
  },
  setItem: (name: string, value: string): void => {
    const uid = getSessionUserId();
    getSafeStorage().setItem(`${name}.v1:${uid}`, value);
  },
  removeItem: (name: string): void => {
    const uid = getSessionUserId();
    getSafeStorage().removeItem(`${name}.v1:${uid}`);
  },
};

/**
 * Estado do onboarding de sessão única (Jornada 1).
 * Objetivo (PRD): voz, uma regra de redação e uma história bastam para
 * gerar o primeiro rascunho.
 */

export interface OnboardingState {
  step: "conta" | "redacao" | "historia" | "done";
  name: string;
  persona: PersonaType;
  goals: string;
  tone: string;
  /** SSI autorreportado (0–100, opcional) — pedido logo no início (v0.2). */
  ssi: string;
  redactionForbidden: string;
  redactionSubstitute: string;
  storyTitle: string;
  storyContext: string;
  storyFact: string;
  storyNumber: string;
  storyCategory: StoryCategory;
  /** Pronto para gerar o primeiro rascunho. */
  canGenerate: boolean;
  /** Indica se é uma recalibração de um workspace já existente */
  isRecalibrating: boolean;
  setAccount: (name: string, persona: PersonaType, goals: string, tone: string) => void;
  setRedaction: (forbidden: string, substitute: string) => void;
  setStory: (partial: Partial<Pick<OnboardingState, "storyTitle" | "storyContext" | "storyFact" | "storyNumber" | "storyCategory">>) => void;
  markDone: () => void;
  preloadFromWorkspace: (ws: Workspace, extra?: { redactionForbidden?: string; redactionSubstitute?: string }) => void;
  resetOnboarding: () => void;
}

const computeCanGenerate = (s: {
  goals: string;
  redactionForbidden: string;
  storyTitle: string;
  storyContext: string;
  storyFact: string;
}): boolean =>
  Boolean(
    s.goals.trim() &&
      s.redactionForbidden.trim() &&
      s.storyTitle.trim() &&
      s.storyContext.trim() &&
      s.storyFact.trim(),
  );

export const useOnboardingStore = create<OnboardingState>()(
  persist(
    (set) => ({
      step: "conta",
      name: "",
      persona: "P2",
      goals: "",
      tone: "prático e direto",
      ssi: "",
      redactionForbidden: "",
      redactionSubstitute: "",
  storyTitle: "",
  storyContext: "",
  storyFact: "",
  storyNumber: "",
  storyCategory: "learning",
  canGenerate: false,
  isRecalibrating: false,
  setAccount: (name, persona, goals, tone) =>
    set((s) => ({
      ...s,
      name,
      persona,
      goals,
      tone,
      step: "redacao",
      canGenerate: computeCanGenerate({
        goals,
        redactionForbidden: s.redactionForbidden,
        storyTitle: s.storyTitle,
        storyContext: s.storyContext,
        storyFact: s.storyFact,
      }),
    })),
  setRedaction: (forbidden, substitute) =>
    set((s) => ({
      ...s,
      redactionForbidden: forbidden,
      redactionSubstitute: substitute,
      step: "historia",
      canGenerate: computeCanGenerate({
        goals: s.goals,
        redactionForbidden: forbidden,
        storyTitle: s.storyTitle,
        storyContext: s.storyContext,
        storyFact: s.storyFact,
      }),
    })),
  setStory: (partial) =>
    set((s) => {
      const next = { ...s, ...partial };
      return {
        ...next,
        canGenerate: computeCanGenerate(next),
      };
    }),
      markDone: () => {
        set({ step: "done", isRecalibrating: false });
        try {
          const uid = getSessionUserId();
          getSafeStorage().removeItem(`ghost.onboarding.v1:${uid}`);
        } catch {
          // ignore
        }
      },
      preloadFromWorkspace: (ws, extra) => {
        const goals = ws.voice?.audience || "";
        const tone = ws.voice?.tone || "prático e direto";
        const redactionForbidden = extra?.redactionForbidden || "";
        const redactionSubstitute = extra?.redactionSubstitute || "";
        set((s) => ({
          ...s,
          step: "conta",
          isRecalibrating: true,
          name: ws.name,
          persona: ws.persona,
          goals,
          tone,
          ssi: "",
          redactionForbidden,
          redactionSubstitute,
          storyTitle: "",
          storyContext: "",
          storyFact: "",
          storyNumber: "",
          storyCategory: "learning",
          canGenerate: false,
        }));
      },
      resetOnboarding: () => {
        try {
          const uid = getSessionUserId();
          getSafeStorage().removeItem(`ghost.onboarding.v1:${uid}`);
        } catch {
          // ignore
        }
        set({
          step: "conta",
          isRecalibrating: false,
          name: "",
          persona: "P2",
          goals: "",
          tone: "prático e direto",
          ssi: "",
          redactionForbidden: "",
          redactionSubstitute: "",
          storyTitle: "",
          storyContext: "",
          storyFact: "",
          storyNumber: "",
          storyCategory: "learning",
          canGenerate: false,
        });
      },
    }),
    {
      name: "ghost.onboarding",
      storage: createJSONStorage(() => userScopedStorage),
    },
  ),
);
