import { describe, expect, it } from "vitest";
import { parseSsi } from "./ssi";

describe("parseSsi", () => {
  it("aceita um inteiro válido dentro do range", () => {
    expect(parseSsi("62")).toEqual({ ok: true, value: 62 });
  });

  it("aceita 0 e 100 (limites)", () => {
    expect(parseSsi("0")).toEqual({ ok: true, value: 0 });
    expect(parseSsi("100")).toEqual({ ok: true, value: 100 });
  });

  it("rejeita decimais", () => {
    expect(parseSsi("62.5").ok).toBe(false);
    expect(parseSsi("62,5").ok).toBe(false);
  });

  it("rejeita valores fora do range", () => {
    expect(parseSsi("101").ok).toBe(false);
    expect(parseSsi("-1").ok).toBe(false);
  });

  it("rejeita não-numéricos e vazio", () => {
    expect(parseSsi("abc").ok).toBe(false);
    expect(parseSsi("").ok).toBe(false);
    expect(parseSsi("   ").ok).toBe(false);
  });

  it("ignora espaços à volta", () => {
    expect(parseSsi(" 45 ")).toEqual({ ok: true, value: 45 });
  });
});
