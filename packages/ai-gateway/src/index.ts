export * from "./prompts.js";
export * from "./quota.js";
export * from "./aiRun.js";
export * from "./providers.js";
export * from "./gateway.js";

// Contrato de rede com a Edge Function ai-gateway (R5): pedido/resposta
// partilhados para o cliente e a Edge Function permanecerem em sincronia.
// Os schemas vivem em @ghost/domain (onde zod e AiOperationSchema moram).
export { AiGatewayRequestSchema, AiGatewayResponseSchema } from "@ghost/domain";
export type { AiGatewayRequest, AiGatewayResponse } from "@ghost/domain";
