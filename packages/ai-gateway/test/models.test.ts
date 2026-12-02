import { describe, expect, it } from "vitest";
import {
  AUTO_OPENROUTER_FREE_MODEL,
  DEFAULT_OPENROUTER_FREE_MODEL,
  OPENROUTER_FREE_MODELS,
  formatFriendlyModelName,
  isAllowedOpenRouterFreeModel,
  promptFor,
  providerFromEnv,
  resolveOpenRouterCandidateChain,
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
    expect(formatFriendlyModelName("google/gemma-4-31b-it:free")).toBe("Gemma 4 31B");
    expect(formatFriendlyModelName("openrouter/free")).toBe("Automático (OpenRouter)");
    expect(formatFriendlyModelName("meta-llama/llama-4-maverick:free")).toBe("llama-4-maverick");
  });

  it("prioriza OPENROUTER_API_KEY e sk-or- sobre Groq em providerFromEnv", () => {
    const p1 = providerFromEnv({
      OPENROUTER_API_KEY: "sk-or-v1-test",
      GROQ_API_KEY: "gsk_test",
    })("generate_content");
    expect(p1.model).toBe(DEFAULT_OPENROUTER_FREE_MODEL);

    const p2 = providerFromEnv({
      AI_PROVIDER_API_KEY: "sk-or-v1-only",
      AI_BASE_URL: "https://api.groq.com/openai/v1",
    })("generate_content");
    expect(p2.model).toBe(DEFAULT_OPENROUTER_FREE_MODEL);
  });
});
