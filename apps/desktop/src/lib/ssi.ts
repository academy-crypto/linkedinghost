/**
 * Validação do SSI autodeclarado (0-100, inteiro). Extraída para função pura
 * para ser testável e reutilizada no ProgressPage (R21) e SettingsPage (R20).
 */

export type SsiParseResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

/** Valida o SSI: inteiro entre 0 e 100. Aceita string vazia como null (não declarado). */
export function parseSsi(input: string): SsiParseResult {
  const trimmed = input.trim();
  if (trimmed === "") {
    return { ok: false, error: "Indica um valor entre 0 e 100." };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "O SSI tem de ser um número inteiro (sem casas decimais)." };
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value)) {
    return { ok: false, error: "O SSI tem de ser um número inteiro (sem casas decimais)." };
  }
  if (value < 0 || value > 100) {
    return { ok: false, error: "O SSI tem de estar entre 0 e 100." };
  }
  return { ok: true, value };
}
