import type { PromptEvidence } from "../entities/evidence.js";

/**
 * Gate de evidência (Fase 2): recusa números citados num rascunho que não
 * estejam registados no banco de evidências do workspace.
 *
 * Porque é que isto é o núcleo da Fase 2 e não um detalhe: o
 * `GENERATION_SYSTEM` exige um caso real ou um número no desenvolvimento, e o
 * modelo produz um número plausível sempre que lhe pedem um. Uma métrica
 * inventada num post profissional é o pior modo de falha do produto: não é
 * detetável por leitura e é o utilizador que a assina. A única defesa real
 * contra isso é comparar o que o texto afirma com o que está registado com
 * fonte. Daí este gate ser determinístico, viver no domínio junto das outras
 * verificações, e não dentro do prompt.
 *
 * Âmbito deliberado: só números MÉTRICOS (com sinal, percentagem, unidade,
 * moeda ou multi-dígito). Números "estruturais" do texto corrente ficam de
 * fora, senão o gate bloquearia posts legítimos sem nenhuma métrica:
 *  - algarismos romanos em nomes (Henry VIII, D. João VI);
 *  - marcas de lista ("1.", "2)") e multi-dígito sem unidade ("os 3 atos");
 *  - anos isolados (2026) e a pontuação dos intervalos numéricos (3-5);
 *  - código de produto (ISO 27001).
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
const WORD = "dias?|semanas?|meses|mês|horas?|minutos?|anos?|pessoas|clientes|utilizadores|reuniões|reunioes|projetos|equipas|leads|conversões|conversoes|vendas|pontos|NPS|SSI|vagas|candidatos|contratações|contratacoes|quilos|kg|km|GB|TB";

/**
 * Um número citável: número acompanhado de percentagem, moeda, unidade,
 * multiplicador ou sinal explícito.
 *
 * Nota sobre um caso que NÃO está aqui: "número com 4 ou mais dígitos solto"
 * foi considerado e rejeitado como regra. Apanhava "1500", mas apanhava também
 * falsos positivos que tornariam o gate insuportável em uso real — anos
 * ("entre 2024 e 2026") e códigos de produto ("ISO 27001"), frequentes em
 * conteúdo profissional legítimo sem nenhuma métrica. A alternativa era uma
 * lista de exceções que nunca acaba; ficou de fora tudo o que não tem marcador
 * de métrica, e o que se ganha em fidelidade perde-se em cobertura de um caso
 * raro (um número solto, sem unidade nem separador, que o modelo inventasse).
 * Se esse caso importar, a resposta certa é pedir a unidade ao modelo, não
 * adivinhar pelo número de dígitos.
 */
const CITED_NUMBER = new RegExp(
  `(${SIGN})?\\d[\\d.,]*\\s*(?:(?:${SYMBOL_UNIT})|(?:${ALPHA_UNIT}|${SHORT_MULTIPLIER}|${WORD})\\b)` + // 35%, +3 dias, 10M, 500K
  `|(?:${SYMBOL_UNIT})\\s*(${SIGN})?\\d[\\d.,]*` + // €5.000, %12
  `|(?:${ALPHA_UNIT})\\b\\s*(${SIGN})?\\d[\\d.,]*` + // mil 3, x2
  `|(${SIGN})\\s*\\d[\\d.,]*` + // +35, ~12 (sinal explícito)
  `|\\d{1,3}(?:\\.\\d{3})+` + // 1.500 — separador de milhar inequívoco
  `|\\d{1,3}(?:,\\d{3})+`, // 1,500 (variante inglesa do mesmo separador)
  "gi",
);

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

const ESCAPE_RE = /[.*+?^${}()|[\]\\]/g;

function escapeRegExp(text: string): string {
  return text.replace(ESCAPE_RE, "\\$&");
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
export function allowedNumbers(evidence: readonly PromptEvidence[]): string[] {
  const allowed = new Set<string>();
  for (const item of evidence) {
    if (!item.number) continue;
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
  evidence: readonly PromptEvidence[],
): string[] {
  const allowed = allowedNumbers(evidence);
  return extractCitedNumbers(text).filter((cited) => !isCovered(cited, allowed));
}

/** Mensagem do check, reutilizada pelo gate e pelos testes. */
export function unsupportedNumbersMessage(unsupported: readonly string[]): string {
  return `Números sem evidência registada: ${unsupported.join(", ")}. Regista cada número no banco de evidências (com fonte) ou tira-o do texto.`;
}

/**
 * Check de evidência para o `ContentGateResult` (chave estável, registada aqui
 * para o gate e o servidor usarem exatamente o mesmo nome).
 */
export const EVIDENCE_GATE_CHECK_KEY = "evidence_sourced";

/** Ponto de partida para o campo de frases banidas do onboarding. */
export const DEFAULT_BANNED_FRAMINGS: readonly string[] = [
  "guru",
  "hustle",
  "mindset",
  "disruptivo",
  "game changer",
];

export { escapeRegExp };
