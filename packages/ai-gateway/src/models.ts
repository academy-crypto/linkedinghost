/**
 * Catálogo curado de modelos gratuitos do OpenRouter para o Ghost Profile.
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
}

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
  },
  {
    id: "nvidia/nemotron-3.5-lightning:free",
    label: "Nemotron 3.5 Lightning",
    shortLabel: "Nemotron Lightning",
    tag: "Ultra Ágil",
    description: "Respostas muito rápidas para perguntas livres, ideias e refinamento.",
    contextLabel: "1M",
  },
  {
    id: "nvidia/nemotron-3-ultra-550b-a55b:free",
    label: "Nemotron 3 Ultra 550B",
    shortLabel: "Nemotron Ultra",
    tag: "Estratégia & Auditoria",
    description: "Raciocínio profundo para teses executivas, estratégia semanal e auditoria.",
    contextLabel: "1M",
    isReasoning: true,
  },
  {
    id: "google/gemma-4-31b-it:free",
    label: "Gemma 4 31B",
    shortLabel: "Gemma 4 31B",
    tag: "Fluência PT",
    description: "Boa escrita editorial em português quando disponível sem limite temporário.",
    contextLabel: "262k",
  },
  {
    id: AUTO_OPENROUTER_FREE_MODEL,
    label: "Automático (Grátis)",
    shortLabel: "Automático",
    tag: "Router",
    description: "Seleciona automaticamente o melhor modelo gratuito disponível no momento.",
    contextLabel: "200k",
  },
];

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
  "openrouter/free": "Automático (OpenRouter)",
  "google/gemma-4-31b-it:free": "Gemma 4 31B",
  "google/gemma-4-26b-a4b-it:free": "Gemma 4 26B",
  "nvidia/nemotron-3-ultra-550b-a55b:free": "Nemotron 3 Ultra",
  "nvidia/nemotron-3.5-super-vl:free": "Nemotron 3.5 Super",
  "nvidia/nemotron-3.5-lightning:free": "Nemotron 3.5 Lightning",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": "Nemotron 3 Nano",
};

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
