import { describe, it, expect } from "vitest";
import { parseLinkedInProfileCsv } from "./linkedinCsvImport";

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
      'Carlos,"Neves, Jr.",,,,\"Director, Partnerships & Alliances\",,Technology,,,,,';
    const file = makeFile(csvWithCommas);
    const result = await parseLinkedInProfileCsv(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.headline).toBe("Director, Partnerships & Alliances");
  });
});
