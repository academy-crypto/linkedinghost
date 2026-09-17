import { describe, expect, it } from "vitest";
import {
  EVIDENCE_GATE_CHECK_KEY,
  GATE_VERSION,
  PromptEvidenceSchema,
  allowedNumbers,
  canonicalNumber,
  extractCitedNumbers,
  findUnsupportedNumbers,
  runGate,
  type ContentItem,
  type PromptEvidence,
} from "@ghost/domain";

/**
 * Gate de evidência (Fase 2) — a defesa contra métrica inventada.
 *
 * O que se prova aqui: um número citado num rascunho que não conste do banco de
 * evidências é recusado, e um que conste é aceite. O resto do ficheiro existe
 * por uma razão prática: um gate com falsos positivos é um gate que o
 * utilizador desliga. Números estruturais do texto (anos, algarismos romanos,
 * marcas de lista, códigos de produto, intervalos) ficam explicitamente fora.
 *
 * Nota sobre os imports: vêm de `@ghost/domain` (e não de `../src/...`) de
 * propósito — é a mesma via que o gate de conteúdo usa em produção, e foi
 * assim que se apanhou uma divergência entre a fonte e o `dist` durante o
 * desenvolvimento desta fase.
 */

const EVIDENCE: PromptEvidence[] = [
  {
    claim: "reduzi o onboarding de 3 semanas para 5 dias",
    number: "+35%",
    source: "relatório interno Q1",
    date: "2026-03-31",
  },
  { claim: "faturação anual", number: "1.500", source: "contas 2025", date: "2025-12-31" },
  {
    claim: "poupança no contrato de cloud",
    number: "1,2 M€",
    source: "adenda ao contrato",
    date: "2026-01-15",
  },
];

