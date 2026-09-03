import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AiOperationSchema, type AiOperation } from "@ghost/domain";
import { PROMPT_VERSION, listPromptVersions } from "../src/prompts.js";

// Contrato R24/A2 — reconciliar a divergência de prompts entre o cliente
// (packages/ai-gateway) e a Edge Function (supabase/functions/ai-gateway).
//
// A Edge Function deploya de forma independente em Supabase (Deno), por isso NÃO
// importa o pacote pnpm: as operações e as versões são o invariante partilhado e
// são verificadas aqui, lendo o ficheiro da Edge Function como texto.
//
// Divergência intencional (não testada aqui): a Edge Function usa um SYSTEM_PROMPT
// genérico + userPrompt genérico em vez dos templates por operação do cliente —
// está documentado em supabase/functions/ai-gateway/index.ts.

const EDGE_FUNCTION_PATH = fileURLToPath(
  new URL("../../../supabase/functions/ai-gateway/index.ts", import.meta.url),
);

const EXPECTED_OPERATIONS: readonly AiOperation[] = AiOperationSchema.options;

function readEdgeFunctionSource(): string {
  return readFileSync(EDGE_FUNCTION_PATH, "utf-8");
}

/** Extrai as versões por operação declaradas na Edge Function (OPERATION_PROMPT_VERSIONS). */
function extractOperationVersions(source: string): Record<string, string> {
  const block = source.match(
    /const OPERATION_PROMPT_VERSIONS: Record<string, string> = \{([\s\S]*?)\r?\n\};/,
  );
  expect(block, "Edge Function deve declarar OPERATION_PROMPT_VERSIONS").not.toBeNull();
  const versions: Record<string, string> = {};
  for (const line of (block![1] ?? "").split("\n")) {
    const entry = line.match(/^\s*([a-z_][a-z0-9_]*):\s*"([^"]+)",?\s*$/);
    if (entry) versions[entry[1]!] = entry[2]!;
  }
  return versions;
}

/** Extrai a versão base PROMPT_VERSION declarada na Edge Function. */
function extractBasePromptVersion(source: string): string {
  const match = source.match(/const PROMPT_VERSION = "([^"]+)";/);
  expect(match, "Edge Function deve declarar PROMPT_VERSION").not.toBeNull();
  return match![1]!;
}

describe("contrato Edge Function ↔ cliente (R24/A2)", () => {
  it("o cliente cobre exatamente as 11 operações de AiOperationSchema", () => {
    const clientOps = Object.keys(listPromptVersions()).sort();
    expect(clientOps).toEqual([...EXPECTED_OPERATIONS].sort());
  });

  it("a Edge Function espelha exatamente as mesmas operações do schema", () => {
    const edgeOps = Object.keys(extractOperationVersions(readEdgeFunctionSource())).sort();
    expect(edgeOps).toEqual([...EXPECTED_OPERATIONS].sort());
  });

  it("as versões da Edge Function batem com as do cliente para todas as operações", () => {
    const client = listPromptVersions();
    const edge = extractOperationVersions(readEdgeFunctionSource());
    for (const op of EXPECTED_OPERATIONS) {
      expect(edge[op], `versão de "${op}" na Edge Function`).toBe(client[op]);
    }
  });

  it("a versão base PROMPT_VERSION coincide entre os dois lados", () => {
    expect(extractBasePromptVersion(readEdgeFunctionSource())).toBe(PROMPT_VERSION);
  });

  it("maturity_coaching está em 1.1.0 nos dois lados", () => {
    expect(listPromptVersions().maturity_coaching).toBe("1.1.0");
    expect(extractOperationVersions(readEdgeFunctionSource()).maturity_coaching).toBe("1.1.0");
  });

  it("a divergência intencional (prompts genéricos na Edge Function) está documentada", () => {
    const source = readEdgeFunctionSource();
    expect(source).toMatch(/Divergência intencional/);
    expect(source).toMatch(/edge-function-contract\.test\.ts/);
  });
});
