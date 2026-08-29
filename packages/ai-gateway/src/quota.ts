/**
 * Quota por conta (PLR secção 4 / PRD RF não-funcional): nenhum endpoint de IA
 * sem autenticação e quota ANTES do primeiro token. A quota é lida e aplicada
 * de forma persistida (workspaces.ai_quota_*) e cada execução regista um AiRun.
 */

export interface WorkspaceQuota {
  monthlyTokens: number;
  usedTokens: number;
}

/** Estimativa conservadora de tokens para uma operação (para pré-verificação). */
export function estimateTokens(inputLength: number, outputLength = 600): number {
  // ~1 token por 4 caracteres (heurística) + saída estimada.
  return Math.ceil(inputLength / 4) + outputLength;
}

/**
 * Verifica se a quota permite executar (antes do primeiro token).
 * Devolve { ok } ou { ok: false, reason }.
 */
export function checkQuotaAvailable(
  quota: WorkspaceQuota,
  estimatedTokens: number,
): { ok: true } | { ok: false; reason: string } {
  if (quota.monthlyTokens <= 0) {
    return { ok: false, reason: "quota não configurada para a conta" };
  }
  const remaining = quota.monthlyTokens - quota.usedTokens;
  if (remaining <= 0) {
    return { ok: false, reason: "quota mensal esgotada" };
  }
  if (estimatedTokens > remaining) {
    return { ok: false, reason: `quota insuficiente (faltam ${remaining} tokens)` };
  }
  return { ok: true };
}

/**
 * Aplica a quota após a execução: soma tokens usados e devolve a nova contagem.
 * A persistência fica a cargo de quem implementa a interface (BD/Rust/Edge).
 */
export function applyQuota(
  quota: WorkspaceQuota,
  tokensUsed: number,
): WorkspaceQuota {
  return {
    monthlyTokens: quota.monthlyTokens,
    usedTokens: quota.usedTokens + tokensUsed,
  };
}
