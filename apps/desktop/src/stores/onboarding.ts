import { create } from "zustand";
import { persist, createJSONStorage, type StateStorage } from "zustand/middleware";
import type { PersonaType, StoryCategory, Workspace } from "@ghost/domain";
import { applySuggestion, archetypeIdForPersona, type FieldSource } from "../lib/archetypes";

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
 *
 * FASE 2 — porque é que apareceram campos novos: o roadmap
 * (`novas-features.md` §2) define o onboarding como o substituto da skill.md
 * escrita à mão por cliente, e para isso tem de capturar a camada de dados que
 * o motor universal consome. Antes desta fase capturava nome, persona,
 * objetivos (que viravam público-alvo), tom, uma regra de redação e uma
 * história — e nada disto chegava ao modelo, porque não existia onde guardar.
 *
 * O nível de carreira NÃO é um campo novo: é o `persona` (P1–P5), o esqueleto
 * que o produto já tinha. O que a Fase 2 acrescenta é cruzá-lo com o `niche`,
 * que passa a ser campo livre — dois P3 de áreas diferentes deixam de receber o
 * mesmo prompt.
 */

export interface OnboardingState {
  step: "conta" | "redacao" | "historia" | "done";
  name: string;
  persona: PersonaType;
  /**
   * Cartão de arquétipo escolhido (`lib/archetypes.ts`). Distinto da persona:
   * a grelha mostra 6 cartões sobre apenas 3 personas (P2, P3, P4 — cada uma
   * partilhada por dois cartões), portanto a persona sozinha não identifica a
   * escolha e acendia dois cartões ao mesmo tempo (achado 3.1). `null` = ainda
   * não escolheu nesta sessão (o valor de omissão nunca conta como escolha).
   */
  archetypeId: string | null;
  goals: string;
  /**
   * De onde veio `goals`: por preencher/default, sugerido pelo arquétipo, ou
   * escrito pela pessoa. Decide se uma sugestão nova pode substituir o valor
   * (Fase A) — ver `lib/archetypes.ts`.
   */
  goalsSource: FieldSource;
  tone: string;
  /** Simétrico de `goalsSource`, para o tom de voz. */
  toneSource: FieldSource;
  /**
   * Headline profissional, editável já no Passo 1. Vive no `Profile` da conta
   * (não no snapshot editorial), mas é capturada aqui porque é no onboarding
   * que a pessoa está a descrever-se.
   *
   * Pedido do dono (2026-09-25): «o utilizador precisa de editar a sua headline
   * logo no onboarding e não consegue — apenas o leva para o LinkedIn». O
   * Passo 1 tinha um cartão «Editar Perfil LinkedIn» que abria linkedin.com.
   */
  headline: string;
  /** Proveniência de `headline`. Ver `lib/archetypes.ts` (`FieldSource`). */
  headlineSource: FieldSource;
  /** Nicho / Topic DNA — campo livre do utilizador (Fase 2). */
  niche: string;
  /** Público alvo prioritário: a quem se fala primeiro (Fase 2). */
  audiencePriority: string;
  /** Frases e enquadramentos banidos, um por linha (Fase 2). */
  bannedFramings: string;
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
  /**
   * Escolhe um arquétipo: grava a identidade do cartão, a persona que o motor
   * consome, e **sugere** tom e público-alvo a partir do preset da persona —
   * sem tocar em campos que a pessoa já tomou para si (Fase A).
   */
  selectArchetype: (archetypeId: string, persona: PersonaType, tone: string, goals: string) => void;
  /** Escrever no público-alvo marca o campo como autoria da pessoa. */
  setGoals: (value: string) => void;
  /** Escolher ou escrever um tom marca o campo como autoria da pessoa. */
  setTone: (value: string) => void;
  /** Escrever a headline marca-a como autoria da pessoa. */
  setHeadline: (value: string) => void;
  /** O import do `Profile.csv` sugere a headline — nunca substitui texto da pessoa. */
  importHeadline: (value: string) => void;
  markDone: () => void;
  preloadFromWorkspace: (
    ws: Workspace,
    extra?: { redactionForbidden?: string; redactionSubstitute?: string; headline?: string },
  ) => void;
  resetOnboarding: () => void;
}

/**
 * As frases banidas são escritas uma por linha no formulário (é o formato que
 * um utilizador consegue colar de uma lista que já tem) e guardadas como array
 * no perfil. Linhas vazias e repetidas caem aqui, não na BD.
 */
