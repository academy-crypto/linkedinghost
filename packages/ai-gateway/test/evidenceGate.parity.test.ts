import { describe, expect, it } from "vitest";
import {
  allowedNumbers as domainAllowedNumbers,
  canonicalNumber as domainCanonicalNumber,
  extractCitedNumbers as domainExtractCitedNumbers,
  findUnsupportedNumbers as domainFindUnsupportedNumbers,
  unsupportedNumbersMessage as domainUnsupportedMessage,
  type PromptEvidence,
} from "@ghost/domain";
import {
  allowedNumbers,
  canonicalNumber,
  extractCitedNumbers,
  findUnsupportedNumbers,
  unsupportedNumbersMessage,
} from "../src/evidenceGate.js";

/**
 * PARIDADE entre as duas implementações do gate de evidência (Fase 2).
 *
 * Porque é que existem duas: a canónica vive no domínio e é a que o gate de
 * conteúdo usa; a deste pacote existe porque a Edge Function corre sob Deno,
 * onde `@ghost/domain` não resolve em runtime (ver o cabeçalho de
 * `src/evidenceGate.ts`).
 *
 * A duplicação é um risco assumido, e este ficheiro é o que o mantém sob
 * controlo: se alguém corrigir um falso positivo num lado e não no outro, o
 * resultado é que o servidor recusa um texto que o gate local aprova — a pior
 * divergência possível, porque o utilizador vê duas verdades diferentes sobre
 * o mesmo rascunho. Enquanto estes testes passarem, os dois concordam.
 */

/**
 * Evidência partilhada. Usa a forma completa (`PromptEvidence`) mesmo só
 * variando `number`: a implementação do pacote aceita um subconjunto
 * (`EvidenceRef`), mas o corpus tem de ser o mesmo objeto para os dois lados —
 * é isso que torna a comparação uma verificação de paridade e não duas
 * verificações de coisas diferentes.
 */
const EVIDENCE: PromptEvidence[] = ["+35%", "1.500", "1,2 M€", "3 semanas", null].map(
  (number) => ({
    claim: "afirmação registada",
    number,
    source: "fonte verificável",
    date: "2026-01-01",
  }),
);

/** Corpus partilhado: tudo o que uma das implementações tem de ver igual. */
const CORPUS = [
  // métricas legítimas
  "Conseguimos +35% de eficiência.",
  "Passei de 3 semanas para 5 dias.",
  "Faturei 1.500€ no primeiro mês.",
  "Foram 1,2 M€ de poupança.",
  "Reduzi ~12% do custo.",
  "Crescemos 12,5% ao ano.",
  "Ganhei 3.000 clientes.",
  "A equipa passou de 4 para 9 pessoas.",
  "Taxa de conversão de 2,75%.",
  "%12 de margem.",
  "€5.000 de receita.",
  "Poupámos 10.000€ no trimestre.",
  "Servimos 25.000 clientes ativos.",
  "Cresceu 50000% desde o início.",
  "Foram 1,5 milhões de impressões.",
  "Levantámos 10M na ronda.",
  "Chegámos a 500K leitores.",
  "Faturámos 2B no acumulado.",
  // não-métricas (falsos positivos a evitar)
  "O D. João VI teve um papel curioso.",
  "1. Primeiro ponto da narrativa.",
  "2) Segundo ponto da narrativa.",
  "Trabalhei nos 3 eixos do modelo.",
  "Entre 2024 e 2026 mudei de função.",
  "Seguimos a norma ISO 27001 sem exceções.",
  "Código postal 12345 em Luanda.",
  "A parede tem 5m de altura.",
  "Medimos 3 Mbps de ligação.",
  "Horas 9-18, todos os dias.",
  "O intervalo 2024-2026 foi decisivo.",
  "Certificação COVID19 no histórico.",
  "",
  "Texto sem qualquer algarismo.",
];

describe("paridade do gate de evidência (domínio ↔ ai-gateway/Deno)", () => {
  it("extractCitedNumbers concorda em todo o corpus", () => {
    for (const text of CORPUS) {
      expect(extractCitedNumbers(text), `texto: ${JSON.stringify(text)}`).toEqual(
        domainExtractCitedNumbers(text),
      );
    }
  });

  it("canonicalNumber concorda nos valores típicos", () => {
    const raws = [
      "1.500",
      "1,500",
      "1.234,56",
      "1,234.56",
      "+35%",
      "12,5%",
      "1,2 M€",
      "1,5 mil",
      "2 milhões",
      "0,5",
      "007",
      "3 semanas",
      "10.000€",
      "25.000 clientes",
      "50000%",
      "1,5 milhões",
      "10M",
      "500K",
      "2B",
    ];
    for (const raw of raws) {
      expect(canonicalNumber(raw), `valor: ${raw}`).toBe(domainCanonicalNumber(raw));
    }
  });

  it("allowedNumbers concorda para a mesma evidência", () => {
    expect(allowedNumbers(EVIDENCE)).toEqual(domainAllowedNumbers(EVIDENCE));
  });

  it("findUnsupportedNumbers concorda em todo o corpus", () => {
    for (const text of CORPUS) {
      expect(findUnsupportedNumbers(text, EVIDENCE), `texto: ${JSON.stringify(text)}`).toEqual(
        domainFindUnsupportedNumbers(text, EVIDENCE),
      );
    }
  });

  it("a mensagem devolvida é literalmente a mesma", () => {
    const unsupported = ["87", "999"];
    expect(unsupportedNumbersMessage(unsupported)).toBe(
      domainUnsupportedMessage(unsupported),
    );
  });

  it("o corpus sem evidências continua a concordar (o caso mais restritivo)", () => {
    for (const text of CORPUS) {
      expect(findUnsupportedNumbers(text, []), `texto: ${JSON.stringify(text)}`).toEqual(
        domainFindUnsupportedNumbers(text, []),
      );
    }
  });
});
