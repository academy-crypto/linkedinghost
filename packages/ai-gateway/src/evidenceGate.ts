/**
 * Gate de evidência (Fase 2), versão consumida pela Edge Function `ai-gateway`
 * e pelo cliente.
 *
 * PORQUE EXISTE UMA SEGUNDA IMPLEMENTAÇÃO (e não é duplicação por descuido):
 * a implementação canónica é `packages/domain/src/gate/evidence.ts`, usada pelo
 * gate de conteúdo (`runGate` com `evidence`). Este módulo é carregado pela
 * Edge Function sob Deno, onde `@ghost/domain` não resolve em runtime — o
 * pacote não está no JSR e o `dist/` está no .gitignore (ver o cabeçalho de
 * `profileContext.ts`). Importar a do domínio aqui partiria o deploy.
 *
 * O que se duplica é a DETEÇÃO de números citáveis e a comparação, não a
 * decisão: quem decide que um rascunho não publica continua a ser o gate do
 * domínio. A paridade entre as duas implementações é verificada por teste
 * (test/evidenceGate.parity.test.ts) sobre os mesmos casos, incluindo a
 * mensagem devolvida — que é igual de propósito, para o utilizador não ver duas
 * explicações diferentes para a mesma recusa. Se este ficheiro mudar,
 * `packages/domain/src/gate/evidence.ts` muda com ele.
 *
 * Âmbito deliberado: só números MÉTRICOS. Números estruturais do texto corrente
 * ficam de fora — algarismos romanos em nomes, marcas de lista, anos e códigos
 * de produto —, senão o gate bloquearia posts legítimos sem nenhuma métrica.
 */

/**
 * Prefixo que torna um número citável como métrica.
 *
 * O hífen ASCII NÃO entra aqui, e é deliberado: em prosa portuguesa é
 * pontuação de intervalo ("horas 9-18", "2024-2026") e tratá-lo como sinal
 * fazia o gate acusar "18" num texto sem nenhuma métrica. Os sinais que entram
 * são os que não têm esse duplo sentido: "+", "−" (menos tipográfico) e "~"
 * (aproximação). Um "-35%" fica fora do gate — aceitável, porque um número
 * negativo é raríssimo neste produto (métricas de crescimento) e um falso
 * positivo é pior: bloqueia conteúdo legítimo.
 */
const SIGN = "[+−~]";
/**
 * Símbolos de unidade. NÃO levam `\b` no fim: "%" e "€" não são caracteres de
 * palavra, portanto `%` seguido de espaço NUNCA tem fronteira de palavra — e
 * exigir uma fazia o gate deixar passar "40% do custo" (bug apanhado por
 * teste). A fronteira é necessária só para unidades alfabéticas ("dias",
 * "mil"), senão o motor casaria o prefixo de outra palavra.
 */
const SYMBOL_UNIT = "%|€|\\$|M€|k€|EUR|USD|R\\$|×";
const ALPHA_UNIT = "por cento|pp|p\\.p\\.|x|mil|milh(?:ão|ões|ao|oes)";
const SHORT_MULTIPLIER = "K|M|B";
const WORD =
  "dias?|semanas?|meses|mês|horas?|minutos?|anos?|pessoas|clientes|utilizadores|reuniões|reunioes|projetos|equipas|leads|conversões|conversoes|vendas|pontos|NPS|SSI|vagas|candidatos|contratações|contratacoes|quilos|kg|km|GB|TB";

const CITED_NUMBER = new RegExp(
  `(${SIGN})?\\d[\\d.,]*\\s*(?:(?:${SYMBOL_UNIT})|(?:${ALPHA_UNIT}|${SHORT_MULTIPLIER}|${WORD})\\b)` + // 35%, +3 dias, 10M, 500K
  `|(?:${SYMBOL_UNIT})\\s*(${SIGN})?\\d[\\d.,]*` + // €5.000, %12
  `|(?:${ALPHA_UNIT})\\b\\s*(${SIGN})?\\d[\\d.,]*` + // mil 3, x2
  `|(${SIGN})\\s*\\d[\\d.,]*` + // +35, ~12 (sinal explícito)
  `|\\d{1,3}(?:\\.\\d{3})+` + // 1.500 — separador de milhar inequívoco
  `|\\d{1,3}(?:,\\d{3})+`, // 1,500 (variante inglesa do mesmo separador)
  "gi",
);

/** Evidência mínima necessária para autorizar números. */
export interface EvidenceRef {
  number?: string | null;
}

/**
 * Verdadeiro para números que claramente não são métricas do texto:
 *  - códigos precedidos de letra ("ISO27001", "COVID19");
 *  - anos (1900–2099), que em prosa profissional são datas, não resultados;
 *  - inteiros de 5+ dígitos sem separador ("27001"): verificado sobre o token
 *    bruto (`raw.trim()`) ANTES de `canonicalNumber`, para não descartar
 *    métricas reais como "10.000€", "25.000 clientes", "50000%", "1,5 milhões",
 *    "10M" ou "500K".
 */
