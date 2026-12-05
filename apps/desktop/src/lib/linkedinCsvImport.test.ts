import { describe, it, expect } from "vitest";
import {
  parseLinkedInExportFile,
  parseLinkedInProfileCsv,
  redactStudioProfileImport,
} from "./linkedinCsvImport";
import { PROFILE_LIMITS } from "./profileMerge";

// Utilitário para criar um File a partir de uma string
function makeFile(content: string, name = "Profile.csv", type = "text/csv"): File {
  return new File([content], name, { type });
}

const VALID_HEADERS =
  "First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary,Industry,Zip Code,Geo Location,Twitter Handles,Websites,Instant Messengers";

const VALID_ROW =
  'Ana,Silva,Maia,"Rua das Flores, 10","1990-05-15","Chief Technology Officer @ Nexus","' +
  "Líder tecnológica com 15 anos de experiência em infraestrutura e cloud." +
  '","Computer Software","1200-999","Lisbon, Portugal","@anasilva","https://ana.dev","Slack: @ana"';

const VALID_CSV = `${VALID_HEADERS}\n${VALID_ROW}`;

describe("parseLinkedInProfileCsv", () => {
  it("faz parse de um CSV válido e mapeia os campos correctos", async () => {
    const file = makeFile(VALID_CSV);
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.headline).toBe("Chief Technology Officer @ Nexus");
    expect(result.summary).toContain("infraestrutura");
    expect(result.industry).toBe("Computer Software");
    expect(result.location).toBe("Lisbon, Portugal");
  });

  it("garante que campos sensíveis NUNCA estão no resultado (Address, Birth Date, Zip Code, Maiden Name)", async () => {
    const file = makeFile(VALID_CSV);
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Os campos sensíveis não existem como chaves no resultado
    expect(result).not.toHaveProperty("address");
    expect(result).not.toHaveProperty("birthDate");
    expect(result).not.toHaveProperty("zipCode");
    expect(result).not.toHaveProperty("maidenName");
    expect(result).not.toHaveProperty("birth_date");
    expect(result).not.toHaveProperty("zip_code");
    expect(result).not.toHaveProperty("maiden_name");
  });

  it("regista campos descartados preenchidos em discardedFields (transparência)", async () => {
    const file = makeFile(VALID_CSV);
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Address, Twitter Handles, Websites, Instant Messengers vieram preenchidos no CSV
    expect(result.discardedFields.length).toBeGreaterThan(0);
  });

  it("aceita CSV com campos em falta (preenche o que existe, ignora o resto)", async () => {
    const minimalCsv = "First Name,Last Name,Headline,Summary,Industry\nBruno,Ferreira,Head of Product,,";
    const file = makeFile(minimalCsv);
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.headline).toBe("Head of Product");
    expect(result.summary).toBe("");
    expect(result.industry).toBe("");
    expect(result.location).toBe(""); // Geo Location não existe no CSV mínimo
  });

  it("rejeita ficheiro .zip com mensagem a instruir a extracção", async () => {
    const file = makeFile("conteúdo", "arquivo.zip", "application/zip");
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/zip/i);
  });

  it("rejeita ficheiro com extensão incorrecta", async () => {
    const file = makeFile("conteúdo", "perfil.xlsx", "application/vnd.ms-excel");
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/formato/i);
  });

  it("rejeita ficheiro que excede 2 MB", async () => {
    const bigContent = "a".repeat(2.1 * 1024 * 1024);
    const file = makeFile(bigContent, "Profile.csv");
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/2 MB/i);
  });

  it("rejeita CSV com headers incorrectos (não é Profile.csv)", async () => {
    const wrongCsv = "Date,Views,Likes\n2026-09-01,1200,45";
    const file = makeFile(wrongCsv);
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/headers/i);
  });

  it("rejeita CSV sem linhas de dados", async () => {
    const file = makeFile(VALID_HEADERS + "\n");
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/dados/i);
  });

  it("trata vírgulas dentro de aspas correctamente", async () => {
    const csvWithCommas =
      "First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary,Industry,Zip Code,Geo Location,Twitter Handles,Websites,Instant Messengers\n" +
      'Carlos,"Neves, Jr.",,,,"Director, Partnerships & Alliances",,Technology,,,,,';
    const file = makeFile(csvWithCommas);
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.headline).toBe("Director, Partnerships & Alliances");
  });
});

