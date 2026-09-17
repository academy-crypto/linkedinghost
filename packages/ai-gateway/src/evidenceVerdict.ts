import {
  findUnsupportedNumbers,
  type EvidenceRef,
} from "./evidenceGate.js";

/**
 * Fase 2 — veredicto do gate de evidência, na forma em que a Edge Function o
 * aplica.
 *
 * Porque é que isto é uma função e não três linhas dentro do `index.ts` da Edge
 * Function: o texto sobre o qual o gate decide tem duas partes de ORIGENS
 * DIFERENTES e as duas contam.
 *  - o que o modelo escreveu — é o que vai para o rascunho;
 *  - o que o cliente enviou nas `variables` — é o que o prompt afirma como já
 *    sendo verdade. Um número inventado a montante do modelo é igualmente
 *    inventado quando aparece no post, e era por aqui que um cliente com más
 *    intenções (ou um bug no cliente) passaria ao lado da verificação.
 *
 * Dentro da Edge Function esta decisão não seria testável sem Deno nem base de
 * dados. Aqui é uma função pura, e o `index.ts` limita-se a aplicá-la — o que
 * faz da verificação do servidor algo que se prova em CI em vez de se afirmar.
 */

/** Junta as partes do texto que o gate avalia, pela ordem em que são lidas. */
export function evidenceCheckText(
  modelText: string | null | undefined,
  variables: Record<string, unknown> | null | undefined,
): string {
  const parts: string[] = [String(modelText ?? "")];
  for (const value of Object.values(variables ?? {})) {
    parts.push(String(value ?? ""));
  }
  return parts.join("\n");
}

export interface EvidenceVerdict {
  ok: boolean;
  unsupportedNumbers: string[];
}

/**
 * Veredicto sobre texto gerado: `ok: false` quando há números citados sem
 * evidência registada.
 */
export function evaluateEvidence(
  modelText: string | null | undefined,
  variables: Record<string, unknown> | null | undefined,
  evidence: readonly EvidenceRef[],
): EvidenceVerdict {
  const unsupportedNumbers = findUnsupportedNumbers(
    evidenceCheckText(modelText, variables),
    evidence,
  );
  return { ok: unsupportedNumbers.length === 0, unsupportedNumbers };
}
