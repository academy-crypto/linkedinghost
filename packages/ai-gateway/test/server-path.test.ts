import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildMessages } from "../src/prompts.js";
import { workspacePromptProfile } from "../src/profileContext.js";
import { findUnsupportedNumbers, unsupportedNumbersMessage } from "../src/evidenceGate.js";
import { evaluateEvidence } from "../src/evidenceVerdict.js";

/**
 * FASE 2 — o caminho SERVER-SIDE, exercido tal como a Edge Function o corre.
 *
 * A Edge Function `ai-gateway` não é executável em Node (Deno, `jsr:`), portanto
 * o que se prova aqui é a parte que decide: a transformação linha-da-BD →
 * prompt → gate. É exatamente a sequência que `supabase/functions/ai-gateway/
 * index.ts` executa, com as mesmas funções, e é isso que faz deste teste uma
 * prova do comportamento do servidor e não de uma cópia do servidor.
 *
 * A última parte lê o código real da Edge Function e verifica as ligações que
 * um teste de unidade não consegue ver: que a leitura das colunas novas existe,
 * que o perfil é passado a `buildMessages` e que o gate é aplicado antes de
 * devolver texto ao cliente. Sem estas asserções, era possível ter todas as
 * peças certas e nenhuma ligada — que é precisamente o estado em que a Fase 2
 * encontrou o repositório.
 */

/** Linha de `workspaces` como o PostgREST a devolve (snake_case). */
const WORKSPACE_ROW = {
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
    audiencePriority: "CISOs de empresas cotadas",
    bannedFramings: ["guru", "hustle"],
    vocabulary: ["disruptivo"],
    evidence: [],
  },
};

/** Linhas de `workspace_evidence` como o PostgREST as devolve. */
const EVIDENCE_ROWS = [
  {
    claim: "reduzi o tempo de onboarding de 3 semanas para 5 dias",
    number: "+35%",
    source: "relatório interno de operações, Q1",
    occurred_on: "2026-03-31",
  },
  {
    claim: "migração para ISO 27001 concluída",
    number: null,
    source: "certificado emitido",
    occurred_on: "2025-11-02",
  },
];

function serverMessages(evidenceRows: typeof EVIDENCE_ROWS = []) {
  const promptProfile = workspacePromptProfile(WORKSPACE_ROW, evidenceRows);
  return {
    ...buildMessages(
      "generate_content",
      { topic: "Gestão de risco", story: "História", keywords: "risco", redaction: "—" },
      { profile: promptProfile.context },
    ),
    promptProfile,
  };
}

