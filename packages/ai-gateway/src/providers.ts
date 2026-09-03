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

/**
 * Provedor genérico para QUALQUER LLM compatível com o protocolo
 * OpenAI /chat/completions (OpenAI, Groq, OpenRouter, Together, e outros
 * com modelos free). Configuração por env (server-side):
 *   AI_PROVIDER_API_KEY — chave (nunca no cliente)
 *   AI_BASE_URL         — ex.: https://api.groq.com/openai/v1
 *   AI_MODEL            — ex.: llama-3.3-70b-versatile
 * O baseUrl aponta para a raiz; o endpoint /chat/completions é anexado.
 */
export class OpenAICompatibleProvider implements AiProvider {
  readonly model: string;
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    model: string,
  ) {
    this.model = model;
  }

  async complete(messages: { system: string; user: string }): Promise<{
    text: string;
    inputTokens: number;
    outputTokens: number;
  }> {
    const url = `${this.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: "system", content: messages.system },
          { role: "user", content: messages.user },
        ],
      }),
    });
    if (!resp.ok) {
      throw new Error(`ai-gateway: provedor respondeu HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    return {
      text: data.choices?.[0]?.message?.content ?? "",
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
    };
  }
}

export type ProviderFactory = (operation: AiOperation) => AiProvider;

/** Lê o ambiente de forma segura no browser (onde `process` não existe). */
function readEnv(): Record<string, string | undefined> {
  // Browser: nunca expor chaves de integração ao bundle (PLR §4). O Vite
  // injeta `process.env` apenas com prefixo VITE_ quando há polyfill; mesmo
  // assim, uma chave real nunca deve chegar a este ramo no cliente.
  if (typeof window !== "undefined") return {};
  if (typeof process !== "undefined" && typeof process.env === "object" && process.env !== null) {
    return process.env as Record<string, string | undefined>;
  }
  return {};
}

/**
 * Factory por omissão: se AI_PROVIDER_API_KEY existir no ambiente, devolve um
 * OpenAICompatibleProvider (modelos free); senão, o MockProvider (offline).
 * A chave é lida server-side — nunca de VITE_* no cliente.
 */
export function providerFromEnv(
  env: Record<string, string | undefined> = readEnv(),
): ProviderFactory {
  const key = env.AI_PROVIDER_API_KEY;
  if (!key) return () => new MockProvider();
  const baseUrl = env.AI_BASE_URL ?? "https://api.openai.com/v1";
  const model = env.AI_MODEL ?? "gpt-4o-mini";
  return () => new OpenAICompatibleProvider(baseUrl, key, model);
}
