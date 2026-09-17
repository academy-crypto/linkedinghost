import { z } from "zod";

/**
 * Check do gate de validação. Cada item da checklist produz um GateCheck.
 */
export const GateCheckKeySchema = z.enum([
  "hook_present", // hook nas duas primeiras linhas, numa das cinco estruturas
  "three_acts", // narrativa em três atos (hook/desenvolvimento/conclusão)
  "min_keywords", // mínimo de 2 keywords do KeywordProfile
  "cta_specific", // CTA como pergunta específica
  "max_hashtags", // máximo de 5 hashtags
  "no_redaction_terms", // ausência de qualquer termo de RedactionRule
  "no_forbidden_cliches", // ausência dos clichês da lista de voz
  "no_employer_reference", // ausência de referência ao empregador (RF-5.1)
  // Fase B — RF-2.3: checklist expandida de validação final.
  "no_forbidden_transitions", // transições proibidas (BANNED_TRANSITIONS)
  "no_dashes", // travessões proibidos (BANNED_PUNCTUATION)
  "no_title_case", // title case — aviso não bloqueante (RF-1.1)
  // Fase 2 — personalização: nenhum número citado fora do banco de evidências.
  "evidence_sourced",
]);
export type GateCheckKey = z.infer<typeof GateCheckKeySchema>;

export const GateCheckSchema = z.object({
  key: GateCheckKeySchema,
  passed: z.boolean(),
  /** Motivo quando falha — mostrado ao utilizador para corrigir. */
  message: z.string().max(500),
  /**
   * Se true (ou omisso), o check bloqueia a publicação.
   * Se false, é apenas aviso — não impede aprovação.
   * Usado para checks como `no_title_case` (aviso não bloqueante).
   */
  blocking: z.boolean().optional(),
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
 * BLOQUEANTES passaram. Checks não bloqueantes (blocking: false) são avisos
 * e não impedem aprovação. Função pura usada por quem constrói ContentGateResult.
 */
export function isGateApproved(checks: GateCheck[]): boolean {
  const blocking = checks.filter((c) => c.blocking !== false);
  return blocking.length > 0 && blocking.every((c) => c.passed);
}

/**
 * Deriva o estado do gate a partir dos checks e falhas legíveis.
 * Apenas checks bloqueantes contribuem para o estado aprovado/falhado;
 * avisos (blocking: false) aparecem nos checks mas não nos failedReasons.
 */
export function buildGateResult(
  contentItemId: string,
  checks: GateCheck[],
  gateVersion = "1.0.0",
): ContentGateResult {
  const approved = isGateApproved(checks);
  const blocking = checks.filter((c) => c.blocking !== false);
  return {
    id: crypto.randomUUID(),
    contentItemId,
    status: approved ? "approved" : "failed",
    checks,
    failedReasons: blocking.filter((c) => !c.passed).map((c) => c.message),
    gateVersion,
    createdAt: new Date().toISOString(),
  };
}