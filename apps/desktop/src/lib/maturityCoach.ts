import { AiGateway, MockProvider, providerFromEnv, type ProviderFactory } from "@ghost/ai-gateway";
import type { MaturityCriterionKey, MaturityRecommendation, MaturityResult, Workspace } from "@ghost/domain";
import { deriveRecommendations, MaturityCriterionKeySchema } from "@ghost/domain";
import type { AppStore } from "./store";

/**
 * Coaching por IA da maturidade (v0.3, spec v0.2 secção "O que fica de fora").
 *
 * O ai-gateway ganhou um provedor OpenAI-compatible genérico (modelos free):
 *   AI_PROVIDER_API_KEY / AI_BASE_URL / AI_MODEL (server-side, nunca VITE_*).
 * O prompt `maturity_coaching` pede uma linha por critério em falta:
 *   <criterionKey>| <ação acionável>
 * Se não houver chave configurada (demo/offline) OU a operação falhar, cai
 * para a recomendação determinística `deriveRecommendations` (V1 da spec).
 */

/** Parseia a resposta do LLM no formato "<key>| <ação>" — uma por linha. */
export function parseCoachingText(text: string): Array<{ key: MaturityCriterionKey; action: string }> {
  const out: Array<{ key: MaturityCriterionKey; action: string }> = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const sep = line.indexOf("|");
    if (sep <= 0) continue;
    const key = line.slice(0, sep).trim();
    const action = line.slice(sep + 1).trim();
    if (!action) continue;
    const parsed = MaturityCriterionKeySchema.safeParse(key);
    if (parsed.success) out.push({ key: parsed.data, action });
  }
  return out;
}

/**
 * Devolve recomendações de coaching: IA quando há provedor real configurado,
 * determinísticas em demo/offline. A quota é verificada ANTES do primeiro
 * token pelo AiGateway (PLR secção 4).
 */
export async function coachMaturityWithAI(
  store: AppStore,
  workspace: Workspace,
  result: MaturityResult,
  providerFactory: ProviderFactory = providerFromEnv(),
): Promise<{ recommendations: MaturityRecommendation[]; source: "ai" | "deterministic" }> {
  const fallback = () => ({
    recommendations: deriveRecommendations(result),
    source: "deterministic" as const,
  });

  // Sem chave server-side → demo/offline (MockProvider). Não gastamos tokens.
  const provider = providerFactory("maturity_coaching");
  if (provider instanceof MockProvider) return fallback();

  try {
    const gateway = new AiGateway(providerFactory, store, store);
    const out = await gateway.run(workspace, {
      operation: "maturity_coaching",
      variables: {
        level: result.level,
        criteriaMet: result.criteriaMet.join(", "),
        criteriaMissing: result.criteriaMissing.join(", "),
        checks: result.checks.map((c) => `${c.key}: ${c.passed ? "ok" : "falta"}`).join("\n"),
      },
      idempotencyKey: `coach-${workspace.id}-${result.level}-${result.criteriaMissing.length}`,
    });

    const parsed = parseCoachingText(out.text);
    if (parsed.length === 0) return fallback();
    return {
      recommendations: parsed.map((p) => ({
        criterionKey: p.key,
        action: p.action,
        ctaHref: undefined,
      })),
      source: "ai",
    };
  } catch {
    // Provedor falhou (rede, quota, 401...) → nunca bloqueia o ecrã.
    return fallback();
  }
}
