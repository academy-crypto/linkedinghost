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

import type {
  ExperienceItem,
  ProfileCertificationItem,
  ProfileEducationItem,
  ProfileLanguageDetail,
  ProfileProjectItem,
  ProfileRecommendationItem,
  ProfileStudioData,
} from "@ghost/domain";
import { applyRedactionRules, type RedactionRuleLike } from "@ghost/domain";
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

// ---------------------------------------------------------------------------
// Importador Multi-CSV / ZIP Oficial do LinkedIn (client-side, zero scraping)
// ---------------------------------------------------------------------------

const MAX_ZIP_SIZE_BYTES = 25 * 1024 * 1024;

export interface LinkedInZipImportResult {
  ok: true;
  headline?: string;
  summary?: string;
  industry?: string;
  location?: string;
  fullName?: string;
  experience?: ExperienceItem[];
  education?: ProfileEducationItem[];
  skills?: string[];
  certifications?: ProfileCertificationItem[];
  projects?: ProfileProjectItem[];
  recommendations?: ProfileRecommendationItem[];
  languages?: string[];
  languagesDetailed?: ProfileLanguageDetail[];
  importedFiles: string[];
  discardedFields: string[];
  counts: {
    experience: number;
    education: number;
    skills: number;
    certifications: number;
    projects: number;
    recommendations: number;
    languages: number;
  };
}

export type LinkedInExportParseResult = LinkedInZipImportResult | LinkedInCsvImportError;

async function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve((e.target?.result as ArrayBuffer) ?? new ArrayBuffer(0));
    reader.onerror = () => reject(new Error("Não foi possível ler o ficheiro ZIP."));
    reader.readAsArrayBuffer(file);
  });
}

async function inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== "function") {
    throw new Error(
      "Este navegador não suporta descompressão ZIP direta. Extrai os CSVs e importa o Profile.csv.",
    );
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  await writer.write(copy);
  await writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Leitor ZIP minimalista em TypeScript puro (sem dependências externas).
 * Suporta compressão Store (0) e Deflate (8).
 */
export async function extractCsvEntriesFromZip(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const entries = new Map<string, string>();

  // Localizar End of Central Directory (0x06054b50) nos últimos 65 KB
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Arquivo ZIP inválido ou corrompido.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8");

  let cursor = centralDirOffset;
  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const fileNameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const fileNameBytes = bytes.slice(cursor + 46, cursor + 46 + fileNameLen);
    const fullName = decoder.decode(fileNameBytes);
    const baseName = fullName.split("/").pop()?.toLowerCase() ?? "";

    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (!baseName.endsWith(".csv")) continue;
    if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = Math.min(bytes.length, dataStart + compressedSize);
    const rawData = bytes.slice(dataStart, dataEnd);

    if (method === 0) {
      entries.set(baseName, decoder.decode(rawData));
    } else if (method === 8) {
      const inflated = await inflateDeflateRaw(rawData);
      entries.set(baseName, decoder.decode(inflated));
    }
  }

  return entries;
}

function mapCsvRows(text: string): Array<Record<string, string>> {
  const records = parseCsvRecords(text);
  if (records.length < 2) return [];
  const headers = records[0]!.map((h) => h.toLowerCase().trim());
  return records.slice(1).map((row) => {
    const out: Record<string, string> = {};
    headers.forEach((h, i) => {
      out[h] = (row[i] ?? "").trim();
    });
    return out;
  });
}

function parsePositionsRows(rows: Array<Record<string, string>>): ExperienceItem[] {
  return rows
    .filter((r) => (r["title"] || r["company name"]) && (r["started on"] || r["start date"]))
    .slice(0, 15)
    .map((r) => {
      const endDate = r["finished on"] || r["end date"] || "";
      return {
        title: (r["title"] || "Função").slice(0, 200),
        company: (r["company name"] || r["company"] || "Empresa").slice(0, 200),
        location: r["location"] ? r["location"].slice(0, 200) : undefined,
        startDate: (r["started on"] || r["start date"] || "").slice(0, 30),
        endDate: endDate ? endDate.slice(0, 30) : undefined,
        description: r["description"] ? r["description"].slice(0, 5000) : undefined,
        isCurrent: !endDate,
      };
    });
}

