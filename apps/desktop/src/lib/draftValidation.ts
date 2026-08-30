import { validateWriting, type WritingOutputType, type WritingViolation } from "@ghost/domain";

/**
 * Lógica de validação do editor de rascunho (RF-1.3), extraída para função
 * pura testável no ambiente node do desktop. O componente `DraftEditor`
 * chama isto com debounce.
 */

/** Resultado consolidado para a UI. */
export interface DraftValidationResult {
  violations: WritingViolation[];
  blockingCount: number;
  warningCount: number;
  /** true se não há violações (nem bloqueantes nem avisos). */
  clean: boolean;
}

/** Valida um texto de rascunho e consolida o resultado para a UI. */
export function validateDraft(text: string, outputType: WritingOutputType = "post"): DraftValidationResult {
  const violations = validateWriting(text, outputType);
  const blockingCount = violations.filter((v) => v.blocking).length;
  return {
    violations,
    blockingCount,
    warningCount: violations.length - blockingCount,
    clean: violations.length === 0,
  };
}

/** Recorta o trecho em volta da posição para visualização na UI. */
export function snippetAround(text: string, position: number, radius = 24): string {
  const start = Math.max(0, position - radius);
  const end = Math.min(text.length, position + radius);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end)}${suffix}`;
}