/**
 * AUDITORIA 2026-09-19 — o bug do achado 4.
 *
 * O `Summary` do Profile.csv é o texto do About, que num perfil executivo tem
 * quase sempre parágrafos. O LinkedIn exporta-o entre aspas com as quebras de
 * linha lá dentro, como o RFC 4180 manda. O parser anterior fazia
 * `split(/\r?\n/)` ANTES de tokenizar: cortava o About na primeira quebra e
 * empurrava o resto para linhas que passavam a parecer registos novos, o que
 * desalinhava tudo o que vem a seguir ao Summary — Industry, Zip Code e Geo
 * Location ficavam vazios ou trocados.
 */
describe("Profile.csv com Summary multilinha (RFC 4180)", () => {
  const MULTILINE_ROW =
    'Ana,Silva,Maia,"Rua das Flores, 10","1990-05-15","CTO @ Nexus","Primeiro parágrafo do About.\n' +
    "\n" +
    "Segundo parágrafo, com vírgula e tudo.\n" +
    'Terceira linha final.","Computer Software","1200-999","Lisbon, Portugal","@anasilva","https://ana.dev","Slack: @ana"';

  const MULTILINE_CSV = `${VALID_HEADERS}\n${MULTILINE_ROW}`;

  it("preserva o Summary inteiro, incluindo as quebras de linha", async () => {
    const result = await parseLinkedInProfileCsv(makeFile(MULTILINE_CSV));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toContain("Primeiro parágrafo");
    expect(result.summary).toContain("Segundo parágrafo");
    expect(result.summary).toContain("Terceira linha final");
  });

  it("não desalinha as colunas que vêm depois do Summary", async () => {
    const result = await parseLinkedInProfileCsv(makeFile(MULTILINE_CSV));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.industry).toBe("Computer Software");
    expect(result.location).toBe("Lisbon, Portugal");
    expect(result.headline).toBe("CTO @ Nexus");
  });

  it("continua a descartar os campos sensíveis num ficheiro multilinha", async () => {
    const result = await parseLinkedInProfileCsv(makeFile(MULTILINE_CSV));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("Rua das Flores");
    expect(serialized).not.toContain("1990-05-15");
    expect(serialized).not.toContain("1200-999");
    expect(serialized).not.toContain("Maia");
    expect(result.discardedFields).toEqual(
      expect.arrayContaining(["address", "birth date", "zip code", "maiden name"]),
    );
  });

  it("aceita CRLF e BOM sem perder o primeiro header", async () => {
    const csv = "\uFEFF" + `${VALID_HEADERS}\r\n${VALID_ROW}`;
    const result = await parseLinkedInProfileCsv(makeFile(csv));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.headline).toBe("Chief Technology Officer @ Nexus");
  });

  it("P2-7: trunca headline, summary, industry e location contra PROFILE_LIMITS", async () => {
    const longHeadline = "H".repeat((PROFILE_LIMITS.headline ?? 300) + 50);
    const longSummary = "S".repeat((PROFILE_LIMITS.summary ?? 5000) + 120);
    const longIndustry = "I".repeat((PROFILE_LIMITS.industry ?? 200) + 30);
    const longLocation = "L".repeat((PROFILE_LIMITS.location ?? 200) + 40);

    const csv = `${VALID_HEADERS}\nAna,Silva,,,,"${longHeadline}","${longSummary}","${longIndustry}",,"${longLocation}",,,`;
    const result = await parseLinkedInProfileCsv(makeFile(csv));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.headline.length).toBe(PROFILE_LIMITS.headline);
    expect(result.summary.length).toBe(PROFILE_LIMITS.summary);
    expect(result.industry.length).toBe(PROFILE_LIMITS.industry);
    expect(result.location.length).toBe(PROFILE_LIMITS.location);
    expect(result.truncatedFields).toEqual(["headline", "summary", "industry", "location"]);
  });
});

