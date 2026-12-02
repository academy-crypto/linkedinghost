import { describe, expect, it } from "vitest";
import {
  AUTO_OPENROUTER_FREE_MODEL,
  CONCIERGE_FREE_MODELS,
  DEFAULT_CONCIERGE_FREE_MODEL,
  DEFAULT_OPENROUTER_FREE_MODEL,
  DEFAULT_TOKENHARBOR_FREE_MODEL,
  OPENROUTER_FREE_MODELS,
  TOKENHARBOR_FREE_MODELS,
  formatFriendlyModelName,
  isAllowedOpenRouterFreeModel,
  isAllowedTokenHarborFreeModel,
  promptFor,
  providerFromEnv,
  resolveOpenRouterCandidateChain,
  resolveTokenHarborCandidateChain,
  sanitizeServerPunctuation,
} from "../src/index.js";

describe("OpenRouter curated free models catalog", () => {
  it("contém apenas modelos gratuitos verificados e inclui nemotron-3.5-super-vl:free como padrão", () => {
    expect(DEFAULT_OPENROUTER_FREE_MODEL).toBe("nvidia/nemotron-3.5-super-vl:free");
    expect(OPENROUTER_FREE_MODELS.length).toBeGreaterThanOrEqual(5);
    for (const model of OPENROUTER_FREE_MODELS) {
      expect(model.id === AUTO_OPENROUTER_FREE_MODEL || model.id.endsWith(":free")).toBe(true);
    }
  });

  it("sanitizeServerPunctuation remove travessões e listas com hífen preservando validação", () => {
    const raw = "O silêncio não é ausência — é ambiguidade.\n- Primeiro ponto\n- Segundo ponto — claro.";
    const clean = sanitizeServerPunctuation(raw);
    expect(clean).not.toContain("—");
    expect(clean).not.toMatch(/(^|\n)\s*-\s/);
    expect(clean).toContain("• Primeiro ponto");
    expect(promptFor("generate_content").system).toContain("Sem travessões");
  });

  it("valida allowlist de forma estrita (rejeita modelos pagos arbitrários)", () => {
    expect(isAllowedOpenRouterFreeModel("google/gemma-4-31b-it:free")).toBe(true);
    expect(isAllowedOpenRouterFreeModel("nvidia/nemotron-3-ultra-550b-a55b:free")).toBe(true);
    expect(isAllowedOpenRouterFreeModel("openrouter/free")).toBe(true);
    expect(isAllowedOpenRouterFreeModel("anthropic/claude-opus-4")).toBe(false);
    expect(isAllowedOpenRouterFreeModel("openai/gpt-4o")).toBe(false);
    expect(isAllowedOpenRouterFreeModel("")).toBe(false);
    expect(isAllowedOpenRouterFreeModel(null)).toBe(false);
  });

  it("constrói cadeia ordenada sem duplicados colocando preferredModel primeiro", () => {
    const chain = resolveOpenRouterCandidateChain(
      "nvidia/nemotron-3-ultra-550b-a55b:free",
      "google/gemma-4-31b-it:free",
    );
    expect(chain[0]).toBe("nvidia/nemotron-3-ultra-550b-a55b:free");
    expect(chain[1]).toBe("google/gemma-4-31b-it:free");
    expect(new Set(chain).size).toBe(chain.length);
    expect(chain.length).toBeLessThanOrEqual(5);

    const invalidFallback = resolveOpenRouterCandidateChain("openai/gpt-4o", null);
    expect(invalidFallback[0]).toBe(DEFAULT_OPENROUTER_FREE_MODEL);
    expect(invalidFallback).not.toContain("openai/gpt-4o");
  });

  it("formata nomes amigáveis PT-PT sem expor sufixos internos", () => {
    expect(formatFriendlyModelName("mimo-v2.6-flash:free")).toBe("MiMo V2.6 Flash");
    expect(formatFriendlyModelName("deepseek-v4.1-flash:free")).toBe("DeepSeek V4.1 Flash");
    expect(formatFriendlyModelName("qwen3.7-max")).toBe("Qwen 3.7 Max");
    expect(formatFriendlyModelName("google/gemma-4-31b-it:free")).toBe("Gemma 4 31B");
    expect(formatFriendlyModelName("openrouter/free")).toBe("Automático (OpenRouter)");
    expect(formatFriendlyModelName("meta-llama/llama-4-maverick:free")).toBe("llama-4-maverick");
  });

  it("suporta catálogo Token Harbor e unifica CONCIERGE_FREE_MODELS mantendo OpenRouter", () => {
    expect(DEFAULT_TOKENHARBOR_FREE_MODEL).toBe("mimo-v2.6-flash:free");
    expect(DEFAULT_CONCIERGE_FREE_MODEL).toBe("mimo-v2.6-flash:free");
    expect(TOKENHARBOR_FREE_MODELS.map((m) => m.id)).toEqual([
      "mimo-v2.6-flash:free",
      "deepseek-v4.1-flash:free",
    ]);
    expect(CONCIERGE_FREE_MODELS.length).toBe(
      TOKENHARBOR_FREE_MODELS.length + OPENROUTER_FREE_MODELS.length,
    );
    expect(isAllowedTokenHarborFreeModel("mimo-v2.6-flash:free")).toBe(true);
    expect(isAllowedTokenHarborFreeModel("deepseek-v4.1-flash:free")).toBe(true);
    expect(isAllowedTokenHarborFreeModel("qwen3.7-max")).toBe(false);
    expect(isAllowedTokenHarborFreeModel("openai/gpt-4o")).toBe(false);

    const chain = resolveTokenHarborCandidateChain("deepseek-v4.1-flash:free", "qwen3.7-max");
    expect(chain).toEqual(["deepseek-v4.1-flash:free", "qwen3.7-max", "mimo-v2.6-flash:free"]);

    const withInvalidPref = resolveTokenHarborCandidateChain("openai/gpt-4o", null);
    expect(withInvalidPref).toEqual(["mimo-v2.6-flash:free", "deepseek-v4.1-flash:free"]);
  });

  it("prioriza TOKENHARBOR_API_KEY e mantém OPENROUTER_API_KEY quando Token Harbor não está definido", () => {
    const p1 = providerFromEnv({
      TOKENHARBOR_API_KEY: "thk_live_test",
      OPENROUTER_API_KEY: "sk-or-v1-test",
      GROQ_API_KEY: "gsk_test",
    })("generate_content");
    expect(p1.model).toBe(DEFAULT_TOKENHARBOR_FREE_MODEL);

    const pThkLegacy = providerFromEnv({
      AI_PROVIDER_API_KEY: "thk_live_legacy",
      AI_BASE_URL: "https://tokenharbor.ai/v1",
      AI_MODEL: "qwen3.7-max",
    })("generate_content");
    expect(pThkLegacy.model).toBe("qwen3.7-max");

    const pOr1 = providerFromEnv({
      OPENROUTER_API_KEY: "sk-or-v1-test",
      GROQ_API_KEY: "gsk_test",
    })("generate_content");
    expect(pOr1.model).toBe(DEFAULT_OPENROUTER_FREE_MODEL);

    const pOr2 = providerFromEnv({
      AI_PROVIDER_API_KEY: "sk-or-v1-only",
      AI_BASE_URL: "https://api.groq.com/openai/v1",
    })("generate_content");
    expect(pOr2.model).toBe(DEFAULT_OPENROUTER_FREE_MODEL);
  });
});