describe("Fase 2 — caminho do servidor (linhas da BD → prompt → gate)", () => {
  it("injeta o perfil que o servidor leu da BD, incluindo o nível de carreira", () => {
    const { system, version } = serverMessages();
    expect(system).toContain("segurança corporativa e gestão de risco");
    expect(system).toContain("autoridade calma, com dados");
    expect(system).toContain("CISOs de empresas cotadas");
    expect(system).toContain("guru");
    expect(system).toContain("Diretor / especialista sénior (P3)");
    expect(system).toContain("Temas fora de limites: política partidária.");
    // A versão sobe com a fase: é o único sinal persistido no AiRun que
    // permite comparar a geração antes e depois da personalização.
    expect(version).toBe("1.1.0");
  });

  it("injeta o banco de evidências com fonte, data e regra de integridade", () => {
    const { system } = serverMessages(EVIDENCE_ROWS);
    expect(system).toContain("+35%");
    expect(system).toContain("relatório interno de operações, Q1");
    expect(system).toContain("2026-03-31");
    expect(system).toContain("Integridade factual");
  });

  it("sem evidências não há regra de integridade (não se pede o impossível)", () => {
    const { system } = serverMessages([]);
    expect(system).not.toContain("Integridade factual");
    expect(system).not.toContain("os ÚNICOS números que podes citar");
  });

  it("o gate do servidor recusa métrica sem fonte e aceita a registada", () => {
    const { promptProfile } = serverMessages(EVIDENCE_ROWS);
    expect(findUnsupportedNumbers("Reduzi o onboarding em 35%.", promptProfile.evidence)).toEqual(
      [],
    );
    expect(findUnsupportedNumbers("Reduzi o onboarding em 87%.", promptProfile.evidence)).toEqual([
      "87",
    ]);
  });

  it("uma evidência sem número não autoriza números, mas continua a informar o prompt", () => {
    const { promptProfile, system } = serverMessages(EVIDENCE_ROWS);
    // A evidência qualitativa (ISO 27001) aparece no prompt como contexto...
    expect(system).toContain("migração para ISO 27001 concluída");
    // ...e não autoriza nenhum número: só a de +35% entra na lista.
    expect(findUnsupportedNumbers("Fomos 100% a zero incidentes.", promptProfile.evidence)).toEqual(
      ["100"],
    );
  });

  it("dados corrompidos na BD degradam para os valores por omissão, com aviso", () => {
    const promptProfile = workspacePromptProfile(
      { persona: "P9", voice: ["não", "é", "objeto"], profile: "também não" },
      [],
    );
    expect(promptProfile.warnings.length).toBeGreaterThan(0);
    expect(promptProfile.context.persona).toBe("P2");
    expect(promptProfile.context.niche).toBe("");
    // E a geração continua a funcionar — um campo de configuração malformado
    // não pode ser um 500 em geração de conteúdo.
    const { system } = buildMessages("generate_content", { topic: "x" }, {
      profile: promptProfile.context,
    });
    expect(system).toContain("Ghost Profile");
  });

  it("uma evidência sem fonte ou sem data é descartada, nunca usada", () => {
    const promptProfile = workspacePromptProfile(WORKSPACE_ROW, [
      { claim: "afirmação sem fonte", number: "+99%", source: "", occurred_on: "2026-01-01" },
      { claim: "afirmação sem data", number: "+50%", source: "algures", occurred_on: null },
      { claim: "válida", number: "+35%", source: "fonte", occurred_on: "2026-01-01" },
    ]);
    expect(promptProfile.evidence).toHaveLength(1);
    expect(promptProfile.evidence[0]?.number).toBe("+35%");
    expect(promptProfile.warnings.join(" ")).toContain("2 evidência");
    // E os números das linhas descartadas não ficam autorizados por acidente.
    expect(findUnsupportedNumbers("Crescemos +99%.", promptProfile.evidence)).toEqual(["99"]);
  });

  it("a mensagem de recusa é devolvida com os números concretos", () => {
    const message = unsupportedNumbersMessage(["87", "1500"]);
    expect(message).toContain("87");
    expect(message).toContain("1500");
    expect(message).toContain("banco de evidências");
  });

  it("o veredicto recusa o número inventado pelo modelo E o número inventado no cliente", () => {
    const { promptProfile } = serverMessages(EVIDENCE_ROWS);

    // (1) O modelo escreveu uma métrica que ninguém registou.
    const doModelo = evaluateEvidence(
      "Reduzi o onboarding em 87% este ano.",
      { topic: "Gestão de risco" },
      promptProfile.evidence,
    );
    expect(doModelo.ok).toBe(false);
    expect(doModelo.unsupportedNumbers).toEqual(["87"]);

    // (2) O número veio nas `variables` do cliente, não do modelo. Um cliente
    //     forjado (ou com bug) não pode introduzir uma métrica sem fonte só
    //     porque não foi o modelo a escrevê-la.
    const doCliente = evaluateEvidence(
      "Rascunho sem algarismos.",
      { topic: "Gestão de risco", story: "Crescemos 421% no trimestre" },
      promptProfile.evidence,
    );
    expect(doCliente.ok).toBe(false);
    expect(doCliente.unsupportedNumbers).toEqual(["421"]);

    // (3) Sem evidências registadas, a mesma verificação recusa tudo.
    const semEvidencias = evaluateEvidence(
      "Reduzi o onboarding em 35%.",
      { topic: "x" },
      [],
    );
    expect(semEvidencias.ok).toBe(false);

    // (4) O texto autorizado passa.
    const autorizado = evaluateEvidence(
      "Reduzi o onboarding em 35% este ano.",
      { topic: "x" },
      promptProfile.evidence,
    );
    expect(autorizado).toEqual({ ok: true, unsupportedNumbers: [] });
  });

  it("um texto sem métricas passa o veredicto mesmo sem banco de evidências", () => {
    const verdict = evaluateEvidence(
      "Reorganizei a equipa em três frentes e revi os processos internos.",
      { topic: "x" },
      [],
    );
    expect(verdict).toEqual({ ok: true, unsupportedNumbers: [] });
  });
});