function parseEducationRows(rows: Array<Record<string, string>>): ProfileEducationItem[] {
  return rows
    .filter((r) => r["school name"] || r["school"])
    .slice(0, 15)
    .map((r) => ({
      school: (r["school name"] || r["school"] || "").slice(0, 200),
      degree: (r["degree name"] || r["degree"] || "").slice(0, 200) || undefined,
      fieldOfStudy: (r["notes"] || r["activities"] || r["field of study"] || "").slice(0, 200) || undefined,
      startDate: (r["start date"] || "").slice(0, 30) || undefined,
      endDate: (r["end date"] || "").slice(0, 30) || undefined,
      description: (r["notes"] || "").slice(0, 1500) || undefined,
    }));
}

function parseSkillsRows(rows: Array<Record<string, string>>): string[] {
  return Array.from(
    new Set(
      rows
        .map((r) => (r["name"] || r["skill"] || "").trim())
        .filter((s) => s.length > 0)
        .map((s) => s.slice(0, 100)),
    ),
  ).slice(0, 50);
}

function parseCertificationsRows(rows: Array<Record<string, string>>): ProfileCertificationItem[] {
  return rows
    .filter((r) => r["name"] && (r["authority"] || r["issuer"]))
    .slice(0, 30)
    .map((r) => ({
      name: r["name"]!.slice(0, 200),
      issuer: (r["authority"] || r["issuer"] || "").slice(0, 200),
      issueDate: (r["started on"] || r["issue date"] || "").slice(0, 30) || undefined,
      credentialUrl: (r["url"] || r["license number"] || "").slice(0, 1000) || undefined,
    }));
}

function parseLanguagesRows(rows: Array<Record<string, string>>): ProfileLanguageDetail[] {
  return rows
    .filter((r) => r["name"] || r["language"])
    .slice(0, 15)
    .map((r) => ({
      name: (r["name"] || r["language"] || "").slice(0, 80),
      proficiency: (r["proficiency"] || "Profissional").slice(0, 100),
    }));
}

function parseProjectsRows(rows: Array<Record<string, string>>): ProfileProjectItem[] {
  return rows
    .filter((r) => r["title"] || r["name"])
    .slice(0, 20)
    .map((r) => ({
      name: (r["title"] || r["name"] || "").slice(0, 200),
      description: (r["description"] || "").slice(0, 2000) || undefined,
      url: (r["url"] || "").slice(0, 1000) || undefined,
      startDate: (r["started on"] || r["start date"] || "").slice(0, 30) || undefined,
      endDate: (r["finished on"] || r["end date"] || "").slice(0, 30) || undefined,
    }));
}

function parseRecommendationsRows(
  rows: Array<Record<string, string>>,
  direction: "received" | "given",
): ProfileRecommendationItem[] {
  return rows
    .filter((r) => r["text"] && (r["first name"] || r["last name"] || r["author"]))
    .slice(0, 10)
    .map((r) => {
      const fullName = [r["first name"], r["last name"]].filter(Boolean).join(" ").trim();
      return {
        authorName: (fullName || r["author"] || "Contacto LinkedIn").slice(0, 200),
        authorHeadline: (r["job title"] || r["company"] || "").slice(0, 240) || undefined,
        relationship: (r["status"] || "").slice(0, 200) || undefined,
        direction,
        text: r["text"]!.slice(0, 3000),
      };
    });
}

/**
 * Importador unificado do export oficial do LinkedIn (.csv individual ou .zip completo).
 * Processa tudo localmente em memória (zero rede / zero scraping) e descarta
 * campos PII sensíveis (Address, Birth Date, Zip Code, Maiden Name).
 */
