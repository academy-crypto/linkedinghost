import { z } from "zod";

/**
 * Check do gate de validação. Cada item da checklist produz um GateCheck.
 */
export const GateCheckKeySchema = z.enum([
  "hook_present", // hook nas duas primeiras linhas, numa das quatro estruturas
  "three_acts", // narrativa em três atos (hook/desenvolvimento/conclusão)
  "min_keywords", // mínimo de 2 keywords do KeywordProfile
  "cta_specific", // CTA como pergunta específica
  "max_hashtags", // máximo de 5 hashtags
  "no_redaction_terms", // ausência de qualquer termo de RedactionRule
  "no_forbidden_cliches", // ausência dos clichês da lista de voz
  "no_employer_reference", // ausência de referência ao empregador (PRD v1.2, A5)
  "writing_violation", // violação das regras de escrita (RF-1.1/1.2)
]);
export type GateCheckKey = z.infer<typeof GateCheckKeySchema>;

export const GateCheckSchema = z.object({
  key: GateCheckKeySchema,
  passed: z.boolean(),
  /** Motivo quando falha — mostrado ao utilizador para corrigir. */
  message: z.string().max(500),
});
export type GateCheck = z.infer<typeof GateCheckSchema>;

export const GateStatusSchema = z.enum(["approved", "failed"]);
export type GateStatus = z.infer<typeof GateStatusSchema>;

/**
 * Resultado da verificação automática de um ContentItem contra a checklist
 * da secção 4 do PLR. Um ContentItem só pode ser marcado como `ready`
 * depois de um ContentGateResult aprovado associado.
 */
export const ContentGateResultSchema = z.object({
  id: z.string().uuid(),
  contentItemId: z.string().uuid(),
  status: GateStatusSchema,
  checks: z.array(GateCheckSchema),
  /** Lista de motivos de reprovação (derivada dos checks falhados). */
  failedReasons: z.array(z.string()).default([]),
  /** Versão do gate que produziu este resultado (para auditoria). */
  gateVersion: z.string().default("1.0.0"),
  createdAt: z.string().datetime(),
});
export type ContentGateResult = z.infer<typeof ContentGateResultSchema>;

/**
 * Invariante de negócio: um gate só pode ser aprovado se todos os checks
 * passaram. Função pura usada por quem constrói ContentGateResult.
 */
export function isGateApproved(checks: GateCheck[]): boolean {
  return checks.length > 0 && checks.every((c) => c.passed);
}

/**
 * Deriva o estado do gate a partir dos checks e falhas legíveis.
 */
export function buildGateResult(
  contentItemId: string,
  checks: GateCheck[],
  gateVersion = "1.0.0",
): ContentGateResult {
  const approved = isGateApproved(checks);
  return {
    id: crypto.randomUUID(),
    contentItemId,
    status: approved ? "approved" : "failed",
    checks,
    failedReasons: checks.filter((c) => !c.passed).map((c) => c.message),
    gateVersion,
    createdAt: new Date().toISOString(),
  };
}