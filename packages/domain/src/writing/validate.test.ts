import { describe, expect, it } from "vitest";
import { validateWriting } from "./validate.js";

describe("validateWriting — função pura de validação (RF-1.2)", () => {
  it("devolve posição e blocking para palavra banida", () => {
    const violations = validateWriting(
      "O processo é robusto e confiável.",
      "post",
    );
    const v = violations.find((x) => x.message.includes("robusto"));
    expect(v).toBeDefined();
    expect(v!.blocking).toBe(true);
    expect(v!.position).toBe(13); // início de "robusto"
  });

  it("marca transição proibida como blocking", () => {
    const violations = validateWriting(
      "Tentei de tudo. A verdade é que o processo mudou.",
      "post",
    );
    const v = violations.find((x) => x.message.includes("Transição"));
    expect(v).toBeDefined();
    expect(v!.blocking).toBe(true);
  });

  it("devolve lista vazia para texto limpo", () => {
    expect(validateWriting("Aprendi a delegar com uma equipa pequena.", "post")).toEqual([]);
  });

  it("comment não abre com «exatamente isso»", () => {
    const violations = validateWriting(
      "Exatamente isso! Também passei por esse problema.",
      "comment",
    );
    const v = violations.find((x) => x.message.includes("exatamente isso"));
    expect(v).toBeDefined();
    expect(v!.blocking).toBe(true);
  });

  it("dm não abre com «grato pela conexão»", () => {
    const violations = validateWriting(
      "Grato pela conexão! Gostava de partilhar uma ideia contigo.",
      "dm",
    );
    const v = violations.find((x) => x.message.includes("grato pela conexão"));
    expect(v).toBeDefined();
    expect(v!.blocking).toBe(true);
  });

  it("title-case gera aviso não bloqueante", () => {
    const violations = validateWriting(
      "Como Liderar Equipas Na Prática",
      "post",
    );
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.every((v) => v.blocking === false)).toBe(true);
  });
});