export async function parseLinkedInExportFile(
  file: File,
): Promise<LinkedInExportParseResult> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith(".csv")) {
    const csvRes = await parseLinkedInProfileCsv(file);
    if (!csvRes.ok) return csvRes;
    return {
      ok: true,
      headline: csvRes.headline,
      summary: csvRes.summary,
      industry: csvRes.industry,
      location: csvRes.location,
      importedFiles: ["Profile.csv"],
      discardedFields: csvRes.discardedFields,
      counts: {
        experience: 0,
        education: 0,
        skills: 0,
        certifications: 0,
        projects: 0,
        recommendations: 0,
        languages: 0,
      },
    };
  }

  if (!lowerName.endsWith(".zip")) {
    return {
      ok: false,
      error: 'Formato não reconhecido. Importa o arquivo ".zip" oficial do LinkedIn ou o ficheiro "Profile.csv".',
    };
  }

  if (file.size > MAX_ZIP_SIZE_BYTES) {
    return {
      ok: false,
      error: `O arquivo ZIP excede o limite de 25 MB (${(file.size / 1024 / 1024).toFixed(1)} MB).`,
    };
  }

  let entries: Map<string, string>;
  try {
    const buffer = await readFileAsArrayBuffer(file);
    entries = await extractCsvEntriesFromZip(buffer);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Não foi possível ler o arquivo ZIP.",
    };
  }

  if (entries.size === 0) {
    return {
      ok: false,
      error: "O arquivo ZIP não contém ficheiros CSV reconhecidos do LinkedIn.",
    };
  }

  const importedFiles: string[] = [];
  const discardedFields = new Set<string>();
  const result: LinkedInZipImportResult = {
    ok: true,
    importedFiles,
    discardedFields: [],
    counts: {
      experience: 0,
      education: 0,
      skills: 0,
      certifications: 0,
      projects: 0,
      recommendations: 0,
      languages: 0,
    },
  };

  const profileCsv = entries.get("profile.csv");
  if (profileCsv) {
    const rows = mapCsvRows(profileCsv);
    const first = rows[0];
    if (first) {
      importedFiles.push("Profile.csv");
      const fullName = [first["first name"], first["last name"]].filter(Boolean).join(" ").trim();
      if (fullName) result.fullName = fullName.slice(0, 200);
      if (first["headline"]) result.headline = first["headline"].slice(0, PROFILE_LIMITS.headline ?? 300);
      if (first["summary"]) result.summary = first["summary"].slice(0, PROFILE_LIMITS.summary ?? 5000);
      if (first["industry"]) result.industry = first["industry"].slice(0, PROFILE_LIMITS.industry ?? 200);
      if (first["geo location"]) result.location = first["geo location"].slice(0, PROFILE_LIMITS.location ?? 200);
      for (const field of ALL_DISCARDED) {
        if (first[field]) discardedFields.add(field);
      }
    }
  }

  const positionsCsv = entries.get("positions.csv");
  if (positionsCsv) {
    const experience = parsePositionsRows(mapCsvRows(positionsCsv));
    if (experience.length > 0) {
      importedFiles.push("Positions.csv");
      result.experience = experience;
      result.counts.experience = experience.length;
    }
  }

  const educationCsv = entries.get("education.csv");
  if (educationCsv) {
    const education = parseEducationRows(mapCsvRows(educationCsv));
    if (education.length > 0) {
      importedFiles.push("Education.csv");
      result.education = education;
      result.counts.education = education.length;
    }
  }

  const skillsCsv = entries.get("skills.csv");
  if (skillsCsv) {
    const skills = parseSkillsRows(mapCsvRows(skillsCsv));
    if (skills.length > 0) {
      importedFiles.push("Skills.csv");
      result.skills = skills;
      result.counts.skills = skills.length;
    }
  }

  const certsCsv = entries.get("certifications.csv");
  if (certsCsv) {
    const certifications = parseCertificationsRows(mapCsvRows(certsCsv));
    if (certifications.length > 0) {
      importedFiles.push("Certifications.csv");
      result.certifications = certifications;
      result.counts.certifications = certifications.length;
    }
  }

  const langsCsv = entries.get("languages.csv");
  if (langsCsv) {
    const languagesDetailed = parseLanguagesRows(mapCsvRows(langsCsv));
    if (languagesDetailed.length > 0) {
      importedFiles.push("Languages.csv");
      result.languagesDetailed = languagesDetailed;
      result.languages = languagesDetailed.map((l) => l.name);
      result.counts.languages = languagesDetailed.length;
    }
  }

  const projectsCsv = entries.get("projects.csv");
  if (projectsCsv) {
    const projects = parseProjectsRows(mapCsvRows(projectsCsv));
    if (projects.length > 0) {
      importedFiles.push("Projects.csv");
      result.projects = projects;
      result.counts.projects = projects.length;
    }
  }

  const recReceivedCsv = entries.get("recommendations_received.csv");
  const recGivenCsv = entries.get("recommendations_given.csv");
  const recommendations: ProfileRecommendationItem[] = [];
  if (recReceivedCsv) {
    const parsed = parseRecommendationsRows(mapCsvRows(recReceivedCsv), "received");
    if (parsed.length > 0) {
      importedFiles.push("Recommendations_Received.csv");
      recommendations.push(...parsed);
    }
  }
  if (recGivenCsv) {
    const parsed = parseRecommendationsRows(mapCsvRows(recGivenCsv), "given");
    if (parsed.length > 0) {
      importedFiles.push("Recommendations_Given.csv");
      recommendations.push(...parsed);
    }
  }
  if (recommendations.length > 0) {
    result.recommendations = recommendations;
    result.counts.recommendations = recommendations.length;
  }

  if (importedFiles.length === 0) {
    return {
      ok: false,
      error: "Nenhum dado de perfil aproveitável encontrado no ZIP do LinkedIn.",
    };
  }

  result.discardedFields = Array.from(discardedFields);
  return result;
}

