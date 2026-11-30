import { describe, expect, it } from "vitest";
import {
  canonicalNumber,
  extractCitedNumbers,
  findUnsupportedNumbers,
  type PromptEvidence,
} from "@ghost/domain";

/**
 * P1-4 — a regra de "não-métrica" (5+ dígitos sem separador nem unidade) tem de
 * olhar para o token BRUTO e não para a forma canónica. Antes, `canonicalNumber`
 * removia separadores/multiplicava `mil`/`milhões` primeiro e qualquer métrica
 * com 5+ dígitos canónicos ("10.000€", "25.000 clientes", "1,5 milhões") era
 * descartada como se fosse um código de norma — bypass total do Evidence Gate.
 */

function evidence(...numbers: Array<string | null>): PromptEvidence[] {
  return numbers.map((number) => ({
    claim: "afirmação registada",
    number,
    source: "fonte verificável",
    date: "2026-01-01",
  }));
}

describe("P1-4 — métricas de 5+ dígitos canónicos são detetadas", () => {
  it.each([
    ["Poupámos 10.000€ por ano.", "10000"],
    ["Servimos 25.000 clientes em 2025.", "25000"],
    ["Cresceu 50000% desde o lançamento.", "50000"],
    ["Foram 1,5 milhões de visualizações.", "1500000"],
    ["Levantámos 10M para a expansão.", "10000000"],
    ["Chegámos a 500K seguidores.", "500000"],
    ["Faturámos 2B no total.", "2000000000"],
    ["Gerou 1,2 M€ de poupança.", "1200000"],
    ["Passámos de 3.500 para 12.500 utilizadores.", "12500"],
  ])("%s → %s", (text, expected) => {
    expect(extractCitedNumbers(text)).toContain(expected);
  });

  it("o gate recusa as métricas grandes sem evidência registada", () => {
    expect(findUnsupportedNumbers("Poupámos 10.000€ por ano.", [])).toEqual(["10000"]);
    expect(findUnsupportedNumbers("Cresceu 50000% desde o lançamento.", [])).toEqual(["50000"]);
    expect(findUnsupportedNumbers("Foram 1,5 milhões de visualizações.", [])).toEqual(["1500000"]);
    expect(findUnsupportedNumbers("Levantámos 10M para a expansão.", evidence("+35%"))).toEqual([
      "10000000",
    ]);
  });

  it("aceita a métrica grande quando existe evidência equivalente (formas diferentes)", () => {
    // "1,5 milhões" no texto e "1.500.000" na evidência são o mesmo valor.
    expect(
      findUnsupportedNumbers("Foram 1,5 milhões de visualizações.", evidence("1.500.000")),
    ).toEqual([]);
    expect(findUnsupportedNumbers("Poupámos 10.000€ por ano.", evidence("10.000 €"))).toEqual([]);
    expect(findUnsupportedNumbers("Levantámos 10M para a expansão.", evidence("10 milhões"))).toEqual(
      [],
    );
    expect(findUnsupportedNumbers("Chegámos a 500K seguidores.", evidence("500 mil"))).toEqual([]);
    expect(findUnsupportedNumbers("Gerou 1,2 M€ de poupança.", evidence("1,2 M€"))).toEqual([]);
  });

  it("canonicalNumber aplica multiplicadores abreviados", () => {
    expect(canonicalNumber("10M")).toBe("10000000");
    expect(canonicalNumber("500K")).toBe("500000");
    expect(canonicalNumber("500k")).toBe("500000");
    expect(canonicalNumber("2B")).toBe("2000000000");
    expect(canonicalNumber("1,5 milhões")).toBe("1500000");
    expect(canonicalNumber("1,2 M€")).toBe("1200000");
    expect(canonicalNumber("10.000€")).toBe("10000");
  });
});

describe("P1-4 — não-métricas continuam fora do gate (sem falsos positivos)", () => {
  it("inteiros de 5+ dígitos soltos (códigos, CPs) não são métricas", () => {
    expect(extractCitedNumbers("Código postal 12345 em Luanda.")).toEqual([]);
    expect(extractCitedNumbers("A norma 27001 exige auditoria.")).toEqual([]);
    expect(extractCitedNumbers("Processo 100000 arquivado.")).toEqual([]);
  });

  it("anos e intervalos continuam a ser ignorados", () => {
    expect(extractCitedNumbers("Entre 2024 e 2026 mudei de função.")).toEqual([]);
    expect(extractCitedNumbers("O intervalo 2024-2026 foi decisivo.")).toEqual([]);
  });

  it("sufixos minúsculos ambíguos (5m, 3 b) não são multiplicadores", () => {
    expect(extractCitedNumbers("A parede tem 5m de altura.")).toEqual([]);
    expect(extractCitedNumbers("Opção 3 b da lista.")).toEqual([]);
  });

  it("palavras que apenas começam por M/B/K não são multiplicadores", () => {
    expect(extractCitedNumbers("Passaram 5 meses desde então.")).toEqual(["5"]);
    expect(extractCitedNumbers("Medimos 3 Mbps de ligação.")).toEqual([]);
    expect(extractCitedNumbers("Fluxo B2B com 4 etapas.")).toEqual([]);
  });

  it("códigos colados a letras continuam excluídos", () => {
    expect(extractCitedNumbers("Certificação ISO27001 concluída.")).toEqual([]);
  });
});
