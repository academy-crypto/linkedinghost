import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useOnboardingStore, setOnboardingStorageAdapter } from "./onboarding";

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
});