/**
 * Aplica as regras de redação NDA ativas em todas as secções importadas do
 * Estúdio antes da persistência na cloud.
 */
export function redactStudioProfileImport(
  imported: LinkedInZipImportResult,
  rules: RedactionRuleLike[],
): { redacted: LinkedInZipImportResult; redactedSections: string[] } {
  const redactedSections: string[] = [];
  const redactOpt = (value: string | undefined, section: string): string | undefined => {
    if (!value) return value;
    const next = applyRedactionRules(value, rules);
    if (next !== value && !redactedSections.includes(section)) {
      redactedSections.push(section);
    }
    return next;
  };

  const experience = imported.experience?.map((item) => ({
    ...item,
    title: redactOpt(item.title, "experience") ?? item.title,
    company: redactOpt(item.company, "experience") ?? item.company,
    description: redactOpt(item.description, "experience"),
  }));

  const education = imported.education?.map((item) => ({
    ...item,
    school: redactOpt(item.school, "education") ?? item.school,
    description: redactOpt(item.description, "education"),
  }));

  const certifications = imported.certifications?.map((item) => ({
    ...item,
    name: redactOpt(item.name, "certifications") ?? item.name,
    issuer: redactOpt(item.issuer, "certifications") ?? item.issuer,
  }));

  const projects = imported.projects?.map((item) => ({
    ...item,
    name: redactOpt(item.name, "projects") ?? item.name,
    description: redactOpt(item.description, "projects"),
  }));

  const recommendations = imported.recommendations?.map((item) => ({
    ...item,
    text: redactOpt(item.text, "recommendations") ?? item.text,
  }));

  const studioPatch: ProfileStudioData = {
    ...(education ? { education } : {}),
    ...(certifications ? { certifications } : {}),
    ...(projects ? { projects } : {}),
    ...(recommendations ? { recommendations } : {}),
    ...(imported.languagesDetailed ? { languagesDetailed: imported.languagesDetailed } : {}),
  };
  void studioPatch;

  return {
    redacted: {
      ...imported,
      headline: redactOpt(imported.headline, "headline"),
      summary: redactOpt(imported.summary, "summary"),
      industry: redactOpt(imported.industry, "industry"),
      location: redactOpt(imported.location, "location"),
      experience,
      education,
      certifications,
      projects,
      recommendations,
    },
    redactedSections,
  };
}
