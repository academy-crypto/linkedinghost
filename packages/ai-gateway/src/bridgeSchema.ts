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
  preferredModel: z.string().min(1).max(120).optional(),
});
export type AiGatewayRequest = z.infer<typeof AiGatewayRequestSchema>;

/** Resposta do endpoint `POST /functions/v1/ai-gateway`. */
export const AiGatewayResponseSchema = z.object({
  text: z.string(),
  runId: z.string(),
  model: z.string().optional(),
  resolvedModel: z.string().optional(),
  provider: z.string().optional(),
  fallbackUsed: z.boolean().optional(),
  promptVersion: z.string(),
  /**
   * Fase 2: avisos de leitura do perfil (voz/evidência malformada na BD). A
   * geração ainda acontece — o perfil é que foi parcialmente ignorado. Vêm no
   * corpo para o cliente os poder mostrar/logar em vez de os perder.
   */
  profileWarnings: z.array(z.string()).optional(),
});
export type AiGatewayResponse = z.infer<typeof AiGatewayResponseSchema>;

/**
 * Fase 2 — recusa por números sem evidência registada (HTTP 422).
 *
 * Existe como schema separado, e não como texto dentro do erro genérico,
 * porque o cliente tem de distinguir duas coisas muito diferentes:
 *  - "o servidor está indisponível" → cai no gerador determinístico, faz
 *    sentido continuar;
 *  - "o servidor recusou este texto porque afirma números que não tens
 *    registados" → NÃO é indisponibilidade, é o gate a funcionar. Apresentar
 *    isto como "servidor offline" seria dizer ao utilizador que o produto está
 *    avariado quando ele está a protegê-lo de publicar uma métrica inventada.
 */
export const AiGatewayEvidenceErrorSchema = z.object({
  code: z.literal("unsupported_evidence"),
  error: z.string(),
  unsupportedNumbers: z.array(z.string()),
  runId: z.string().optional(),
});
export type AiGatewayEvidenceError = z.infer<typeof AiGatewayEvidenceErrorSchema>;
