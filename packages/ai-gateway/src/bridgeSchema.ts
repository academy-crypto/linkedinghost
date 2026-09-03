import { z } from "zod";

/**
 * Contrato partilhado cliente ↔ Edge Function `ai-gateway` (R5).
 *
 * As MESMAS schemas são usadas pelo `aiBridge` do desktop (valida antes de
 * chamar) e pela Edge Function (valida o pedido/garante a resposta). Assim não
 * há drift de contrato entre o cliente e o servidor.
 *
 * Segurança (PLR §4): o `accessToken` NUNCA entra neste schema/payload — é
 * enviado apenas no header `Authorization` (JWT da sessão) e a sua presença é
 * validada por `aiBridge` antes da chamada. O corpo do pedido é o que está
 * abaixo.
 */

/** Corpo do pedido `POST /functions/v1/ai-gateway` (sem segredos). */
export const AiGatewayRequestSchema = z.object({
  workspaceId: z.string().min(1),
  // O conjunto de operações é imposto por `AiOperation` (tipagem do cliente) e
  // validado server-side. Aqui garantimos apenas presença (string não vazia).
  operation: z.string().min(1),
  variables: z.record(z.string()),
  idempotencyKey: z.string().min(1).max(100).optional(),
});
export type AiGatewayRequest = z.infer<typeof AiGatewayRequestSchema>;

/** Resposta do endpoint `POST /functions/v1/ai-gateway`. */
export const AiGatewayResponseSchema = z.object({
  text: z.string(),
  runId: z.string(),
  promptVersion: z.string(),
});
export type AiGatewayResponse = z.infer<typeof AiGatewayResponseSchema>;
