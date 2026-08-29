import type { AiOperation } from "@ghost/domain";

/**
 * Provedor de IA injetável. NUNCA recebe chaves no cliente: a chave vive
 * server-side (Edge Function / Segredo). O provedor é o único ponto que
 * contacta o fornecedor de IA (OpenAI/Anthropic/...).
 */
export interface AiProvider {
  readonly model: string;
  complete(messages: { system: string; user: string }): Promise<{
    text: string;
    inputTokens: number;
    outputTokens: number;
  }>;
}

/**
 * Provedor "mock" para testes e para o modo offline (Fase 3 sem chaves).
 * Repete o user prompt como resposta — suficiente para testar o gateway
 * (auth+quota+registo) sem gastar tokens.
 */
export class MockProvider implements AiProvider {
  readonly model: string;
  constructor(model = "mock-v1") {
    this.model = model;
  }
  async complete(messages: { system: string; user: string }): Promise<{
    text: string;
    inputTokens: number;
    outputTokens: number;
  }> {
    return {
      text: `[resposta mock] ${messages.user}`,
      inputTokens: Math.ceil(messages.user.length / 4),
      outputTokens: 20,
    };
  }
}

export type ProviderFactory = (operation: AiOperation) => AiProvider;
