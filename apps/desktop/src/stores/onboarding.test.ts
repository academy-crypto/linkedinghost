import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_TONE,
  formatBannedFramings,
  parseBannedFramings,
  setOnboardingStorageAdapter,
  useOnboardingStore,
} from "./onboarding";
import { parseSsi } from "../lib/ssi";
import { archetypeById, archetypeVoiceSuggestion } from "../lib/archetypes";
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
      archetypeId: null,
      goals: "",
      goalsSource: "default",
      tone: "prático e direto",
      toneSource: "default",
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

  // ---- Auditoria 2026-09-24: identidade do arquétipo e Fase A ----

  it("achado 3.1: a escolha é identificada pelo cartão, não pela persona", () => {
    const store = useOnboardingStore.getState();
    const founder = archetypeById("tech_founder")!;
    const investor = archetypeById("vc_investor")!;

    // Os dois cartões partilham a persona P4 — antes, escolher um acendia o outro.
    expect(founder.persona).toBe(investor.persona);

    store.selectArchetype(founder.id, founder.persona, "tom P4", "público P4");
    expect(useOnboardingStore.getState().archetypeId).toBe("tech_founder");

    useOnboardingStore.getState().selectArchetype(investor.id, investor.persona, "tom P4", "público P4");
    const s = useOnboardingStore.getState();
    expect(s.archetypeId).toBe("vc_investor");
    // A persona que o motor consome continua a ser P4 nos dois casos: a
    // correção não mexeu no que é persistido, só na identidade da escolha.
    expect(s.persona).toBe("P4");
  });

  it("Fase A: escolher um arquétipo sugere tom e público a partir do preset do domínio", () => {
    const arch = archetypeById("tech_founder")!;
    const sugestao = archetypeVoiceSuggestion(arch);

    useOnboardingStore.getState().selectArchetype(arch.id, arch.persona, sugestao.tone, sugestao.goals);
    const s = useOnboardingStore.getState();
    expect(s.tone).toBe("visão, concisão e liderança");
    expect(s.goals).toBe("investidores, parceiros e liderança de mercado");
    expect(s.toneSource).toBe("suggested");
    expect(s.goalsSource).toBe("suggested");
  });

  it("Fase A: o tom de fábrica é substituído (se não, a Fase A nunca teria efeito)", () => {
    // O store arranca com tone = DEFAULT_TONE. Foi precisamente tratar esse
    // valor como autoria do utilizador que fez a sugestão não chegar ao campo
    // — este teste é a regressão desse erro.
    expect(useOnboardingStore.getState().tone).toBe(DEFAULT_TONE);
    expect(useOnboardingStore.getState().toneSource).toBe("default");

    const arch = archetypeById("tech_founder")!;
    const sugestao = archetypeVoiceSuggestion(arch);
    useOnboardingStore.getState().selectArchetype(arch.id, arch.persona, sugestao.tone, sugestao.goals);

    expect(useOnboardingStore.getState().tone).toBe("visão, concisão e liderança");
    expect(useOnboardingStore.getState().tone).not.toBe(DEFAULT_TONE);
  });

  it("Fase A: trocar de arquétipo atualiza a sugestão anterior", () => {
    const p4 = archetypeById("tech_founder")!;
    const p2 = archetypeById("culture_builder")!;
    const s4 = archetypeVoiceSuggestion(p4);
    const s2 = archetypeVoiceSuggestion(p2);

    useOnboardingStore.getState().selectArchetype(p4.id, p4.persona, s4.tone, s4.goals);
    expect(useOnboardingStore.getState().goals).toBe("investidores, parceiros e liderança de mercado");

    useOnboardingStore.getState().selectArchetype(p2.id, p2.persona, s2.tone, s2.goals);
    const s = useOnboardingStore.getState();
    expect(s.persona).toBe("P2");
    expect(s.goals).toBe("gestores e líderes de equipa em empresas em crescimento");
    expect(s.goals).not.toBe("investidores, parceiros e liderança de mercado");
  });

  it("Fase A: nunca passa por cima de texto escrito pela pessoa (critério de aceitação do plano)", () => {
    // 1. A pessoa escreve o próprio público e escolhe o próprio tom.
    useOnboardingStore.getState().setGoals("falo para CTOs de retalho");
    useOnboardingStore.getState().setTone("neutro e ponderado");
    expect(useOnboardingStore.getState().goalsSource).toBe("authored");
    expect(useOnboardingStore.getState().toneSource).toBe("authored");

    // 2. Escolhe, e troca, vários arquétipos.
    for (const id of ["tech_founder", "culture_builder", "vc_investor"]) {
      const arch = archetypeById(id)!;
      const sugestao = archetypeVoiceSuggestion(arch);
      useOnboardingStore.getState().selectArchetype(arch.id, arch.persona, sugestao.tone, sugestao.goals);
    }

    // 3. O texto que ela escreveu continua exatamente igual.
    expect(useOnboardingStore.getState().goals).toBe("falo para CTOs de retalho");
    expect(useOnboardingStore.getState().tone).toBe("neutro e ponderado");
  });

  it("Fase A: editar a sugestão recebida passa o campo a authored", () => {
    const p4 = archetypeById("tech_founder")!;
    const s4 = archetypeVoiceSuggestion(p4);
    useOnboardingStore.getState().selectArchetype(p4.id, p4.persona, s4.tone, s4.goals);
    expect(useOnboardingStore.getState().goalsSource).toBe("suggested");

    // A pessoa ajusta a sugestão que recebeu.
    useOnboardingStore.getState().setGoals("investidores seed em fintech");
    expect(useOnboardingStore.getState().goalsSource).toBe("authored");

    // Trocar de arquétipo já não a substitui.
    const p2 = archetypeById("culture_builder")!;
    const s2 = archetypeVoiceSuggestion(p2);
    useOnboardingStore.getState().selectArchetype(p2.id, p2.persona, s2.tone, s2.goals);
    expect(useOnboardingStore.getState().goals).toBe("investidores seed em fintech");
  });

  it("Fase A: escolher um arquétipo com público vazio preenche o campo obrigatório do Passo 1", () => {
    // O `goals` é exigido por `canGenerate` e pelo botão de continuar; antes da
    // Fase A, chegar ao Passo 2 exigia escrevê-lo à mão.
    useOnboardingStore.setState({ name: "Marca", goals: "", goalsSource: "default" });
    expect(useOnboardingStore.getState().goals.trim()).toBe("");

    const arch = archetypeById("domain_expert")!;
    const sugestao = archetypeVoiceSuggestion(arch);
    useOnboardingStore.getState().selectArchetype(arch.id, arch.persona, sugestao.tone, sugestao.goals);

    expect(useOnboardingStore.getState().goals.trim()).not.toBe("");
  });

  it("achado 5.1: o SSI é validável no próprio campo, não só no fim", () => {
    // A mesma função pura que o Passo 1 passou a usar para mostrar o erro.
    expect(parseSsi("62.5").ok).toBe(false);
    expect(parseSsi("101").ok).toBe(false);
    expect(parseSsi("62")).toEqual({ ok: true, value: 62 });
    // Vazio não deve contar como erro no formulário: o campo é opcional.
    useOnboardingStore.setState({ ssi: "" });
    expect(useOnboardingStore.getState().ssi.trim()).toBe("");
  });

  it("recalibração: a persona vem da conta e o texto da conta é authored", () => {
    const ws = {
      id: "33333333-3333-4333-8333-333333333333",
      name: "Conta Recalibrada",
      persona: "P4",
      voice: {
        tone: "voz da conta",
        audience: "público da conta",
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
    // Mostra-se o cartão representante de P4, mas o texto é o da conta...
    expect(s.archetypeId).toBe("tech_founder");
    expect(s.goals).toBe("público da conta");
    expect(s.tone).toBe("voz da conta");
    // ...e é autoria da pessoa: trocar de arquétipo não lhe pode passar por cima.
    expect(s.goalsSource).toBe("authored");
    expect(s.toneSource).toBe("authored");

    const p2 = archetypeById("culture_builder")!;
    const s2 = archetypeVoiceSuggestion(p2);
    useOnboardingStore.getState().selectArchetype(p2.id, p2.persona, s2.tone, s2.goals);
    expect(useOnboardingStore.getState().goals).toBe("público da conta");
  });

  it("recalibração de P5 seleciona o cartão explícito de Porta-voz Institucional", () => {
    const ws = {
      id: "44444444-4444-4444-8444-444444444444",
      name: "Conta Porta-voz",
      persona: "P5",
      voice: {
        tone: "institucional",
        audience: "imprensa",
        language: "pt-PT",
        volume: "low",
        preferredHook: null,
        offLimitsTopics: [],
      },
      aiQuotaMonthlyTokens: 100_000,
      aiQuotaUsedTokens: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as Workspace;

    useOnboardingStore.getState().preloadFromWorkspace(ws);
    expect(useOnboardingStore.getState().persona).toBe("P5");
    expect(useOnboardingStore.getState().archetypeId).toBe("institutional_spokesperson");
  });

  it("resetOnboarding limpa a escolha do arquétipo e volta aos defaults", () => {
    const arch = archetypeById("contrarian")!;
    const sugestao = archetypeVoiceSuggestion(arch);
    useOnboardingStore.getState().selectArchetype(arch.id, arch.persona, sugestao.tone, sugestao.goals);
    expect(useOnboardingStore.getState().archetypeId).toBe("contrarian");

    useOnboardingStore.getState().resetOnboarding();
    const s = useOnboardingStore.getState();
    expect(s.archetypeId).toBeNull();
    expect(s.goals).toBe("");
    expect(s.goalsSource).toBe("default");
    expect(s.tone).toBe(DEFAULT_TONE);
    expect(s.toneSource).toBe("default");
  });
});