describe("Fase 2 — ligações na Edge Function (o que a unidade não vê)", () => {
  const source = readFileSync(
    join(process.cwd(), "..", "..", "supabase", "functions", "ai-gateway", "index.ts"),
    "utf-8",
  );

  it("lê persona, voice e profile do workspace (server-side, não do cliente)", () => {
    expect(source).toMatch(/\.from\("workspaces"\)/);
    expect(source).toMatch(/select\([^)]*persona[^)]*voice[^)]*profile[^)]*\)/);
  });

  it("lê o banco de evidências com o JWT do utilizador (nunca service_role)", () => {
    expect(source).toMatch(/\.from\("workspace_evidence"\)/);
    // A leitura das evidências tem de ser feita com o client autenticado: o
    // RLS é a primeira linha de defesa, e service_role contornava-a.
    const evidenceRead = source.slice(source.indexOf('from("workspace_evidence")'));
    expect(evidenceRead).toContain("userClient");
  });

  it("passa o perfil sanitizado a buildMessages e aplica o gate de evidência", () => {
    expect(source).toMatch(/workspacePromptProfile\(/);
    expect(source).toMatch(/buildMessages\([\s\S]{0,200}profile: sanitizedProfileContext/);
    expect(source).toMatch(/evaluateEvidence\(/);
    // A recusa tem de acontecer ANTES de devolver o texto ao cliente.
    const gateAt = source.indexOf("const verdict = evaluateEvidence(");
    expect(gateAt).toBeGreaterThan(0);
    expect(source.slice(gateAt)).toMatch(/422/);
  });

  it("devolve o contrato que o cliente sabe ler (code + unsupportedNumbers)", () => {
    // O cliente (aiBridge) reconhece a recusa por `code: "unsupported_evidence"`
    // e mostra os números em falta. Se o servidor mudar a forma da resposta sem
    // mudar o cliente, o utilizador deixa de saber o que corrigir — e a recusa
    // passa a parecer uma avaria.
    const gateAt = source.indexOf("const verdict = evaluateEvidence(");
    const refusalBlock = source.slice(gateAt, gateAt + 1800);
    expect(refusalBlock).toContain('code: "unsupported_evidence"');
    expect(refusalBlock).toContain("unsupportedNumbers");
    expect(refusalBlock).toContain("unsupportedNumbersMessage(unsupportedNumbers)");
  });

  it("fecha o AiRun com os tokens reais mesmo quando recusa (quota não é queimada em silêncio)", () => {
    const gateAt = source.indexOf("unsupportedNumbers.length > 0");
    const refusalBlock = source.slice(gateAt, gateAt + 1600);
    expect(refusalBlock).toContain("input_tokens: completion.inputTokens");
    expect(refusalBlock).toContain("output_tokens: completion.outputTokens");
    expect(refusalBlock).toContain("ai_quota_used_tokens");
  });

  it("não introduz nenhuma operação de IA nova (o CHECK de ai_runs não muda)", () => {
    // Guarda contra a armadilha conhecida deste repositório: uma operação nova
    // sem migration a alterar o CHECK de `ai_runs.operation` falha no INSERT e
    // queima tokens no provedor sem gravar em BD nem quota.
    expect(source).not.toMatch(/operation:\s*"[a-z_]+"\s*,/);
    const operations = source.match(/body\.operation as AiOperation/g) ?? [];
    expect(operations).toHaveLength(1);
  });
});