function makeItem(body: string, overrides: Partial<ContentItem> = {}): ContentItem {
  const now = new Date().toISOString();
  return {
    id: "11111111-1111-4111-8111-111111111111",
    workspaceId: "22222222-2222-4222-8222-222222222222",
    type: "post",
    status: "draft",
    topic: "Eficiência operacional",
    body,
    hashtags: [],
    keywordsUsed: [],
    source: "ai_generated",
    lastGateResultId: null,
    storyBankItemId: null,
    aiRunId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as ContentItem;
}

/** Corpo válido (hook, três atos, keywords, CTA) com a métrica escolhida. */
function bodyWithMetric(metric: string): string {
  return [
    `Reduzi o tempo de resposta em ${metric} sem contratar ninguém.`,
    "A mudança obrigou a rever processos e a cortar reuniões de alinhamento que não produziam decisões.",
    "O resultado aparece no dia a dia de quem trabalha comigo. Concordas com esta abordagem?",
  ].join("\n\n");
}

const keywords = { priorityKeywords: ["eficiência", "processos", "resposta"] };
const redactionRules: { forbiddenTerm: string; isActive: boolean }[] = [];

describe("Fase 2 — gate de evidência no runGate", () => {
  it("sem `evidence` no input, o check não corre (compatibilidade com chamadores antigos)", () => {
    const result = runGate({
      content: makeItem(bodyWithMetric("40%")),
      keywordProfile: keywords,
      redactionRules,
    });
    expect(result.checks.find((c) => c.key === EVIDENCE_GATE_CHECK_KEY)).toBeUndefined();
  });

  it("com `evidence` vazio, qualquer número citado é recusado", () => {
    const result = runGate({
      content: makeItem(bodyWithMetric("40%")),
      keywordProfile: keywords,
      redactionRules,
      evidence: [],
    });
    const check = result.checks.find((c) => c.key === EVIDENCE_GATE_CHECK_KEY);
    expect(check?.passed).toBe(false);
    expect(check?.message).toContain("40");
    expect(result.status).toBe("failed");
  });

  it("um número com evidência registada passa", () => {
    const result = runGate({
      content: makeItem(bodyWithMetric("35%")),
      keywordProfile: keywords,
      redactionRules,
      evidence: EVIDENCE,
    });
    const check = result.checks.find((c) => c.key === EVIDENCE_GATE_CHECK_KEY);
    expect(check?.passed).toBe(true);
  });

  it("o mesmo número com outro valor é recusado (a métrica inventada típica)", () => {
    const result = runGate({
      content: makeItem(bodyWithMetric("87%")),
      keywordProfile: keywords,
      redactionRules,
      evidence: EVIDENCE,
    });
    const check = result.checks.find((c) => c.key === EVIDENCE_GATE_CHECK_KEY);
    expect(check?.passed).toBe(false);
    expect(check?.message).toContain("87");
  });

  it("o gate version subiu para 0.4.0 (o check novo é auditável)", () => {
    const result = runGate({
      content: makeItem(bodyWithMetric("40%")),
      keywordProfile: keywords,
      redactionRules,
      evidence: EVIDENCE,
    });
    expect(result.gateVersion).toBe("0.4.0");
    expect(result.gateVersion).toBe(GATE_VERSION);
  });
});

describe("Fase 2 — deteção de números citáveis", () => {
  it("extrai métricas com unidade, sinal e separador de milhar", () => {
    // Formas canónicas: "+35%" → "35", "1.500" → "1500", "3 semanas" → "3".
    expect(extractCitedNumbers("Crescemos +35% e faturámos 1.500 em 3 semanas.").sort()).toEqual(
      ["1500", "3", "35"].sort(),
    );
  });

  it("não extrai números estruturais do texto corrente", () => {
    const semMetricas = [
      "O D. João VI e Henry VIII aparecem no livro.",
      "1. Primeiro ponto.",
      "2) Segundo ponto.",
      "Trabalhei nos 3 eixos.",
      "Entre 2024 e 2026 mudei de função.",
      "Seguimos a norma ISO 27001 sem exceções.",
      "A norma ISO27001 exige auditoria anual.",
      "Horas 9-18, todos os dias.",
    ].join("\n");
    expect(extractCitedNumbers(semMetricas)).toEqual([]);
  });

  it("canonicalNumber normaliza separadores e multiplicadores", () => {
    expect(canonicalNumber("1.500")).toBe("1500");
    expect(canonicalNumber("1.234,56")).toBe("1234.56");
    expect(canonicalNumber("1,234.56")).toBe("1234.56");
    expect(canonicalNumber("+35%")).toBe("35");
    expect(canonicalNumber("1,5 mil")).toBe("1500");
    expect(canonicalNumber("0,5")).toBe("0.5");
  });

  it("allowedNumbers inclui as evidências com número e ignora as qualitativas", () => {
    const allowed = allowedNumbers([
      { claim: "a", number: "35%", source: "s", date: "2026-01-01" },
      { claim: "b", number: null, source: "s", date: "2026-01-01" },
    ]);
    expect(allowed).toEqual(["35"]);
  });

  it("o arredondamento para um prefixo decimal é aceite, a troca de ordem de grandeza não", () => {
    const withDecimal: PromptEvidence[] = [
      { claim: "redução medida", number: "8.5%", source: "s", date: "2026-01-01" },
    ];
    const withTens: PromptEvidence[] = [
      { claim: "redução medida", number: "80%", source: "s", date: "2026-01-01" },
    ];
    // +8 escrito para 8.5%: o modelo arredondou um valor real → aceite.
    expect(findUnsupportedNumbers("Reduzi para +8 no trimestre.", withDecimal)).toEqual([]);
    // 8 escrito para 80%: outra ordem de grandeza → recusado.
    expect(findUnsupportedNumbers("Reduzi para +8 no trimestre.", withTens)).toEqual(["8"]);
  });

  it("uma evidência sem número não autoriza nenhum número", () => {
    expect(
      findUnsupportedNumbers("Reduzi 35% do custo.", [
        { claim: "sem número", number: null, source: "s", date: "2026-01-01" },
      ]),
    ).toEqual(["35"]);
  });
});

describe("Fase 2 — shape do PromptEvidence", () => {
  it("exige fonte e data (uma evidência sem fonte não defende nada)", () => {
    expect(
      PromptEvidenceSchema.safeParse({ claim: "a", number: null, source: "", date: "2026-01-01" })
        .success,
    ).toBe(false);
    expect(
      PromptEvidenceSchema.safeParse({ claim: "a", number: null, source: "fonte", date: "" })
        .success,
    ).toBe(false);
    expect(
      PromptEvidenceSchema.safeParse({
        claim: "a",
        number: null,
        source: "fonte",
        date: "2026-01-01",
      }).success,
    ).toBe(true);
  });
});
