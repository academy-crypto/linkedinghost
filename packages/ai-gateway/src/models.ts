/**
 * Catálogo curado de modelos gratuitos (Token Harbor + OpenRouter) para o Ghost Profile.
 *
 * Sem dependências externas em runtime para manter compatibilidade estrita com
 * o bundle Deno da Edge Function `ai-gateway`.
 */

export interface OpenRouterFreeModelOption {
  id: string;
  label: string;
  shortLabel: string;
  tag: string;
  description: string;
  contextLabel: string;
  isReasoning?: boolean;
  provider?: "tokenharbor" | "openrouter";
}

export type AiFreeModelOption = OpenRouterFreeModelOption;

export const TOKENHARBOR_DEFAULT_BASE_URL = "https://tokenharbor.ai/v1/chat/completions";
export const DEFAULT_TOKENHARBOR_FREE_MODEL = "mimo-v2.6-flash:free";

export const TOKENHARBOR_FREE_MODELS: readonly AiFreeModelOption[] = [
  {
    id: "mimo-v2.6-flash:free",
    label: "MiMo V2.6 Flash",
    shortLabel: "MiMo V2.6 Flash",
    tag: "Recomendado · Rápido",
    description: "Modelo rápido e gratuito da Token Harbor para conversa fluida e posts em português.",
    contextLabel: "1M",
    provider: "tokenharbor",
  },
  {
    id: "deepseek-v4.1-flash:free",
    label: "DeepSeek V4.1 Flash",
    shortLabel: "DeepSeek V4.1 Flash",
    tag: "Grátis · Alta Capacidade",
    description: "Modelo gratuito da Token Harbor com contexto longo para estratégia e rascunhos.",
    contextLabel: "1M",
    provider: "tokenharbor",
  },
];

export const TOKENHARBOR_FALLBACK_CHAIN: readonly string[] = [
  "mimo-v2.6-flash:free",
  "deepseek-v4.1-flash:free",
];

export const ALLOWED_TOKENHARBOR_FREE_MODELS: ReadonlySet<string> = new Set<string>(
  TOKENHARBOR_FALLBACK_CHAIN,
);

export const OPENROUTER_DEFAULT_BASE_URL = "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_SITE_URL = "https://ghostprofile.app";
export const OPENROUTER_APP_TITLE = "Ghost Profile LinkedIn";
export const DEFAULT_OPENROUTER_FREE_MODEL = "nvidia/nemotron-3.5-super-vl:free";
export const AUTO_OPENROUTER_FREE_MODEL = "openrouter/free";

export const OPENROUTER_FREE_MODELS: readonly OpenRouterFreeModelOption[] = [
  {
    id: "nvidia/nemotron-3.5-super-vl:free",
    label: "Nemotron 3.5 Super",
    shortLabel: "Nemotron Super",
    tag: "Recomendado · Rápido",
    description: "Rápido, fiável e com excelente fluência em português para conversa e posts.",
    contextLabel: "1M",
    provider: "openrouter",
  },
  {
    id: "nvidia/nemotron-3.5-lightning:free",
    label: "Nemotron 3.5 Lightning",
    shortLabel: "Nemotron Lightning",
    tag: "Ultra Ágil",
    description: "Respostas muito rápidas para perguntas livres, ideias e refinamento.",
    contextLabel: "1M",
    provider: "openrouter",
  },
  {
    id: "nvidia/nemotron-3-ultra-550b-a55b:free",
    label: "Nemotron 3 Ultra 550B",
    shortLabel: "Nemotron Ultra",
    tag: "Estratégia & Auditoria",
    description: "Raciocínio profundo para teses executivas, estratégia semanal e auditoria.",
    contextLabel: "1M",
    isReasoning: true,
    provider: "openrouter",
  },
  {
    id: "google/gemma-4-31b-it:free",
    label: "Gemma 4 31B",
    shortLabel: "Gemma 4 31B",
    tag: "Fluência PT",
    description: "Boa escrita editorial em português quando disponível sem limite temporário.",
    contextLabel: "262k",
    provider: "openrouter",
  },
  {
    id: AUTO_OPENROUTER_FREE_MODEL,
    label: "Automático (Grátis)",
    shortLabel: "Automático",
    tag: "Router",
    description: "Seleciona automaticamente o melhor modelo gratuito disponível no momento.",
    contextLabel: "200k",
    provider: "openrouter",
  },
];

export const CONCIERGE_FREE_MODELS: readonly AiFreeModelOption[] = [
  ...TOKENHARBOR_FREE_MODELS,
  ...OPENROUTER_FREE_MODELS,
];

