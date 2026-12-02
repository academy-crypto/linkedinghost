import type { AiOperation } from "@ghost/domain";
import {
  DEFAULT_OPENROUTER_FREE_MODEL,
  DEFAULT_TOKENHARBOR_FREE_MODEL,
  OPENROUTER_APP_TITLE,
  OPENROUTER_SITE_URL,
} from "./models.js";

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
    const isOpenRouter = this.baseUrl.includes("openrouter.ai");
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
        ...(isOpenRouter
          ? {
              "HTTP-Referer": OPENROUTER_SITE_URL,
              "X-Title": OPENROUTER_APP_TITLE,
            }
          : {}),
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: "system", content: messages.system },
          { role: "user", content: messages.user },
        ],
        // CORREÇÃO (raciocínio a vazar para o texto gerado): ver a nota
        // equivalente em supabase/functions/ai-gateway/index.ts. Modelos de
        // raciocínio na OpenRouter (ex.: nvidia/nemotron-3.5-lightning:free)
        // podem devolver o "pensamento" dentro de `message.content` em vez
        // da resposta final. `reasoning.exclude` pede para não incluir esse
        // raciocínio na resposta; `max_tokens` sobe para dar espaço ao
        // raciocínio (que consome tokens mesmo excluído da resposta) sem
        // cortar o texto final a meio.
        max_tokens: 2000,
        ...(isOpenRouter ? { reasoning: { exclude: true } } : {}),
      }),
    });
    if (!resp.ok) {
      throw new Error(`ai-gateway: provedor respondeu HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const rawText = data.choices?.[0]?.message?.content ?? "";
    return {
      // Rede de segurança: mesmo com `reasoning.exclude`, alguns
      // modelos/provedores devolvem o raciocínio embrulhado em
      // <think>...</think> dentro do próprio `content`. `stripReasoning`
      // garante que nunca chega ao chamador.
      text: stripReasoning(rawText),
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
    };
  }
}

/**
 * Remove blocos de raciocínio (<think>...</think>, <thinking>...</thinking>)
 * que alguns modelos/provedores devolvem dentro de `message.content` em vez
 * de os separar no campo `message.reasoning`. Idempotente para texto sem
 * esses blocos — não faz nada se não encontrar nenhum.
 */
function stripReasoning(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
    .trim();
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
  const genericKey = env.AI_PROVIDER_API_KEY?.trim();
  const explicitTokenHarbor = env.TOKENHARBOR_API_KEY?.trim();
  const tokenHarborKey =
    explicitTokenHarbor || (genericKey && genericKey.startsWith("thk_") ? genericKey : "");

  if (tokenHarborKey) {
    const rawBase = env.TOKENHARBOR_BASE_URL?.trim() || env.AI_BASE_URL?.trim() || "";
    const baseUrl = rawBase.includes("tokenharbor.ai") ? rawBase : "https://tokenharbor.ai/v1";
    const model =
      env.TOKENHARBOR_MODEL?.trim() ||
      (rawBase.includes("tokenharbor.ai") ? env.AI_MODEL?.trim() : undefined) ||
      DEFAULT_TOKENHARBOR_FREE_MODEL;
    return () => new OpenAICompatibleProvider(baseUrl, tokenHarborKey, model);
  }

  const explicitOpenRouter = env.OPENROUTER_API_KEY?.trim();
  const openRouterKey =
    explicitOpenRouter || (genericKey && genericKey.startsWith("sk-or-") ? genericKey : "");

  if (openRouterKey) {
    const rawBase = env.OPENROUTER_BASE_URL?.trim() || env.AI_BASE_URL?.trim() || "";
    const baseUrl = rawBase.includes("openrouter.ai")
      ? rawBase
      : "https://openrouter.ai/api/v1";
    const model = env.OPENROUTER_MODEL?.trim() || env.AI_MODEL?.trim() || DEFAULT_OPENROUTER_FREE_MODEL;
    return () => new OpenAICompatibleProvider(baseUrl, openRouterKey, model);
  }

  const groqKey =
    env.GROQ_API_KEY?.trim() || (genericKey && genericKey.startsWith("gsk_") ? genericKey : "");
  if (groqKey) {
    const rawBase = env.AI_BASE_URL?.trim() || "";
    const baseUrl = rawBase.includes("groq.com") ? rawBase : "https://api.groq.com/openai/v1";
    const model = env.AI_MODEL?.trim() || "llama-3.3-70b-versatile";
    return () => new OpenAICompatibleProvider(baseUrl, groqKey, model);
  }

  if (!genericKey) return () => new MockProvider();
  const baseUrl = env.AI_BASE_URL ?? "https://api.openai.com/v1";
  const model = env.AI_MODEL ?? "gpt-4o-mini";
  return () => new OpenAICompatibleProvider(baseUrl, genericKey, model);
}