export function parseBannedFramings(raw: string): string[] {
  const out: string[] = [];
  for (const line of raw.split("\n")) {
    const value = line.trim();
    if (value.length > 0 && !out.includes(value)) out.push(value);
  }
  return out;
}

/** Inverso de `parseBannedFramings`, para o formulário de recalibração. */
export function formatBannedFramings(values: readonly string[] | undefined): string {
  return (values ?? []).join("\n");
}

/**
 * Tom de voz de fábrica — o valor que o formulário mostra quando ninguém disse
 * nada. É `default`, não `authored`: não sendo escolha de ninguém, não pode
 * bloquear a sugestão do arquétipo (Fase A).
 */
export const DEFAULT_TONE = "prático e direto";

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
      archetypeId: null,
      goals: "",
      goalsSource: "default",
      tone: DEFAULT_TONE,
      toneSource: "default",
      headline: "",
      headlineSource: "default",
      niche: "",
      audiencePriority: "",
      bannedFramings: "",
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
  selectArchetype: (archetypeId, persona, tone, goals) =>
    set((s) => {
      // A regra de merge vive em `lib/archetypes.ts` (pura e testada à parte).
      // O tom nasce com um default de fábrica, que NÃO conta como autoria: se
      // contasse, a sugestão do arquétipo nunca chegava ao campo e a Fase A
      // não teria efeito nenhum.
      const nextTone = applySuggestion({ value: s.tone, source: s.toneSource }, tone);
      const nextGoals = applySuggestion({ value: s.goals, source: s.goalsSource }, goals);
      const next = {
        ...s,
        archetypeId,
        persona,
        tone: nextTone.value,
        toneSource: nextTone.source,
        goals: nextGoals.value,
        goalsSource: nextGoals.source,
      };
      return { ...next, canGenerate: computeCanGenerate(next) };
    }),
  setGoals: (value) =>
    set((s) => {
      // Escrever à mão marca o campo como autoria da pessoa: a partir daqui
      // nenhuma sugestão de arquétipo lhe toca.
      const next = { ...s, goals: value, goalsSource: "authored" as const };
      return { ...next, canGenerate: computeCanGenerate(next) };
    }),
  setTone: (value) => set((s) => ({ ...s, tone: value, toneSource: "authored" as const })),
  setHeadline: (value) =>
    set((s) => ({ ...s, headline: value, headlineSource: "authored" as const })),
  importHeadline: (value) =>
    set((s) => {
      // Mesma regra do tom e do público: um valor que a pessoa ainda não tomou
      // para si pode ser preenchido pelo import; um valor seu nunca é substituído.
      const next = applySuggestion({ value: s.headline, source: s.headlineSource }, value);
      return { ...s, headline: next.value, headlineSource: next.source };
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
        // FASE 2: o público prioritário do perfil manda sobre a descrição
        // genérica da voz — é o campo que a fase acrescentou e o que o
        // utilizador escolheu deliberadamente como "a quem falo primeiro".
        const goals = ws.profile?.audiencePriority || ws.voice?.audience || "";
        const tone = ws.voice?.tone || DEFAULT_TONE;
        const redactionForbidden = extra?.redactionForbidden || "";
        const redactionSubstitute = extra?.redactionSubstitute || "";
        set((s) => ({
          ...s,
          step: "conta",
          isRecalibrating: true,
          name: ws.name,
          persona: ws.persona,
          // A persona vem da conta, não de um clique desta sessão: mostra-se o
          // cartão que lhe corresponde (se existir — P1 e P5 não têm cartão na
          // grelha) só para o ecrã não negar uma escolha já feita. E o
          // tom/público são texto da conta, portanto `authored`: nenhuma
          // sugestão de arquétipo lhes pode passar por cima.
          archetypeId: archetypeIdForPersona(ws.persona),
          goals,
          goalsSource: "authored",
          tone,
          toneSource: "authored",
          // A headline vem do `Profile` gravado (quem chama é o `SettingsPage`,
          // que a vai buscar). `suggested` e não `authored`: não foi escrita
          // nesta sessão, por isso um import pode propor outra — mas é texto da
          // conta e tem de sobreviver à gravação seguinte.
          headline: extra?.headline ?? "",
          headlineSource: "suggested",
          niche: ws.profile?.niche || "",
          audiencePriority: ws.profile?.audiencePriority || "",
          bannedFramings: formatBannedFramings(ws.profile?.bannedFramings),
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
          archetypeId: null,
          goals: "",
          goalsSource: "default",
          tone: DEFAULT_TONE,
          toneSource: "default",
          headline: "",
          headlineSource: "default",
          niche: "",
          audiencePriority: "",
          bannedFramings: "",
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