function buildStoredZip(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);

    const local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // stored
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true); // stored
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((acc, c) => acc + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

describe("parseLinkedInExportFile & redactStudioProfileImport", () => {
  it("extrai multi-CSV de arquivo ZIP oficial do LinkedIn, descarta PII e aplica redação NDA", async () => {
    const zipBytes = buildStoredZip([
      {
        name: "LinkedIn/Profile.csv",
        content: `${VALID_HEADERS}\nLuciano,Amós,Silva,"Rua Secreta, 12","1988-01-01","Security Manager na AcmeCorp","Lidero operações na AcmeCorp com 40% de redução de incidentes.","Security","1000","Luanda, Angola",,,`,
      },
      {
        name: "LinkedIn/Positions.csv",
        content: "Company Name,Title,Description,Location,Started On,Finished On\nAcmeCorp,Security Operations Manager,Gestão de risco corporativo na AcmeCorp.,Luanda,Jan 2023,",
      },
      {
        name: "LinkedIn/Education.csv",
        content: "School Name,Start Date,End Date,Notes,Degree Name\nUniversidade Agostinho Neto,2010,2014,Sistemas,Licenciatura",
      },
      {
        name: "LinkedIn/Skills.csv",
        content: "Name\nSegurança Corporativa\nGestão de Crise\nSegurança Corporativa",
      },
      {
        name: "LinkedIn/Certifications.csv",
        content: "Name,Authority,Started On\nISO 31000,PECB,2024",
      },
      {
        name: "LinkedIn/Languages.csv",
        content: "Name,Proficiency\nPortuguês,Nativo\nInglês,Profissional",
      },
      {
        name: "LinkedIn/Projects.csv",
        content: "Title,Description,Started On,Finished On\nPrograma Zero Falhas,Projeto piloto na AcmeCorp,2025,",
      },
    ]);

    const zipArrayBuffer = zipBytes.buffer.slice(
      zipBytes.byteOffset,
      zipBytes.byteOffset + zipBytes.byteLength,
    ) as ArrayBuffer;
    const zipFile = new File([zipArrayBuffer], "Basic_LinkedInDataExport.zip", {
      type: "application/zip",
    });
    const parsed = await parseLinkedInExportFile(zipFile);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.importedFiles).toEqual(
      expect.arrayContaining([
        "Profile.csv",
        "Positions.csv",
        "Education.csv",
        "Skills.csv",
        "Certifications.csv",
        "Languages.csv",
        "Projects.csv",
      ]),
    );
    expect(parsed.counts.experience).toBe(1);
    expect(parsed.counts.education).toBe(1);
    expect(parsed.counts.skills).toBe(2); // deduplicado
    expect(parsed.counts.certifications).toBe(1);
    expect(parsed.counts.languages).toBe(2);
    expect(parsed.counts.projects).toBe(1);
    expect(parsed.discardedFields).toEqual(expect.arrayContaining(["address", "birth date", "maiden name"]));

    const { redacted, redactedSections } = redactStudioProfileImport(parsed, [
      { forbiddenTerm: "AcmeCorp", substituteTerm: "empresa líder do setor", isActive: true },
    ]);
    expect(redacted.headline).not.toContain("AcmeCorp");
    expect(redacted.headline).toContain("empresa líder do setor");
    expect(redacted.experience?.[0]?.company).toBe("empresa líder do setor");
    expect(redacted.projects?.[0]?.description).toContain("empresa líder do setor");
    expect(redactedSections).toEqual(
      expect.arrayContaining(["headline", "summary", "experience", "projects"]),
    );
  });
});
