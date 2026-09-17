import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  formatBannedFramings,
  parseBannedFramings,
  setOnboardingStorageAdapter,
  useOnboardingStore,
} from "./onboarding";
import type { Workspace } from "@ghost/domain";

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe("onboarding store", () => {
  let mockStorage: Storage;

  beforeEach(() => {
    mockStorage = createMockStorage();
    setOnboardingStorageAdapter(mockStorage);
    useOnboardingStore.setState({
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
    });
  });

  afterEach(() => {
    setOnboardingStorageAdapter(null);
  });

  it("não permite gerar sem dados completos", () => {
    expect(useOnboardingStore.getState().canGenerate).toBe(false);
  });

  it("avança para redacao depois de preencher conta", () => {
    useOnboardingStore.getState().setAccount("Minha Conta", "P3", "Ser referência técnica", "autoridade calma");
    const s = useOnboardingStore.getState();
    expect(s.step).toBe("redacao");
    expect(s.name).toBe("Minha Conta");
    expect(s.persona).toBe("P3");
  });

  it("avança para historia depois de preencher redação", () => {
    useOnboardingStore.getState().setAccount("Conta", "P2", "Liderar equipas", "direto");
    useOnboardingStore.getState().setRedaction("nome do cliente", "um cliente");
    expect(useOnboardingStore.getState().step).toBe("historia");
  });

  it("permite gerar quando tudo está preenchido", () => {
    const s = useOnboardingStore.getState();
    s.setAccount("Conta", "P1", "Crescer na área", "próximo");
    s.setRedaction("nome do cliente", "um cliente");
    s.setStory({ storyTitle: "Primeiro projeto", storyContext: "Contexto real", storyFact: "Resultado incrível" });
    expect(useOnboardingStore.getState().canGenerate).toBe(true);
  });

  it("regista a história parcialmente", () => {
    useOnboardingStore.getState().setStory({ storyNumber: "+32%" });
    expect(useOnboardingStore.getState().storyNumber).toBe("+32%");
  });

  it("aceita o SSI autorreportado logo no passo de conta (0–100, opcional)", () => {
    useOnboardingStore.setState({ ssi: "45" });
    expect(useOnboardingStore.getState().ssi).toBe("45");
  });

  it("LEAK-01: isolamento de dados do onboarding por utilizador", () => {
    // 1. Utilizador A preenche onboarding
    mockStorage.setItem("ghost.session", JSON.stringify({ id: "user-alpha", email: "alpha@test.local" }));
    useOnboardingStore.getState().setAccount("Marca Alpha", "P1", "Objetivo Alpha", "Voz Alpha");
    
    // Verifica que o storage persistiu com a chave escopada ao user-alpha
    const storedAlpha = mockStorage.getItem("ghost.onboarding.v1:user-alpha");
    expect(storedAlpha).toBeTruthy();
    expect(storedAlpha).toContain("Marca Alpha");

    // 2. Simula troca de utilizador (login de Beta)
    mockStorage.setItem("ghost.session", JSON.stringify({ id: "user-beta", email: "beta@test.local" }));
    useOnboardingStore.getState().resetOnboarding();

    // Utilizador Beta tem o onboarding limpo
    expect(useOnboardingStore.getState().name).toBe("");
    expect(useOnboardingStore.getState().goals).toBe("");

    // O storage do Utilizador Alpha continua intacto na sua própria chave sem vazamento
    const storedAlphaAfter = mockStorage.getItem("ghost.onboarding.v1:user-alpha");
    expect(storedAlphaAfter).toContain("Marca Alpha");

    // O storage do Utilizador Beta não tem dados do Alpha
    const storedBeta = mockStorage.getItem("ghost.onboarding.v1:user-beta");
    expect(storedBeta ?? "").not.toContain("Marca Alpha");
  });

  it("resetOnboarding limpa os dados do utilizador ativo", () => {
    mockStorage.setItem("ghost.session", JSON.stringify({ id: "user-gamma", email: "gamma@test.local" }));
    useOnboardingStore.getState().setAccount("Marca Gamma", "P2", "Objetivo Gamma", "Voz Gamma");
    
    expect(mockStorage.getItem("ghost.onboarding.v1:user-gamma")).toContain("Marca Gamma");
    
    useOnboardingStore.getState().resetOnboarding();
    expect(mockStorage.getItem("ghost.onboarding.v1:user-gamma") ?? "").not.toContain("Marca Gamma");
    expect(useOnboardingStore.getState().name).toBe("");
  });

  // ---- Fase 2: camada de dados do motor ----

  it("Fase 2: as frases banidas são escritas por linha e guardadas como lista limpa", () => {
    expect(parseBannedFramings("guru\nhustle\n\n  guru  \nmindset")).toEqual([
      "guru",
      "hustle",
      "mindset",
    ]);
    expect(parseBannedFramings("")).toEqual([]);
  });

  it("Fase 2: preloadFromWorkspace traz nicho, público prioritário e frases banidas", () => {
    const ws = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Conta A",
      persona: "P3",
      voice: {
        tone: "autoridade calma",
        audience: "decisores de tecnologia",
        language: "pt-PT",
        volume: "medium",
        preferredHook: null,
        offLimitsTopics: [],
      },
      profile: {
        niche: "segurança corporativa",
        audiencePriority: "CISOs de empresas cotadas",
        bannedFramings: ["guru", "hustle"],
        vocabulary: [],
        evidence: [],
      },
      aiQuotaMonthlyTokens: 100_000,
      aiQuotaUsedTokens: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as Workspace;

    useOnboardingStore.getState().preloadFromWorkspace(ws);
    const s = useOnboardingStore.getState();
    expect(s.isRecalibrating).toBe(true);
    expect(s.niche).toBe("segurança corporativa");
    // O público prioritário manda sobre a descrição genérica da voz.
    expect(s.audiencePriority).toBe("CISOs de empresas cotadas");
    expect(s.goals).toBe("CISOs de empresas cotadas");
    expect(formatBannedFramings(parseBannedFramings(s.bannedFramings))).toBe("guru\nhustle");
  });

  it("Fase 2: sem perfil (conta anterior à fase) o preload não inventa valores", () => {
    const ws = {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Conta Antiga",
      persona: "P2",
      voice: {
        tone: "direto",
        audience: "gestores",
        language: "pt-PT",
        volume: "medium",
        preferredHook: null,
        offLimitsTopics: [],
      },
      aiQuotaMonthlyTokens: 100_000,
      aiQuotaUsedTokens: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as Workspace;

    useOnboardingStore.getState().preloadFromWorkspace(ws);
    const s = useOnboardingStore.getState();
    expect(s.niche).toBe("");
    expect(s.bannedFramings).toBe("");
    // E cai na descrição da voz, que é o que a conta tinha.
    expect(s.audiencePriority).toBe("");
    expect(s.goals).toBe("gestores");
  });

  it("Fase 2: o nível de carreira (persona P1–P5) cruza com o nicho livre", () => {
    useOnboardingStore.getState().setAccount("Conta", "P5", "Imprensa", "institucional");
    useOnboardingStore.setState({ niche: "porta-voz de saúde pública" });
    const s = useOnboardingStore.getState();
    expect(s.persona).toBe("P5");
    expect(s.niche).toBe("porta-voz de saúde pública");
  });
});