import { describe, expect, it } from "vitest";
import { buildMessages } from "../src/prompts.js";
import { workspacePromptProfile, type WorkspaceProfileRow } from "../src/profileContext.js";
import { findUnsupportedNumbers } from "../src/evidenceGate.js";

/**
 * FASE 2 — CRITÉRIO DE ACEITE (o binário, não o vago).
 *
 * O critério original da fase ("o conteúdo gerado sai visivelmente diferente")
 * não é verificável por um agente: depende de ler dois textos e achar. O que a
 * Fase 2 entrega de facto é a INJEÇÃO — o perfil do workspace a chegar ao
 * prompt — e é isso que estes testes provam, sobre o código real que a Edge
 * Function corre:
 *
 *   (a) o system resultante contém os campos reais daquele perfil;
 *   (b) os dois prompts resultantes NÃO são iguais entre si;
 *   (c) o perfil entra por parâmetro do servidor, não por `variables` do
 *       cliente (o que faria a personalização depender do browser);
 *   (d) um número sem evidência registada é recusado, e o mesmo número com
 *       evidência registada é aceite.
 *
 * A qualidade do texto continua a ser avaliação humana — não é critério
 * automatizável e não é fingido como tal aqui.
 */

/** Perfil A: diretora de segurança corporativa (P3). */
const PROFILE_A: WorkspaceProfileRow = {
  persona: "P3",
  voice: {
    tone: "autoridade calma, com dados",
    audience: "decisores de tecnologia",
    language: "pt-PT",
    volume: "medium",
    preferredHook: "number_result",
    offLimitsTopics: ["política partidária"],
  },
  profile: {
    niche: "segurança corporativa e gestão de risco",
    audiencePriority: "CISOs e diretores de operações em empresas cotadas",
    bannedFramings: ["guru", "hustle"],
    vocabulary: ["disruptivo"],
    evidence: [],
  },
};

/** Perfil B: consultor fiscal (P3 na mesma persona, nicho e tom diferentes). */
const PROFILE_B: WorkspaceProfileRow = {
  persona: "P3",
  voice: {
    tone: "próximo e didático, sem jargão",
    audience: "empresários",
    language: "pt-PT",
    volume: "low",
    preferredHook: "story_open",
    offLimitsTopics: [],
  },
  profile: {
    niche: "fiscalidade para PMEs portuguesas",
    audiencePriority: "fundadores de PMEs com faturação até 5M€",
    bannedFramings: ["case study disfarçado de lição", "humble brag"],
    vocabulary: ["sinergias"],
    evidence: [],
  },
};

/** Evidência registada, como sai de `workspace_evidence`. */
const EVIDENCE_ROWS = [
  {
    claim: "reduzi o tempo de onboarding de 3 semanas para 5 dias",
    number: "+35%",
    source: "relatório interno de operações, Q1",
    occurred_on: "2026-03-31",
  },
];

function systemFor(row: WorkspaceProfileRow, evidenceRows: typeof EVIDENCE_ROWS = []) {
  const { context } = workspacePromptProfile(row, evidenceRows);
  return buildMessages("generate_content", { topic: "Gestão de risco" }, { profile: context });
}

