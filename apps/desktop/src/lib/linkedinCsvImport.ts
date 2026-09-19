/**
 * Parser do export oficial de dados do LinkedIn — ficheiro `Profile.csv`.
 *
 * O LinkedIn permite exportar dados em "Definições > Dados e Privacidade >
 * Baixar dados". O ficheiro Profile.csv (no arquivo ZIP) tem as colunas:
 *   First Name, Last Name, Maiden Name, Address, Birth Date, Headline, Summary,
 *   Industry, Zip Code, Geo Location, Twitter Handles, Websites, Instant Messengers
 *
 * MAPEAMENTO:
 *   Headline     → profile.headline
 *   Summary      → profile.summary (campo About)
 *   Industry     → profile.industry
 *   Geo Location → profile.location
 *
 * CAMPOS DESCARTADOS (nunca persistidos, mesmo que venham preenchidos):
 *   Address, Birth Date, Zip Code, Maiden Name, Twitter Handles,
 *   Websites, Instant Messengers
 *
 * ADR-004: sem scraping — este módulo processa apenas ficheiros que o utilizador
 * descarregou voluntariamente do seu próprio dashboard do LinkedIn.
 * O ficheiro é processado em memória e nunca enviado para um servidor;
 * a referência ao File é descartada após o parse (GC automático).
 */

export interface LinkedInCsvImportResult {
  ok: true;
  headline: string;
  summary: string;
  industry: string;
  location: string;
  /** Campos reconhecidos mas descartados intencionalmente (para transparência na UI). */
  discardedFields: string[];
}

export interface LinkedInCsvImportError {
  ok: false;
  error: string;
}

export type LinkedInCsvParseResult = LinkedInCsvImportResult | LinkedInCsvImportError;

/** Tamanho máximo aceite para o ficheiro (2 MB). */
const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024;

/**
 * Headers obrigatórios para reconhecer o ficheiro como Profile.csv.
 * Todos devem estar presentes (insensível a maiúsculas/minúsculas).
 */
const REQUIRED_HEADERS = ["first name", "last name", "headline", "summary", "industry"];

/** Campos sensíveis que são SEMPRE descartados, nunca persistidos. */
const SENSITIVE_FIELDS = ["address", "birth date", "zip code", "maiden name"];

/** Campos não críticos que são descartados por falta de campos de destino. */
const DISCARDED_NON_CRITICAL = ["twitter handles", "websites", "instant messengers"];

const ALL_DISCARDED = [...SENSITIVE_FIELDS, ...DISCARDED_NON_CRITICAL];

/**
 * Lê o texto de um ficheiro de forma assíncrona.
 * Usa `file.text()` quando disponível (Node ≥ 20, Vitest, browsers modernos)
 * e faz fallback para `FileReader` em contextos mais antigos.
 */
async function readFileAsText(file: File): Promise<string> {
  // file.text() é suportado em Node ≥ 20, jsdom e todos os browsers modernos.
  if (typeof file.text === "function") {
    return file.text();
  }
  // Fallback para FileReader (browsers mais antigos que não têm File.text).
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve((e.target?.result as string) ?? "");
    reader.onerror = () => reject(new Error("Não foi possível ler o ficheiro."));
    reader.readAsText(file, "utf-8");
  });
}

/**
 * Parse simples de uma linha CSV (trata aspas e vírgulas dentro de aspas).
 */
function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        // Aspas escapadas dentro de um campo
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Valida e faz parse do Profile.csv do LinkedIn.
 *
 * Valida:
 *  - Tipo de ficheiro (.csv; .zip instrui o utilizador a extrair primeiro)
 *  - Tamanho máximo (2 MB)
 *  - Presença dos headers obrigatórios
 *  - Pelo menos uma linha de dados
 *
 * Mapeia:
 *  - Headline → headline
 *  - Summary → summary
 *  - Industry → industry
 *  - Geo Location → location
 *
 * Descarta sempre sem persistir:
 *  - Address, Birth Date, Zip Code, Maiden Name
 *  - Twitter Handles, Websites, Instant Messengers
 */
export async function parseLinkedInProfileCsv(
  file: File,
): Promise<LinkedInCsvParseResult> {
  // 1. Validação de tipo
  const name = file.name.toLowerCase();
  if (name.endsWith(".zip")) {
    return {
      ok: false,
      error:
        'Ficheiro ZIP detectado. Extrai o ficheiro "Profile.csv" do arquivo ZIP e importa-o directamente.',
    };
  }
  if (!name.endsWith(".csv")) {
    return {
      ok: false,
      error: 'Formato não reconhecido. Importa o ficheiro "Profile.csv" do teu export do LinkedIn.',
    };
  }

  // 2. Validação de tamanho
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      ok: false,
      error: `O ficheiro excede o limite de 2 MB (${(file.size / 1024 / 1024).toFixed(1)} MB). Verifica que é o Profile.csv e não o ficheiro de dados completo.`,
    };
  }

  // 3. Leitura
  let text: string;
  try {
    text = await readFileAsText(file);
  } catch {
    return { ok: false, error: "Não foi possível ler o ficheiro." };
  }

  // 4. Parse das linhas
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return {
      ok: false,
      error: 'O ficheiro não tem dados. Verifica que exportaste o "Profile.csv" correcto do LinkedIn.',
    };
  }

  // 5. Parse e validação dos headers
  const headers = parseCsvLine(lines[0]!).map((h) => h.toLowerCase().replace(/"/g, "").trim());
  const missingRequired = REQUIRED_HEADERS.filter((req) => !headers.includes(req));
  if (missingRequired.length > 0) {
    return {
      ok: false,
      error: `Ficheiro não reconhecido como Profile.csv do LinkedIn. Headers em falta: ${missingRequired.join(", ")}. Garante que exportas o ficheiro em "Definições > Dados e Privacidade > Baixar dados > Perfil".`,
    };
  }

  // 6. Parse da primeira linha de dados (o Profile.csv tem sempre uma linha só)
  const values = parseCsvLine(lines[1]!).map((v) => v.replace(/^"|"$/g, "").trim());

  const get = (headerName: string): string => {
    const idx = headers.indexOf(headerName.toLowerCase());
    return idx >= 0 ? (values[idx] ?? "").trim() : "";
  };

  // 7. Extrair campos mapeados
  const headline = get("headline");
  const summary = get("summary");
  const industry = get("industry");
  const location = get("geo location");

  // 8. Registar campos descartados que vieram preenchidos (para transparência)
  const discardedFields = ALL_DISCARDED.filter((field) => {
    const val = get(field);
    return val.length > 0;
  });

  // Garantia explícita: os campos sensíveis não são incluídos no resultado
  // (não há referência a Address, Birth Date, Zip Code ou Maiden Name no objecto retornado)
  return {
    ok: true,
    headline,
    summary,
    industry,
    location,
    discardedFields,
  };
}
