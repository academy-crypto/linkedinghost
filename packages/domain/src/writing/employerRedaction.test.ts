import { describe, expect, it } from "vitest";
import {
  replaceEmployerReference,
  EMPLOYER_REFERENCE_TEXTS,
} from "./employerRedaction.js";

describe("replaceEmployerReference (RF-2.6)", () => {
  const names = ["Hotel Atlântico"];

  it("substitui o nome do empregador pelo texto do nível 0", () => {
    const { text, replaced } = replaceEmployerReference(
      "Trabalho no Hotel Atlântico há cinco anos.",
      names,
      0,
    );
    expect(text).toContain(EMPLOYER_REFERENCE_TEXTS[0]);
    expect(text).not.toContain("Hotel Atlântico");
    expect(replaced).toEqual(["Hotel Atlântico"]);
  });

  it("substitui o nome do empregador pelo texto do nível 1", () => {
    const { text } = replaceEmployerReference(
      "A gestão no Hotel Atlântico ensinou-me muito.",
      names,
      1,
    );
    expect(text).toContain(EMPLOYER_REFERENCE_TEXTS[1]);
    expect(text).not.toContain("Hotel Atlântico");
  });

  it("substitui o nome do empregador pelo texto do nível 2", () => {
    const { text } = replaceEmployerReference(
      "No Hotel Atlântico lidamos com crises diárias.",
      names,
      2,
    );
    expect(text).toContain(EMPLOYER_REFERENCE_TEXTS[2]);
    expect(text).not.toContain("Hotel Atlântico");
  });

  it("é case-insensitive", () => {
    const { text, replaced } = replaceEmployerReference(
      "O hotel atlântico muda todos os dias.",
      ["Hotel Atlântico"],
      0,
    );
    expect(text).not.toMatch(/atlântico/i);
    expect(replaced).toHaveLength(1);
  });

  it("devolve texto sem nomes inalterado", () => {
    const { text, replaced } = replaceEmployerReference(
      "Gestão de equipas em contexto hoteleiro.",
      ["Hotel Atlântico"],
      0,
    );
    expect(text).toBe("Gestão de equipas em contexto hoteleiro.");
    expect(replaced).toEqual([]);
  });

  it("exporta os três textos de referência", () => {
    expect(EMPLOYER_REFERENCE_TEXTS[0]).toContain("angolano");
    expect(EMPLOYER_REFERENCE_TEXTS[1]).toContain("setor");
    expect(EMPLOYER_REFERENCE_TEXTS[2]).toContain("Luanda");
  });
});