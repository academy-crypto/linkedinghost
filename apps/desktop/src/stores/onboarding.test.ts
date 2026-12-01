import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_TONE,
  formatBannedFramings,
  parseBannedFramings,
  setOnboardingStorageAdapter,
  useOnboardingStore,
} from "./onboarding";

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

describe("onboarding store (fluxo 2 passos)", () => {
  let mockStorage: Storage;

  beforeEach(() => {
    mockStorage = createMockStorage();
    setOnboardingStorageAdapter(mockStorage);
    useOnboardingStore.getState().resetOnboarding();
  });

  afterEach(() => {
    setOnboardingStorageAdapter(null);
  });

  it("arranca no passo 'identidade' com persona P2 e campos vazios", () => {
    const s = useOnboardingStore.getState();
    expect(s.step).toBe("identidade");
    expect(s.persona).toBe("P2");
    expect(s.archetypeId).toBeNull();
    expect(s.name).toBe("");
    expect(s.niche).toBe("");
    expect(s.ideaText).toBe("");
    expect(s.hideConfidential).toBe(false);
    expect(s.redactionForbidden).toBe("");
    expect(s.redactionSubstitute).toBe("");
    expect(s.createdWorkspaceId).toBeNull();
    expect(DEFAULT_TONE).toBe("prático e direto");
  });

  it("suporta transições de 2 passos: identidade -> primeiro_post -> done", () => {
    const store = useOnboardingStore.getState();
    store.setName("Maria Silva");
    store.selectArchetype("domain_authority", "P3");
    store.setNiche("Engenharia de Produto");
    store.setCreatedWorkspaceId("ws-123");
    store.setStep("primeiro_post");

    let s = useOnboardingStore.getState();
    expect(s.step).toBe("primeiro_post");
    expect(s.name).toBe("Maria Silva");
    expect(s.archetypeId).toBe("domain_authority");
    expect(s.persona).toBe("P3");
    expect(s.niche).toBe("Engenharia de Produto");
    expect(s.createdWorkspaceId).toBe("ws-123");

    s.setIdeaText("Reduzimos o tempo de entrega para metade com revisões assíncronas.");
    s.setHideConfidential(true);
    s.setRedaction("Empresa Alfa", "uma empresa de logística");

    s = useOnboardingStore.getState();
    expect(s.ideaText).toContain("revisões assíncronas");
    expect(s.hideConfidential).toBe(true);
    expect(s.redactionForbidden).toBe("Empresa Alfa");
    expect(s.redactionSubstitute).toBe("uma empresa de logística");

    s.markDone();
    expect(useOnboardingStore.getState().step).toBe("done");
  });

  it("markDone remove a chave escopada do utilizador no storage", () => {
    mockStorage.setItem(
      "ghost.session",
      JSON.stringify({ id: "user-done", email: "done@test.local" }),
    );
    useOnboardingStore.getState().setName("Conta Done");
    expect(mockStorage.getItem("ghost.onboarding.v1:user-done")).toContain("Conta Done");

    useOnboardingStore.getState().markDone();
    expect(useOnboardingStore.getState().step).toBe("done");
    expect(mockStorage.getItem("ghost.onboarding.v1:user-done")).toBeNull();
  });

  it("migra steps legados ('conta', 'redacao', 'historia') para 'identidade' ao reidratar", async () => {
    mockStorage.setItem(
      "ghost.session",
      JSON.stringify({ id: "user-legacy", email: "legacy@test.local" }),
    );

    for (const legacyStep of ["conta", "redacao", "historia"] as const) {
      mockStorage.setItem(
        "ghost.onboarding.v1:user-legacy",
        JSON.stringify({
          state: {
            step: legacyStep,
            name: `Nome ${legacyStep}`,
            persona: "P4",
            archetypeId: "executive_founder",
            niche: "FinTech",
          },
          version: 0,
        }),
      );

      await useOnboardingStore.persist.rehydrate();
      const s = useOnboardingStore.getState();
      expect(s.step, `step legado ${legacyStep} devia migrar para identidade`).toBe("identidade");
      expect(s.name).toBe(`Nome ${legacyStep}`);
      expect(s.persona).toBe("P4");
    }
  });

  it("preserva steps válidos ('primeiro_post', 'done') ao reidratar e ignora step desconhecido", async () => {
    mockStorage.setItem(
      "ghost.session",
      JSON.stringify({ id: "user-rehydrate", email: "rehydrate@test.local" }),
    );

    mockStorage.setItem(
      "ghost.onboarding.v1:user-rehydrate",
      JSON.stringify({
        state: {
          step: "primeiro_post",
          name: "Ana Costa",
          persona: "P1",
          ideaText: "Ideia guardada antes do F5",
        },
        version: 0,
      }),
    );

    await useOnboardingStore.persist.rehydrate();
    expect(useOnboardingStore.getState().step).toBe("primeiro_post");
    expect(useOnboardingStore.getState().ideaText).toBe("Ideia guardada antes do F5");

    mockStorage.setItem(
      "ghost.onboarding.v1:user-rehydrate",
      JSON.stringify({
        state: {
          step: "invalido_desconhecido",
          name: "Ana Costa",
        },
        version: 0,
      }),
    );
    useOnboardingStore.setState({ step: "identidade" });
    await useOnboardingStore.persist.rehydrate();
    expect(useOnboardingStore.getState().step).toBe("identidade");
  });

  it("LEAK-01: isolamento de dados do onboarding por utilizador", () => {
    mockStorage.setItem(
      "ghost.session",
      JSON.stringify({ id: "user-alpha", email: "alpha@test.local" }),
    );
    useOnboardingStore.getState().setName("Marca Alpha");
    useOnboardingStore.getState().selectArchetype("career_starter", "P1");
    useOnboardingStore.getState().setNiche("Dados & IA");

    const storedAlpha = mockStorage.getItem("ghost.onboarding.v1:user-alpha");
    expect(storedAlpha).toBeTruthy();
    expect(storedAlpha).toContain("Marca Alpha");

    // Troca de utilizador (login de Beta) + resetOnboarding
    mockStorage.setItem(
      "ghost.session",
      JSON.stringify({ id: "user-beta", email: "beta@test.local" }),
    );
    useOnboardingStore.getState().resetOnboarding();

    const betaState = useOnboardingStore.getState();
    expect(betaState.name).toBe("");
    expect(betaState.niche).toBe("");
    expect(betaState.archetypeId).toBeNull();
    expect(betaState.step).toBe("identidade");

    // Storage do Alpha continua intacto; storage do Beta não herda Alpha
    expect(mockStorage.getItem("ghost.onboarding.v1:user-alpha")).toContain("Marca Alpha");
    expect(mockStorage.getItem("ghost.onboarding.v1:user-beta") ?? "").not.toContain("Marca Alpha");
  });

  it("resetOnboarding limpa os dados do utilizador ativo e restaura defaults", () => {
    mockStorage.setItem(
      "ghost.session",
      JSON.stringify({ id: "user-gamma", email: "gamma@test.local" }),
    );
    const store = useOnboardingStore.getState();
    store.setName("Marca Gamma");
    store.selectArchetype("institutional_spokesperson", "P5");
    store.setStep("primeiro_post");
    store.setIdeaText("Nota institucional");
    store.setHideConfidential(true);
    store.setRedaction("Cliente X", "parceiro");
    store.setCreatedWorkspaceId("ws-gamma");

    expect(mockStorage.getItem("ghost.onboarding.v1:user-gamma")).toContain("Marca Gamma");

    useOnboardingStore.getState().resetOnboarding();
    expect(mockStorage.getItem("ghost.onboarding.v1:user-gamma") ?? "").not.toContain("Marca Gamma");

    const s = useOnboardingStore.getState();
    expect(s.step).toBe("identidade");
    expect(s.name).toBe("");
    expect(s.persona).toBe("P2");
    expect(s.archetypeId).toBeNull();
    expect(s.niche).toBe("");
    expect(s.ideaText).toBe("");
    expect(s.hideConfidential).toBe(false);
    expect(s.redactionForbidden).toBe("");
    expect(s.redactionSubstitute).toBe("");
    expect(s.createdWorkspaceId).toBeNull();
  });

  it("parseBannedFramings e formatBannedFramings limpam linhas vazias/duplicadas e fazem round-trip", () => {
    expect(parseBannedFramings("guru\nhustle\n\n  guru  \nmindset")).toEqual([
      "guru",
      "hustle",
      "mindset",
    ]);
    expect(parseBannedFramings("")).toEqual([]);
    expect(formatBannedFramings(["guru", "hustle"])).toBe("guru\nhustle");
    expect(formatBannedFramings(undefined)).toBe("");
    expect(formatBannedFramings(parseBannedFramings("a\n\nb\na"))).toBe("a\nb");
  });
});
