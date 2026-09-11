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
    `${role} | Transformando ${niche} para ${result}`,
    `Acelerando negócios em ${niche} · Focado em ${result}`,
    `Estratégia prática em ${niche} | Apoio organizações a ${result}`,
  ].join("\n");
}

function fallbackAbout(vars: Record<string, string>): string {
  const name = vars.fullName?.trim() || "Profissional";
  const problem = vars.problem?.trim() || "desafios complexos de crescimento e escala";
  const solution = vars.solution?.trim() || "metodologias práticas e liderança focada em execução";
  return `${name} | Perfil Profissional\n\n🎯 O Desafio de Mercado:\nNo contexto atual, o principal obstáculo é ${problem}.\n\n💡 A Minha Proposta de Valor:\nAtuo na resolução desse desafio através de ${solution}, garantindo alinhamento entre estratégia e entrega tangível.\n\n🚀 Conectar:\nSe você procura partilhar ideias sobre este tema ou explorar sinergias, envie uma mensagem direta.`;
}

function fallbackHashtags(vars: Record<string, string>): string {
  const topic = (vars.topic || "Carreira").trim().replace(/\s+/g, "");
  const niche = (vars.niche || "Liderança").trim().replace(/\s+/g, "");
  const cleanTopic = topic.startsWith("#") ? topic : `#${topic}`;
  const cleanNiche = niche.startsWith("#") ? niche : `#${niche}`;
  return `${cleanTopic} ${cleanNiche} #LinkedInStrategy #Growth #Inovação #Gestão`;
}

/**
 * Executa um gerador do Architect via AiGateway ou aiBridge.
 * @param store — AppStore (AiRunStore + QuotaLoader)
 * @param workspace — workspace da conta (quota)
 * @param input — operação + variáveis do prompt
 * @param providerFactory — opcional; default MockProvider
 * @param accessToken — JWT da sessão Supabase
 */
export async function runArchitectGenerator(
  store: AppStore,
  workspace: Workspace,
  input: ArchitectInput,
  providerFactory: ProviderFactory = () => new MockProvider(),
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

    // Fallback determinístico transparente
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
      fallbackReason:
        bridgeRes.status === "error"
          ? bridgeRes.message
          : `Servidor de IA offline (${bridgeRes.reason})`,
    };
  }

  // 2. Caminho Local (testes unitários com MockProvider injetado)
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

/** Extrai hashtags de uma resposta de IA (palavras iniciadas por #). */
export function extractHashtags(text: string): string[] {
  const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return [...new Set(tags)];
}