export const DEFAULT_CONCIERGE_FREE_MODEL = DEFAULT_TOKENHARBOR_FREE_MODEL;

export const OPENROUTER_FALLBACK_CHAIN: readonly string[] = [
  "nvidia/nemotron-3.5-super-vl:free",
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "google/gemma-4-31b-it:free",
  AUTO_OPENROUTER_FREE_MODEL,
];

export const ALLOWED_OPENROUTER_FREE_MODELS: ReadonlySet<string> = new Set<string>([
  ...OPENROUTER_FREE_MODELS.map((m) => m.id),
  ...OPENROUTER_FALLBACK_CHAIN,
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
]);

const FRIENDLY_NAMES: Record<string, string> = {
  "mimo-v2.6-flash:free": "MiMo V2.6 Flash",
  "deepseek-v4.1-flash:free": "DeepSeek V4.1 Flash",
  "qwen3.7-max": "Qwen 3.7 Max",
  "openrouter/free": "Automático (OpenRouter)",
  "google/gemma-4-31b-it:free": "Gemma 4 31B",
  "google/gemma-4-26b-a4b-it:free": "Gemma 4 26B",
  "nvidia/nemotron-3-ultra-550b-a55b:free": "Nemotron 3 Ultra",
  "nvidia/nemotron-3.5-super-vl:free": "Nemotron 3.5 Super",
  "nvidia/nemotron-3.5-lightning:free": "Nemotron 3.5 Lightning",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": "Nemotron 3 Nano",
};

export function isAllowedTokenHarborFreeModel(model?: string | null): model is string {
  if (typeof model !== "string") return false;
  const trimmed = model.trim();
  return trimmed.length > 0 && ALLOWED_TOKENHARBOR_FREE_MODELS.has(trimmed);
}

/**
 * Constrói cadeia ordenada e sem duplicados para Token Harbor. Aceita qualquer
 * `defaultModel` configurado no servidor (ex.: `qwen3.7-max` se houver saldo),
 * validando `preferredModel` do cliente contra a allowlist gratuita.
 */
export function resolveTokenHarborCandidateChain(
  preferredModel?: string | null,
  defaultModel?: string | null,
): string[] {
  const seen = new Set<string>();
  const chain: string[] = [];

  if (isAllowedTokenHarborFreeModel(preferredModel)) {
    const trimmed = preferredModel.trim();
    seen.add(trimmed);
    chain.push(trimmed);
  }

  if (typeof defaultModel === "string") {
    const trimmed = defaultModel.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      chain.push(trimmed);
    }
  }

  for (const fallback of TOKENHARBOR_FALLBACK_CHAIN) {
    if (!seen.has(fallback)) {
      seen.add(fallback);
      chain.push(fallback);
    }
  }

  return chain;
}

export function isAllowedOpenRouterFreeModel(model?: string | null): model is string {
  if (typeof model !== "string") return false;
  const trimmed = model.trim();
  return trimmed.length > 0 && ALLOWED_OPENROUTER_FREE_MODELS.has(trimmed);
}

/**
 * Constrói cadeia ordenada e sem duplicados de modelos gratuitos OpenRouter para
 * tentar com fallback automático em 429/404/5xx/resposta vazia (máx. 5 candidatos).
 */
export function resolveOpenRouterCandidateChain(
  preferredModel?: string | null,
  defaultModel?: string | null,
): string[] {
  const seen = new Set<string>();
  const chain: string[] = [];

  const pushIfAllowed = (candidate?: string | null) => {
    if (!candidate || typeof candidate !== "string") return;
    const trimmed = candidate.trim();
    if (!trimmed || seen.has(trimmed)) return;
    if (!ALLOWED_OPENROUTER_FREE_MODELS.has(trimmed)) return;
    seen.add(trimmed);
    chain.push(trimmed);
  };

  pushIfAllowed(preferredModel);
  pushIfAllowed(defaultModel);
  for (const fallback of OPENROUTER_FALLBACK_CHAIN) {
    pushIfAllowed(fallback);
  }

  return chain.slice(0, 5);
}

export function formatFriendlyModelName(modelId?: string | null): string {
  if (!modelId || typeof modelId !== "string") return "Nemotron 3.5 Super";
  const trimmed = modelId.trim();
  if (!trimmed) return "Nemotron 3.5 Super";
  if (FRIENDLY_NAMES[trimmed]) return FRIENDLY_NAMES[trimmed]!;
  const noVendor = trimmed.includes("/") ? trimmed.split("/").slice(1).join("/") : trimmed;
  return noVendor.replace(/:free$/i, "").replace(/-it$/i, "");
}
