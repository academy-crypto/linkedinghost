import type { SessionUser } from "./appState";

/**
 * Estado real do motor de IA do Concierge — fonte única para a UI.
 *
 * Implementação CONC-01 (docs/issue-tracker.md):
 * O motor é considerado ligado quando existe uma sessão ativa com accessToken
 * (permitindo chamadas à Edge Function `ai-gateway` através de `generateWithAiBridge`).
 * Em modo de demonstração local puro (sem token de nuvem), opera no catálogo offline.
 */
export function isConciergeAiConnected(user?: SessionUser | null): boolean {
  return Boolean(user?.accessToken && !user?.demo);
}

export const CONCIERGE_AI_ENGINE_CONNECTED = false;

