import { describe, expect, it } from "vitest";
import {
  aboutVariables,
  extractHashtags,
  hashtagsVariables,
  headlineVariables,
  splitLines,
} from "./generateArchitect";

describe("generateArchitect — variáveis de prompt (The Architect)", () => {
  it("headlineVariables monta o mapa de variáveis esperado", () => {
    const vars = headlineVariables({ niche: "Growth Marketing", result: "Dobrar MRR", fullName: "João", currentRole: "Head of Growth" });
    expect(vars.niche).toBe("Growth Marketing");
    expect(vars.result).toBe("Dobrar MRR");
    expect(vars.fullName).toBe("João");
    expect(vars.currentRole).toBe("Head of Growth");
  });

  it("headlineVariables tolera campos omissos", () => {
    const vars = headlineVariables({ niche: "X", result: "Y" });
    expect(vars.fullName).toBe("");
    expect(vars.currentRole).toBe("");
  });

  it("aboutVariables monta o mapa de variáveis esperado", () => {
    const vars = aboutVariables({ problem: "P", solution: "S", fullName: "Ana" });
    expect(vars.problem).toBe("P");
    expect(vars.solution).toBe("S");
    expect(vars.fullName).toBe("Ana");
  });

  it("hashtagsVariables junta keywords com vírgula", () => {
    const vars = hashtagsVariables({ topic: "IA", niche: "Tech", keywords: ["ia", "produto"] });
    expect(vars.topic).toBe("IA");
    expect(vars.niche).toBe("Tech");
    expect(vars.keywords).toBe("ia, produto");
  });
});

describe("generateArchitect — parsing da resposta", () => {
  it("splitLines divide a resposta em linhas limpas", () => {
    const lines = splitLines("  1. Primeira  \n\n2. Segunda\n   \n3. Terceira");
    expect(lines).toEqual(["1. Primeira", "2. Segunda", "3. Terceira"]);
  });

  it("extractHashtags extrai e deduplica hashtags", () => {
    const tags = extractHashtags("#marketing #b2b #marketing \n usa também #ptBR");
    expect(tags).toEqual(["#marketing", "#b2b", "#ptBR"]);
  });

  it("extractHashtags devolve [] quando não há hashtags", () => {
    expect(extractHashtags("sem hashtags aqui")).toEqual([]);
  });
});
