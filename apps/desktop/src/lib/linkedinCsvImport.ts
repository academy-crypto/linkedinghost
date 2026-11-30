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

import { PROFILE_LIMITS } from "./profileMerge";

export type TruncatedProfileField = "headline" | "summary" | "industry" | "location";

export interface LinkedInCsvImportResult {
  ok: true;
  headline: string;
  summary: string;
  industry: string;
  location: string;
  /** Campos reconhecidos mas descartados intencionalmente (para transparência na UI). */
  discardedFields: string[];
  /** Campos truncados para respeitar `PROFILE_LIMITS` (ProfileSchema). */
  truncatedFields?: TruncatedProfileField[];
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
 * Tokeniza um CSV inteiro em registos.
 *
 * AUDITORIA 2026-09-19 — porque é que isto deixou de ser "uma linha de cada
 * vez". O campo `Summary` do Profile.csv é o texto do About, que é multilinha:
 * o LinkedIn exporta-o entre aspas com as quebras de linha lá dentro, como o
 * RFC 4180 manda. O parser anterior fazia `split(/\r?\n/)` ANTES de tokenizar,
 * portanto cortava o About na primeira quebra e, pior, empurrava o resto do
 * texto para linhas que passavam a parecer registos novos — as colunas a
 * seguir ao Summary (Industry, Zip Code, Geo Location) ficavam desalinhadas ou
 * vazias. Num perfil executivo, que é exactamente o público deste produto, o
 * About tem quase sempre parágrafos.
 *
 * A varredura é de caracteres: a quebra de linha só termina um registo quando
 * estamos fora de aspas.
 */
export function parseCsvRecords(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;

  // BOM do Excel/LinkedIn: se ficar, o primeiro header deixa de ser reconhecido.
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  const endField = () => {
    record.push(field.trim());
    field = "";
  };
  const endRecord = () => {
    endField();
    // Ignora registos totalmente vazios (linhas em branco no fim do ficheiro).
    if (record.some((v) => v.length > 0)) records.push(record);
    record = [];
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"'; // aspas escapadas
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      endField();
    } else if (ch === "\r") {
      // CRLF: o \n seguinte fecha o registo; um \r solitário também fecha.
      if (input[i + 1] === "\n") i++;
      endRecord();
    } else if (ch === "\n") {
      endRecord();
    } else {
      field += ch;
    }
  }

  // Último registo, quando o ficheiro não acaba em quebra de linha.
  if (field.length > 0 || record.length > 0) endRecord();

  return records;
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

  // 4. Tokenização do ficheiro inteiro (respeita aspas e quebras de linha dentro delas)
  const records = parseCsvRecords(text);
  if (records.length < 2) {
    return {
      ok: false,
      error: 'O ficheiro não tem dados. Verifica que exportaste o "Profile.csv" correcto do LinkedIn.',
    };
  }

  // 5. Validação dos headers. O LinkedIn não garante a ordem das colunas, por
  //    isso tudo o que se segue é procurado pelo NOME do header, nunca por índice.
  const headers = records[0]!.map((h) => h.toLowerCase().trim());
  const missingRequired = REQUIRED_HEADERS.filter((req) => !headers.includes(req));
  if (missingRequired.length > 0) {
    return {
      ok: false,
      error: `Ficheiro não reconhecido como Profile.csv do LinkedIn. Headers em falta: ${missingRequired.join(", ")}. Garante que exportas o ficheiro em "Definições > Dados e Privacidade > Baixar dados > Perfil".`,
    };
  }

  // 6. Primeiro registo de dados (o Profile.csv tem sempre uma linha só)
  const values = records[1]!;

  const get = (headerName: string): string => {
    const idx = headers.indexOf(headerName.toLowerCase());
    return idx >= 0 ? (values[idx] ?? "").trim() : "";
  };

  // 7. Extrair e validar/truncar campos mapeados contra PROFILE_LIMITS (ProfileSchema)
  const clampField = (
    raw: string,
    limit: number | undefined,
  ): { value: string; truncated: boolean } => {
    if (!limit || raw.length <= limit) {
      return { value: raw, truncated: false };
    }
    return { value: raw.slice(0, limit).trimEnd(), truncated: true };
  };

  const headlineClamped = clampField(get("headline"), PROFILE_LIMITS.headline);
  const summaryClamped = clampField(get("summary"), PROFILE_LIMITS.summary);
  const industryClamped = clampField(get("industry"), PROFILE_LIMITS.industry);
  const locationClamped = clampField(get("geo location"), PROFILE_LIMITS.location);

  const truncatedFields: TruncatedProfileField[] = [];
  if (headlineClamped.truncated) truncatedFields.push("headline");
  if (summaryClamped.truncated) truncatedFields.push("summary");
  if (industryClamped.truncated) truncatedFields.push("industry");
  if (locationClamped.truncated) truncatedFields.push("location");

  // 8. Registar campos descartados que vieram preenchidos (para transparência)
  const discardedFields = ALL_DISCARDED.filter((field) => {
    const val = get(field);
    return val.length > 0;
  });

  // Garantia explícita: os campos sensíveis não são incluídos no resultado
  // (não há referência a Address, Birth Date, Zip Code ou Maiden Name no objecto retornado)
  return {
    ok: true,
    headline: headlineClamped.value,
    summary: summaryClamped.value,
    industry: industryClamped.value,
    location: locationClamped.value,
    discardedFields,
    ...(truncatedFields.length > 0 ? { truncatedFields } : {}),
  };
}