function isNonMetricOccurrence(raw: string, precededByLetter: boolean): boolean {
  if (precededByLetter) return true;
  const trimmed = raw.trim();
  if (/^\d{5,}$/.test(trimmed)) return true;
  // "5m", "3 b": sufixo minúsculo de uma só letra é "metros"/"b" solto, não um
  // multiplicador. Só "K"/"k" e "M"/"B" maiúsculos contam como abreviatura.
  if (/^[+−~]?\d[\d.,]*\s*[mb]$/.test(trimmed)) return true;
  const canonical = canonicalNumber(trimmed);
  if (!/^\d{4}$/.test(canonical)) return false;
  const year = Number(canonical);
  return year >= 1900 && year <= 2099;
}

/** Forma canónica de um valor numérico: só dígitos e ponto decimal.
 * Comparar formas canónicas e não texto é o que impede o falso positivo
 * clássico em que "8" casaria com "80". O multiplicador por extenso aplica-se
 * aqui ("1,5 mil" → "1500"), porque é o número que o leitor recebe.
 */
export function canonicalNumber(raw: string): string {
  const token: string[] = [];
  for (const ch of raw) {
    if (/\d/.test(ch) || ch === "," || ch === ".") token.push(ch);
    else if (token.length > 0) break; // acabou o número
  }
  const joined = token.join("");
  if (!joined) return "";

  const hasComma = joined.includes(",");
  const hasDot = joined.includes(".");
  let normalized = joined;
  if (hasComma && hasDot) {
    // O último separador é o decimal: 1.234,56 → 1234.56 | 1,234.56 → 1234.56
    normalized =
      joined.lastIndexOf(",") > joined.lastIndexOf(".")
        ? joined.replaceAll(".", "").replace(",", ".")
        : joined.replaceAll(",", "");
  } else if (hasComma) {
    normalized = /,\d{3}\b/.test(joined) ? joined.replaceAll(",", "") : joined.replace(",", ".");
  } else if (hasDot) {
    normalized = /\.\d{3}\b/.test(joined) ? joined.replaceAll(".", "") : joined;
  }

  const [intPart = "", decPart] = normalized.split(".");
  const trimmedInt = intPart.replace(/^0+(?=\d)/, "");
  const value = decPart ? `${trimmedInt}.${decPart}` : trimmedInt;

  // Multiplicador por extenso ou abreviado adjacente ("1,5 mil" = 1500, "10M" = 10000000).
  if (/\bmilh(?:ão|ões|ao|oes)\b/i.test(raw) || /\d[\d.,]*\s*M\b/.test(raw)) {
    return String(Math.round(Number(value) * 1_000_000));
  }
  if (/\d[\d.,]*\s*B\b/.test(raw)) {
    return String(Math.round(Number(value) * 1_000_000_000));
  }
  if (/\bmil\b/i.test(raw) || /\d[\d.,]*\s*[Kk]\b/.test(raw)) {
    return String(Math.round(Number(value) * 1_000));
  }
  return value;
}

/** Extrai as citações numéricas de um texto (apenas as métricas). */
export function extractCitedNumbers(text: string): string[] {
  const out = new Set<string>();
  for (const match of text.matchAll(CITED_NUMBER)) {
    const raw = match[0];
    const start = match.index ?? 0;
    // Caractere imediatamente antes, para excluir códigos colados a letras
    // (ver isNonMetricOccurrence).
    const preceding = start > 0 ? text.charAt(start - 1) : "";
    if (isNonMetricOccurrence(raw, /[A-Za-z]/.test(preceding))) continue;
    const canonical = canonicalNumber(raw);
    if (canonical) out.add(canonical);
  }
  return [...out];
}

/** Formas canónicas que o banco de evidências autoriza. */
export function allowedNumbers(evidence: readonly EvidenceRef[]): string[] {
  const allowed = new Set<string>();
  for (const item of evidence) {
    if (!item?.number) continue;
    const canonical = canonicalNumber(item.number);
    if (canonical) allowed.add(canonical);
  }
  return [...allowed];
}

/**
 * Um número citado está coberto quando coincide com um autorizado, ou quando é
 * um prefixo decimal de um autorizado ("+8" escrito para "8.5%": o modelo
 * arredondou um valor real). Prefixos inteiros NÃO contam: "8" não é coberto
 * por "80", senão o gate não apanhava a métrica inventada por ordem de
 * grandeza — que é precisamente o caso que interessa travar.
 */
function isCovered(cited: string, allowed: readonly string[]): boolean {
  return allowed.some(
    (a) => a === cited || (a.startsWith(cited) && a.charAt(cited.length) === "."),
  );
}

/**
 * Números citados no texto que NÃO têm evidência registada.
 * Lista vazia = texto aprovado nesta verificação.
 */
export function findUnsupportedNumbers(
  text: string,
  evidence: readonly EvidenceRef[],
): string[] {
  const allowed = allowedNumbers(evidence);
  return extractCitedNumbers(text).filter((cited) => !isCovered(cited, allowed));
}

/** Mensagem do gate de evidência. Igual à do domínio, de propósito. */
export function unsupportedNumbersMessage(unsupported: readonly string[]): string {
  return `Números sem evidência registada: ${unsupported.join(", ")}. Regista cada número no banco de evidências (com fonte) ou tira-o do texto.`;
}
