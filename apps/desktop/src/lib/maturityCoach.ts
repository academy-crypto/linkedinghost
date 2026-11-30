import { AiGateway, MockProvider, providerFromEnv, type ProviderFactory } from "@ghost/ai-gateway";
import type { MaturityCriterionKey, MaturityRecommendation, MaturityResult, Workspace } from "@ghost/domain";
import { deriveRecommendations, MaturityCriterionKeySchema } from "@ghost/domain";
import { generateWithAiBridge } from "./aiBridge";
import { refreshWorkspaceQuota } from "./authService";
import type { AppStore } from "./store";

/**
 * Coaching por IA da maturidade (Fase 4).
 *
 * Utiliza o aiBridge para chamar a Edge Function real `ai-gateway` quando
 * houver `accessToken` (sessão Supabase ativa).
 * Se não houver chave/sessão ou se a chamada falhar (offline, quota),
 * cai de forma determinística e transparente para `deriveRecommendations(result)`.
 */

const CRITERION_CTA_HREF: Record<MaturityCriterionKey, string> = {
  workspace_configured: "/onboarding",
  voice_configured: "/settings",
  audit_completeness_70: "/dashboard",
  cadence_met_6_weeks: "/calendar",
  hook_diversity_3_of_4: "/calendar",
  format_diversity_2_types: "/calendar",
  stories_used_recently: "/stories",
  high_priority_contact_active: "/contacts",
  audit_reaudit_85_90d: "/dashboard",
  self_nomination_submitted: "/progress",
};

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
 * Devolve recomendações de coaching: IA quando há provedor/token real,
 * determinísticas em demo/offline.
 */
export async function coachMaturityWithAI(
  store: AppStore,
  workspace: Workspace,
  result: MaturityResult,
  providerFactory: ProviderFactory = providerFromEnv(),
  accessToken?: string,
): Promise<{ recommendations: MaturityRecommendation[]; source: "ai" | "deterministic"; fallbackReason?: string }> {
  const fallback = (reason?: string) => ({
    recommendations: deriveRecommendations(result),
    source: "deterministic" as const,
    fallbackReason: reason,
  });

  const variables = {
    level: result.level,
    criteriaMet: result.criteriaMet.join(", "),
    criteriaMissing: result.criteriaMissing.join(", "),
    checks: result.checks.map((c) => `${c.key}: ${c.passed ? "ok" : "falta"}`).join("\n"),
  };

  // 1. Caminho Principal: Chamada à Edge Function real via aiBridge
  if (accessToken) {
    const bridgeRes = await generateWithAiBridge({
      accessToken,
      workspaceId: workspace.id,
      operation: "maturity_coaching",
      variables,
    });

    if (bridgeRes.status === "ok") {
      const parsed = parseCoachingText(bridgeRes.text);
      if (parsed.length > 0) {
        void refreshWorkspaceQuota(workspace.id);
        return {
          recommendations: parsed.map((p) => ({
            criterionKey: p.key,
            action: p.action,
            ctaHref: CRITERION_CTA_HREF[p.key],
          })),
          source: "ai",
        };
      }
    }

    return fallback(
      bridgeRes.status === "error"
        ? bridgeRes.message
        : bridgeRes.status === "offline"
          ? `Servidor de IA offline (${bridgeRes.reason})`
          : "Resposta da IA sem formato reconhecido",
    );
  }

  // 2. Caminho de Teste Local com providerFactory customizado
  const provider = providerFactory("maturity_coaching");
  if (provider instanceof MockProvider) return fallback("Modo demonstração/offline");

  try {
    const gateway = new AiGateway(providerFactory, store, store);
    const out = await gateway.run(workspace, {
      operation: "maturity_coaching",
      variables,
      idempotencyKey: `coach-${workspace.id}-${result.level}-${result.criteriaMissing.length}`,
    });

    const parsed = parseCoachingText(out.text);
    if (parsed.length === 0) return fallback("Resposta do provedor sem recomendações");
    return {
      recommendations: parsed.map((p) => ({
        criterionKey: p.key,
        action: p.action,
        ctaHref: CRITERION_CTA_HREF[p.key],
      })),
      source: "ai",
    };
  } catch (err) {
    return fallback(err instanceof Error ? err.message : String(err));
  }
}

