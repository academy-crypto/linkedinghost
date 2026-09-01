/**
 * Substituição de referência ao empregador (RF-2.6 / RF-5.1).
 * Pós-processador que substitui nomes do empregador pelo texto de nível
 * apropriado, de acordo com o nível de confidencialidade definido.
 *
 * Usado pelo pipeline de geração ANTES de submeter ao gate, para garantir
 * que o conteúdo público nunca expõe o nome do empregador.
 *
 * @module writing/employerRedaction
 */

/** Catálogo de textos de substituição por nível de referência. */
export const EMPLOYER_REFERENCE_TEXTS: Record<0 | 1 | 2, string> = {
  0: "em contexto operacional angolano",
  1: "no setor hoteleiro de luxo em Angola",
  2: "numa operação crítica com exposição pública em Luanda",
};

/**
 * Substitui nomes do empregador no texto, de forma case-insensitive,
 * pelo texto padronizado do nível indicado.
 *
 * @param text - Texto original do rascunho.
 * @param employerNames - Lista de nomes do empregador a substituir.
 * @param level - Nível de referência (0=sem menção, 1=setor, 2=operação).
 * @returns Texto com substituições + nomes que foram efetivamente substituídos.
 */
export function replaceEmployerReference(
  text: string,
  employerNames: string[],
  level: 0 | 1 | 2,
): { text: string; replaced: string[] } {
  const replacement = EMPLOYER_REFERENCE_TEXTS[level];
  const replaced: string[] = [];

  let result = text;
  for (const name of employerNames) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    // Substituição case-insensitive, global.
    const regex = new RegExp(trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    if (regex.test(result)) {
      replaced.push(trimmed);
      // Volta a testar depois da substituição (pode haver múltiplas ocorrências).
      result = result.replace(regex, replacement);
    }
  }

  return { text: result, replaced };
}