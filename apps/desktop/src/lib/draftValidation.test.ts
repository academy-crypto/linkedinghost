import { describe, expect, it } from "vitest";
import { validateDraft, snippetAround } from "./draftValidation";

describe("validateDraft (RF-1.3)", () => {
  it("devolve clean=true para texto limpo", () => {
    const result = validateDraft("Aprendi a delegar com uma equipa pequena.");
    expect(result.clean).toBe(true);
    expect(result.blockingCount).toBe(0);
  });

  it("marca palavra banida como blocking", () => {
    const result = validateDraft("O processo é robusto e confiável.");
    expect(result.clean).toBe(false);
    expect(result.blockingCount).toBeGreaterThan(0);
  });

  it("marca dm com agradecimento como blocking", () => {
    const result = validateDraft("Grato pela conexão!", "dm");
    expect(result.clean).toBe(false);
    expect(result.blockingCount).toBeGreaterThan(0);
  });

  it("title-case gera aviso não bloqueante", () => {
    const result = validateDraft("Como Liderar Equipas Na Prática", "post");
    expect(result.warningCount).toBeGreaterThan(0);
  });
});

describe("snippetAround (RF-1.3)", () => {
  const text = "Este é um texto de exemplo para testar o snippet.";

  it("devolve o trecho centrado na posição", () => {
    const result = snippetAround(text, 8);
    expect(result).toContain("um texto");
    // posição 8 + raio 24 termina antes do fim do texto → sufixo …
    expect(result.endsWith("…")).toBe(true);
  });

  it("adiciona … quando a posição está longe do início", () => {
    const result = snippetAround(text, 30);
    expect(result.startsWith("…")).toBe(true);
  });

  it("adiciona … quando a posição está longe do fim", () => {
    const result = snippetAround(text, 5, 5);
    expect(result.endsWith("…")).toBe(true);
  });
});