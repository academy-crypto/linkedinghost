import { create } from "zustand";
import { persist, createJSONStorage, type StateStorage } from "zustand/middleware";
import type { PersonaType } from "@ghost/domain";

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
  if (
    typeof globalThis !== "undefined" &&
    (globalThis as unknown as { localStorage?: Storage }).localStorage
  ) {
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
 * As frases banidas são escritas uma por linha no formulário e guardadas como
 * array no perfil. Linhas vazias e repetidas caem aqui, não na BD.
 */
export function parseBannedFramings(raw: string): string[] {
  const out: string[] = [];
  for (const line of raw.split("\n")) {
    const value = line.trim();
    if (value.length > 0 && !out.includes(value)) out.push(value);
  }
  return out;
}

/** Inverso de `parseBannedFramings`, para o formulário de definições. */
export function formatBannedFramings(values: readonly string[] | undefined): string {
  return (values ?? []).join("\n");
}

/** Tom de voz de fábrica — o valor que o formulário mostra quando ninguém disse nada. */
export const DEFAULT_TONE = "prático e direto";

export type OnboardingStep = "identidade" | "primeiro_post" | "done";

export interface OnboardingState {
  step: OnboardingStep;
  name: string;
  persona: PersonaType;
  archetypeId: string | null;
  niche: string;
  ideaText: string;
  hideConfidential: boolean;
  redactionForbidden: string;
  redactionSubstitute: string;
  createdWorkspaceId: string | null;
  setStep: (step: OnboardingStep) => void;
  setName: (name: string) => void;
  selectArchetype: (archetypeId: string, persona: PersonaType) => void;
  setNiche: (niche: string) => void;
  setIdeaText: (ideaText: string) => void;
  setHideConfidential: (hideConfidential: boolean) => void;
  setRedaction: (forbidden: string, substitute: string) => void;
  setCreatedWorkspaceId: (id: string | null) => void;
  markDone: () => void;
  resetOnboarding: () => void;
}

const INITIAL_DATA_STATE = {
  step: "identidade" as OnboardingStep,
  name: "",
  persona: "P2" as PersonaType,
  archetypeId: null as string | null,
  niche: "",
  ideaText: "",
  hideConfidential: false,
  redactionForbidden: "",
  redactionSubstitute: "",
  createdWorkspaceId: null as string | null,
};

function normalizePersistedStep(rawStep: unknown, fallback: OnboardingStep): OnboardingStep {
  if (rawStep === "identidade" || rawStep === "primeiro_post" || rawStep === "done") {
    return rawStep;
  }
  if (rawStep === "conta" || rawStep === "redacao" || rawStep === "historia") {
    return "identidade";
  }
  return fallback;
}

export const useOnboardingStore = create<OnboardingState>()(
  persist(
    (set) => ({
      ...INITIAL_DATA_STATE,
      setStep: (step) => set({ step }),
      setName: (name) => set({ name }),
      selectArchetype: (archetypeId, persona) => set({ archetypeId, persona }),
      setNiche: (niche) => set({ niche }),
      setIdeaText: (ideaText) => set({ ideaText }),
      setHideConfidential: (hideConfidential) => set({ hideConfidential }),
      setRedaction: (forbidden, substitute) =>
        set({ redactionForbidden: forbidden, redactionSubstitute: substitute }),
      setCreatedWorkspaceId: (id) => set({ createdWorkspaceId: id }),
      markDone: () => {
        set({ step: "done" });
        try {
          const uid = getSessionUserId();
          getSafeStorage().removeItem(`ghost.onboarding.v1:${uid}`);
        } catch {
          // ignore
        }
      },
      resetOnboarding: () => {
        try {
          const uid = getSessionUserId();
          getSafeStorage().removeItem(`ghost.onboarding.v1:${uid}`);
        } catch {
          // ignore
        }
        set({ ...INITIAL_DATA_STATE });
      },
    }),
    {
      name: "ghost.onboarding",
      storage: createJSONStorage(() => userScopedStorage),
      // Segurança NDA: nunca persistir termos confidenciais proibidos em texto simples no localStorage
      partialize: (state) => ({
        step: state.step,
        name: state.name,
        persona: state.persona,
        archetypeId: state.archetypeId,
        niche: state.niche,
        ideaText: state.ideaText,
        hideConfidential: state.hideConfidential,
        redactionSubstitute: state.redactionSubstitute,
        createdWorkspaceId: state.createdWorkspaceId,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Record<string, unknown>;
        return {
          ...currentState,
          step: normalizePersistedStep(persisted.step, currentState.step),
          name: typeof persisted.name === "string" ? persisted.name : currentState.name,
          persona:
            persisted.persona === "P1" ||
            persisted.persona === "P2" ||
            persisted.persona === "P3" ||
            persisted.persona === "P4" ||
            persisted.persona === "P5"
              ? persisted.persona
              : currentState.persona,
          archetypeId:
            typeof persisted.archetypeId === "string" || persisted.archetypeId === null
              ? persisted.archetypeId
              : currentState.archetypeId,
          niche: typeof persisted.niche === "string" ? persisted.niche : currentState.niche,
          ideaText:
            typeof persisted.ideaText === "string" ? persisted.ideaText : currentState.ideaText,
          hideConfidential:
            typeof persisted.hideConfidential === "boolean"
              ? persisted.hideConfidential
              : currentState.hideConfidential,
          redactionForbidden:
            typeof persisted.redactionForbidden === "string"
              ? persisted.redactionForbidden
              : currentState.redactionForbidden,
          redactionSubstitute:
            typeof persisted.redactionSubstitute === "string"
              ? persisted.redactionSubstitute
              : currentState.redactionSubstitute,
          createdWorkspaceId:
            typeof persisted.createdWorkspaceId === "string" ||
            persisted.createdWorkspaceId === null
              ? persisted.createdWorkspaceId
              : currentState.createdWorkspaceId,
        };
      },
    },
  ),
);
