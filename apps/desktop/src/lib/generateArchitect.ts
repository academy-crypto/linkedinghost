import { AiGateway, MockProvider, type ProviderFactory } from "@ghost/ai-gateway";
import type { AiOperation, Workspace } from "@ghost/domain";
import type { AppStore } from "./store";

/**
 * The Architect — geradores de otimização de perfil LinkedIn (headline,
 * about, hashtags) usando o AiGateway.
 *
 * Mesmo invariante do resto da geração (PLR secção 4): quota verificada antes
 * do primeiro token, AiRun idempotente, prompts versionados. O provedor é
 * injetável (MockProvider por omissão; real server-side no Edge).
 */

export interface ArchitectInput {
  workspaceId: string;
  operation: "generate_headline" | "generate_about" | "generate_hashtags";
  variables: Record<string, string>;
}

export interface ArchitectResult {
  text: string;
  runId: string;
  promptVersion: string;
  operation: AiOperation;
}

/**
 * Executa um gerador do Architect via AiGateway.
 * @param store — AppStore (AiRunStore + QuotaLoader)
 * @param workspace — workspace da conta (quota)
 * @param input — operação + variáveis do prompt
 * @param providerFactory — opcional; default MockProvider
 */
export async function runArchitectGenerator(
  store: AppStore,
  workspace: Workspace,
  input: ArchitectInput,
  providerFactory: ProviderFactory = () => new MockProvider(),
): Promise<ArchitectResult> {
  const gateway = new AiGateway(
    providerFactory,
    store, // AiRunStore
    store, // QuotaLoader
  );

  const result = await gateway.run(workspace, {
    operation: input.operation,
    variables: input.variables,
    idempotencyKey: `arch-${input.operation}-${input.workspaceId}-${Date.now()}`,
  });

  return {
    text: result.text,
    runId: result.run.id,
    promptVersion: result.promptVersion,
    operation: input.operation,
  };
}

/** Constrói as variáveis do prompt de headline a partir dos campos do form. */
export function headlineVariables(input: { niche: string; result: string; fullName?: string; currentRole?: string }): Record<string, string> {
  return {
    niche: input.niche,
    result: input.result,
    fullName: input.fullName ?? "",
    currentRole: input.currentRole ?? "",
  };
}

/** Constrói as variáveis do prompt de about a partir dos campos do form. */
export function aboutVariables(input: { problem: string; solution: string; fullName?: string; currentRole?: string }): Record<string, string> {
  return {
    problem: input.problem,
    solution: input.solution,
    fullName: input.fullName ?? "",
    currentRole: input.currentRole ?? "",
  };
}

/** Constrói as variáveis do prompt de hashtags a partir dos campos do form. */
export function hashtagsVariables(input: { topic: string; niche?: string; keywords?: string[] }): Record<string, string> {
  return {
    topic: input.topic,
    niche: input.niche ?? "",
    keywords: (input.keywords ?? []).join(", "),
  };
}

/** Divide a resposta da IA em linhas (para listar headline/hashtags). */
export function splitLines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Extrai hashtags de uma resposta de IA (palavras iniciadas por #). */
export function extractHashtags(text: string): string[] {
  const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return [...new Set(tags)];
}
