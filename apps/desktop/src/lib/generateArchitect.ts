import { AiGateway, MockProvider, type ProviderFactory } from "@ghost/ai-gateway";
import type { AiOperation, Workspace } from "@ghost/domain";
import { generateWithAiBridge } from "./aiBridge";
import { refreshWorkspaceQuota } from "./authService";
import type { AppStore } from "./store";

/**
 * The Architect — geradores de otimização de perfil LinkedIn (headline,
 * about, hashtags) usando o AiGateway ou a Edge Function real ai-gateway (Fase 4).
 *
 * Se accessToken estiver presente, invoca a Edge Function real no servidor.
 * Caso falhe ou esteja sem rede/quota, executa fallback determinístico estruturado
 * e transparente para a UI.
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
  source: "ai" | "deterministic";
  fallbackReason?: string;
}

function fallbackHeadline(vars: Record<string, string>): string {
  const niche = vars.niche?.trim() || "Estratégia & Liderança";
  const result = vars.result?.trim() || "gerar resultados consistentes";
  const role = vars.currentRole?.trim() || "Líder";
  return [
    `${role} em ${niche} | Focado em ${result}`,
    `Liderança em ${niche} · A apoiar equipas a ${result}`,
    `Estratégia prática em ${niche} | Resultados mensuráveis: ${result}`,
  ].join("\n");
}

function fallbackAbout(vars: Record<string, string>): string {
  const name = vars.fullName?.trim() || "Profissional";
  const problem = vars.problem?.trim() || "desafios complexos de crescimento e escala";
  const solution = vars.solution?.trim() || "metodologias práticas e liderança focada em execução";
  return [
    `${name} | Perfil Profissional`,
    `O Desafio de Mercado:\nNo contexto atual, o principal obstáculo que ajudo a resolver é ${problem}.`,
    `A Minha Abordagem:\nTrabalho na resolução deste desafio através de ${solution}, garantindo alinhamento entre estratégia e entrega tangível.`,
    `Vamos conversar:\nSe procuras trocar perspetivas sobre ${problem} ou explorar oportunidades de colaboração, envia mensagem direta.`,
  ].join("\n\n");
}

function fallbackHashtags(vars: Record<string, string>): string {
  const topic = (vars.topic || "Carreira").trim().replace(/\s+/g, "");
  const niche = (vars.niche || "Liderança").trim().replace(/\s+/g, "");
  const cleanTopic = topic.startsWith("#") ? topic : `#${topic}`;
  const cleanNiche = niche.startsWith("#") ? niche : `#${niche}`;
  return `${cleanTopic} ${cleanNiche} #EstrategiaB2B #Lideranca #Gestao #Inovacao`;
}

function runDeterministicFallback(
  input: ArchitectInput,
  fallbackReason: string,
): ArchitectResult {
  let text = "";
  if (input.operation === "generate_headline") text = fallbackHeadline(input.variables);
  else if (input.operation === "generate_about") text = fallbackAbout(input.variables);
  else text = fallbackHashtags(input.variables);

  return {
    text,
    runId: `offline-${Date.now()}`,
    promptVersion: "local-v1",
    operation: input.operation,
    source: "deterministic",
    fallbackReason,
  };
}

/**
 * Executa um gerador do Architect via AiGateway ou aiBridge.
 * @param store — AppStore (AiRunStore + QuotaLoader)
 * @param workspace — workspace da conta (quota)
 * @param input — operação + variáveis do prompt
 * @param providerFactory — opcional; quando fornecido em testes corre AiGateway local
 * @param accessToken — JWT da sessão Supabase
 */
export async function runArchitectGenerator(
  store: AppStore,
  workspace: Workspace,
  input: ArchitectInput,
  providerFactory?: ProviderFactory,
  accessToken?: string,
): Promise<ArchitectResult> {
  // 1. Caminho Principal: Edge Function real com accessToken
  if (accessToken) {
    const bridgeRes = await generateWithAiBridge({
      accessToken,
      workspaceId: workspace.id,
      operation: input.operation,
      variables: input.variables,
    });

    if (bridgeRes.status === "ok") {
      void refreshWorkspaceQuota(workspace.id);
      return {
        text: bridgeRes.text,
        runId: bridgeRes.runId,
        promptVersion: bridgeRes.promptVersion,
        operation: input.operation,
        source: "ai",
      };
    }

    const reason =
      bridgeRes.status === "error"
        ? bridgeRes.code === "unsupported_evidence"
          ? `Proteção de evidências ativa (${bridgeRes.unsupportedNumbers?.join(", ") || "métricas sem fonte"}). Sugestão local gerada sem números não verificados.`
          : bridgeRes.message
        : `Servidor de IA offline (${bridgeRes.reason})`;

    return runDeterministicFallback(input, reason);
  }

  // 2. Sem accessToken e sem provider injetado → fallback determinístico honesto
  if (!providerFactory) {
    return runDeterministicFallback(
      input,
      "Modo demonstração local (sem ligação ativa à IA)",
    );
  }

  // 3. Caminho Local (testes unitários com MockProvider injetado)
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
    source: "ai",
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

/**
 * Limpa prefixos numerados ("1. ", "2) "), marcadores ("• ", "- ") e aspas
 * envolventes de variantes de headline antes de mostrar/guardar no perfil.
 */
export function cleanHeadlineVariant(line: string, maxLen = 300): string {
  const trimmed = line
    .trim()
    .replace(/^\s*(?:\d+[.)]|[-•*])\s+/, "")
    .replace(/^["'«»“”]+|["'«»“”]+$/g, "")
    .trim();
  return trimmed.slice(0, maxLen);
}

/** Extrai hashtags de uma resposta de IA (palavras iniciadas por #). */
export function extractHashtags(text: string): string[] {
  const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return [...new Set(tags)];
}