describe("Fase 2 — injeção do perfil no prompt (critério de aceite binário)", () => {
  it("(a) contém os campos reais do perfil, e (b) os dois prompts são diferentes", () => {
    const a = systemFor(PROFILE_A);
    const b = systemFor(PROFILE_B);

    // (a) Perfil A: nicho, tom, público prioritário, banidos e nível de carreira.
    expect(a.system).toContain("segurança corporativa e gestão de risco");
    expect(a.system).toContain("autoridade calma, com dados");
    expect(a.system).toContain("CISOs e diretores de operações em empresas cotadas");
    expect(a.system).toContain("guru");
    expect(a.system).toContain("disruptivo");
    expect(a.system).toContain("Diretor / especialista sénior (P3)");

    // (a) Perfil B: os MESMOS campos, com os valores dele.
    expect(b.system).toContain("fiscalidade para PMEs portuguesas");
    expect(b.system).toContain("próximo e didático, sem jargão");
    expect(b.system).toContain("fundadores de PMEs com faturação até 5M€");
    expect(b.system).toContain("case study disfarçado de lição");
    expect(b.system).toContain("humble brag");
    expect(b.system).toContain("Diretor / especialista sénior (P3)");

    // (b) Não são o mesmo prompt — nem no system nem no user.
    expect(a.system).not.toBe(b.system);
    expect(a.system).not.toEqual(b.system);

    // E o que NÃO pode acontecer: o perfil de um a aparecer no prompt do outro.
    expect(a.system).not.toContain("fiscalidade para PMEs portuguesas");
    expect(b.system).not.toContain("segurança corporativa e gestão de risco");
  });

  it("o nível de carreira cruza com o nicho livre (mesmo P3, prompts distintos)", () => {
    // Este é o ponto do roadmap: a persona P1–P5 já existia, o nicho é que não.
    // Sem nicho, dois P3 receberiam o mesmo prompt e o motor universal não
    // servia perfis diferentes.
    const a = systemFor(PROFILE_A);
    const b = systemFor(PROFILE_B);
    expect(a.system).toContain("(P3)");
    expect(b.system).toContain("(P3)");
    expect(a.system).not.toBe(b.system);
  });

  it("o template do motor fica intacto por baixo do perfil (acréscimo, não substituição)", () => {
    const { system, user } = systemFor(PROFILE_A);
    // Regras universais do produto continuam presentes no system.
    expect(system).toContain("Ghost Profile");
    expect(system).toContain("hook (primeiras duas linhas)");
    expect(system).toContain("estrutura: hook");
    // E o texto genérico que a Fase 2 veio substituir desapareceu.
    expect(system).not.toContain("tom definido pelo utilizador");
    // O user continua a ser o do template: o perfil entra no system, não aqui.
    expect(user).toContain("Tema: Gestão de risco");
  });

  it("(c) o perfil NÃO é injetável pelo cliente via `variables`", () => {
    // O cliente pode escrever o que quiser em `variables` — o perfil é
    // parâmetro próprio do servidor. Tentar forçá-lo por lá tem de ser inócuo.
    const malicious = buildMessages(
      "generate_content",
      {
        topic: "Gestão de risco",
        niche: "NICHO FORJADO PELO CLIENTE",
        profile: "PERFIL FORJADO PELO CLIENTE",
        bannedFramings: "PALAVRA FORJADA",
      },
      { profile: workspacePromptProfile(PROFILE_A, []).context },
    );

    expect(malicious.system).not.toContain("NICHO FORJADO PELO CLIENTE");
    expect(malicious.system).not.toContain("PERFIL FORJADO PELO CLIENTE");
    // O perfil verdadeiro (do servidor) é que está lá.
    expect(malicious.system).toContain("segurança corporativa e gestão de risco");
  });

  it("sem perfil configurado usa um texto neutro, nunca um bloco vazio", () => {
    const { system } = buildMessages("generate_content", { topic: "Gestão de risco" });
    expect(system).toContain("Ghost Profile");
    expect(system).toContain("Tom de voz: definido pelo utilizador conforme o perfil da conta.");
    // O bloco de evidências (a lista com fontes) não existe, e a regra de
    // integridade que dele depende também não — senão o modelo recebia uma
    // regra impossível de cumprir.
    expect(system).not.toContain("os ÚNICOS números que podes citar");
    expect(system).not.toContain("Integridade factual");
  });

  it("operações que não consomem o perfil mantêm o system exatamente igual", () => {
    const withProfile = buildMessages(
      "audit_profile",
      { profile: "x" },
      { profile: workspacePromptProfile(PROFILE_A, []).context },
    );
    const withoutProfile = buildMessages("audit_profile", { profile: "x" });
    expect(withProfile.system).toBe(withoutProfile.system);
    expect(withProfile.version).toBe("1.0.0");
  });

  it("o banco de evidências entra no prompt com fonte, data e regra de integridade", () => {
    const { context } = workspacePromptProfile(PROFILE_A, EVIDENCE_ROWS);
    const { system } = buildMessages("generate_content", { topic: "x" }, { profile: context });

    expect(system).toContain("+35%");
    expect(system).toContain("relatório interno de operações, Q1");
    expect(system).toContain("2026-03-31");
    expect(system).toContain("reduzi o tempo de onboarding de 3 semanas para 5 dias");
    // A regra só aparece quando há evidências (senão seria impossível de cumprir).
    expect(system).toContain("Integridade factual");
  });

  it("(d) o gate recusa número sem fonte registada e aceita o número registado", () => {
    const { context, evidence } = workspacePromptProfile(PROFILE_A, EVIDENCE_ROWS);

    // Com evidência registada para +35%: o número é autorizado.
    expect(findUnsupportedNumbers("Conseguimos +35% de eficiência.", evidence)).toEqual([]);

    // Uma métrica plausível que ninguém registou: recusada.
    expect(findUnsupportedNumbers("Conseguimos +87% de eficiência.", evidence)).toEqual([
      "87",
    ]);

    // Sem banco de evidências, NENHUM número é autorizado.
    const semEvidencia = workspacePromptProfile(PROFILE_A, []).evidence;
    expect(findUnsupportedNumbers("Conseguimos +35% de eficiência.", semEvidencia)).toEqual([
      "35",
    ]);

    // E o prompt dessas duas situações difere de facto.
    const comEv = buildMessages("generate_content", { topic: "x" }, { profile: context });
    const semEv = buildMessages(
      "generate_content",
      { topic: "x" },
      { profile: workspacePromptProfile(PROFILE_A, []).context },
    );
    expect(comEv.system).toContain("Integridade factual");
    expect(semEv.system).not.toContain("Integridade factual");
  });

  it("texto sem métricas não é bloqueado pelo gate de evidência (sem falsos positivos)", () => {
    const { evidence } = workspacePromptProfile(PROFILE_A, EVIDENCE_ROWS);
    // Números estruturais do texto corrente: algarismo romano, marca de lista,
    // contagem baixa, intervalo, ano e código de produto.
    const semMetricas = [
      "O D. João VI teve um papel curioso.",
      "1. Primeiro ponto da narrativa.",
      "2) Segundo ponto da narrativa.",
      "Trabalhei nos 3 eixos do modelo.",
      "Entre 2024 e 2026 mudei de função.",
      "Seguimos a norma ISO 27001 sem exceções.",
      "Horas 9-18, todos os dias.",
    ].join("\n");
    expect(findUnsupportedNumbers(semMetricas, evidence)).toEqual([]);
  });
});
