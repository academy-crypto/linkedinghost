import { beforeEach, describe, expect, it } from "vitest";
import { useOnboardingStore } from "./onboarding";

describe("onboarding store", () => {
  beforeEach(() => {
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
});