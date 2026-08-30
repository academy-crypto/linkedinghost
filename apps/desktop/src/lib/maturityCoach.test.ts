import { describe, expect, it, vi } from "vitest";
import { MemoryStore } from "./store";
import { coachMaturityWithAI, parseCoachingText } from "./maturityCoach";
import { OpenAICompatibleProvider } from "@ghost/ai-gateway";
import type { MaturityCriterionKey, MaturityResult } from "@ghost/domain";

const result = (missing: MaturityCriterionKey[]): MaturityResult => ({
  level: "foundation",
  checks: [
    { key: "workspace_configured", passed: true, message: "Conta criada." },
    { key: "voice_configured", passed: false, message: "Falta público." },
    { key: "audit_completeness_70", passed: false, message: "Falta auditoria." },
  ],
  criteriaMet: ["workspace_configured"],
  criteriaMissing: missing,
});

describe("parseCoachingText", () => {
  it("parseia linhas no formato <key>| <ação>", () => {
    const out = parseCoachingText(
      "voice_configured| Define o tom de voz e o público.\naudit_completeness_70| Corre uma auditoria.",
    );
    expect(out).toEqual([
      { key: "voice_configured", action: "Define o tom de voz e o público." },
      { key: "audit_completeness_70", action: "Corre uma auditoria." },
    ]);
  });

  it("ignora linhas sem formato válido ou com chave desconhecida", () => {
    const out = parseCoachingText(
      "texto solto sem pipe\nchave_invalida| ação\ncadence_met_6_weeks| Publica com regularidade.",
    );
    expect(out).toEqual([
      { key: "cadence_met_6_weeks", action: "Publica com regularidade." },
    ]);
  });

  it("devolve vazio para resposta vazia ou 'OK'", () => {
    expect(parseCoachingText("")).toEqual([]);
    expect(parseCoachingText("OK")).toEqual([]);
  });
});

describe("coachMaturityWithAI", () => {
  it("sem provedor real (MockProvider) cai para determinístico", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Coaching", persona: "P2" });
    const out = await coachMaturityWithAI(store, ws, result(["voice_configured", "audit_completeness_70"]));
    expect(out.source).toBe("deterministic");
    expect(out.recommendations.length).toBe(2);
  });

  it("com provedor real usa a resposta da IA", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({
      name: "Conta Coaching IA",
      persona: "P2",
      voice: { tone: "direto", audience: "gestores", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
    });

    const provider = new OpenAICompatibleProvider("https://api.example.com/v1", "sk-livre", "model-free");
    const completeSpy = vi.spyOn(provider, "complete").mockResolvedValue({
      text: "voice_configured| Define a voz e o público agora.",
      inputTokens: 10,
      outputTokens: 4,
    });
    const factory = () => provider;

    const out = await coachMaturityWithAI(store, ws, result(["voice_configured"]), factory);
    expect(out.source).toBe("ai");
    expect(out.recommendations).toEqual([
      { criterionKey: "voice_configured", action: "Define a voz e o público agora.", ctaHref: undefined },
    ]);
    expect(completeSpy).toHaveBeenCalledOnce();
  });

  it("com provedor real mas resposta não parseável cai para determinístico", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Fallback", persona: "P2" });
    const provider = new OpenAICompatibleProvider("https://api.example.com/v1", "sk-livre", "model-free");
    vi.spyOn(provider, "complete").mockResolvedValue({
      text: "resposta fora do formato",
      inputTokens: 10,
      outputTokens: 4,
    });
    const out = await coachMaturityWithAI(store, ws, result(["voice_configured"]), () => provider);
    expect(out.source).toBe("deterministic");
  });

  it("com provedor que falha (HTTP) cai para determinístico sem bloquear", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Erro", persona: "P2" });
    const provider = new OpenAICompatibleProvider("https://api.example.com/v1", "sk-livre", "model-free");
    vi.spyOn(provider, "complete").mockRejectedValue(new Error("HTTP 401"));
    const out = await coachMaturityWithAI(store, ws, result(["voice_configured"]), () => provider);
    expect(out.source).toBe("deterministic");
    expect(out.recommendations.length).toBe(1);
  });
});
