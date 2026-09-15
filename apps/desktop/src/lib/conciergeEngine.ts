/**
 * Estado real do motor de IA do Concierge — fonte única para a UI.
 *
 * Hoje o chat não chama o `ai-gateway` (zero pedidos de rede; respostas
 * canned — auditoria 09/15, ponto 2). O pacote em bloco corre o motor
 * determinístico local, mas isso não é "IA ligada". Enquanto CONC-01
 * (docs/issue-tracker.md) não ligar o `concierge_package`/chat ao gateway,
 * o badge da sidebar tem de dizer "DEMO", não "ON" (Bloco 6).
 *
 * Quando CONC-01 for implementado, este valor passa a derivar da
 * disponibilidade real da bridge (`generateWithAiBridge` + sessão com
 * accessToken) em vez de ser uma constante.
 */
export const CONCIERGE_AI_ENGINE_CONNECTED = false;
