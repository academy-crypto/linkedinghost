import { describe, expect, it } from "vitest";
import {
  applyRedactionRules,
  hasSelfReferentialRedaction,
  redactImportedProfile,
} from "./applyRedaction.js";

const rule = { forbiddenTerm: "Banco Atlântico", substituteTerm: "uma instituição financeira", isActive: true };

describe("applyRedactionRules", () => {
  it("substitui o termo proibido independentemente de maiúsculas", () => {
    const out = applyRedactionRules("Liderei no BANCO ATLÂNTICO e no Banco Atlântico.", [rule]);
    expect(out).not.toMatch(/atlântico/i);
    expect(out).toBe("Liderei no uma instituição financeira e no uma instituição financeira.");
  });

  it("ignora regras inativas e termos vazios", () => {
    const text = "Banco Atlântico";
    expect(applyRedactionRules(text, [{ ...rule, isActive: false }])).toBe(text);
    expect(applyRedactionRules(text, [{ forbiddenTerm: "   ", substituteTerm: "x" }])).toBe(text);
  });

  it("trata isActive indefinido como ativa (falhar em aberto seria o lado errado)", () => {
    const out = applyRedactionRules("Banco Atlântico", [
      { forbiddenTerm: "Banco Atlântico", substituteTerm: "[redigido]" },
    ]);
    expect(out).toBe("[redigido]");
  });

  it("não interpreta o termo como expressão regular", () => {
    const out = applyRedactionRules("custo a.b", [{ forbiddenTerm: "a.b", substituteTerm: "X" }]);
    expect(out).toBe("custo X");
    expect(applyRedactionRules("custo axb", [{ forbiddenTerm: "a.b", substituteTerm: "X" }])).toBe("custo axb");
  });

  it("aplica fronteiras Unicode para que siglas curtas não corrompam palavras comuns", () => {
    const out = applyRedactionRules("A minha experiência na XP e em expansão cresceu.", [
      { forbiddenTerm: "XP", substituteTerm: "uma corretora", isActive: true },
    ]);
    expect(out).toBe("A minha experiência na uma corretora e em expansão cresceu.");
  });

  it("deteta regras auto-referenciais onde o substituto contém o termo proibido", () => {
    expect(hasSelfReferentialRedaction("Banco X", "Ex-Banco X")).toBe(true);
    expect(hasSelfReferentialRedaction("Banco X", "Instituição financeira")).toBe(false);
  });
});

describe("redactImportedProfile", () => {
  it("aplica as regras ao headline e ao summary importados e diz quais mudaram", () => {
    const { profile, redactedFields } = redactImportedProfile(
      {
        headline: "Diretor no Banco Atlântico",
        summary: "15 anos no Banco Atlântico a liderar operações.",
        industry: "Banca",
        location: "Luanda",
      },
      [rule],
    );
    expect(profile.headline).not.toMatch(/Atlântico/);
    expect(profile.summary).not.toMatch(/Atlântico/);
    expect(redactedFields).toEqual(["headline", "summary"]);
    // Campos sem ocorrências ficam intactos e fora da lista.
    expect(profile.industry).toBe("Banca");
    expect(profile.location).toBe("Luanda");
  });

  it("sem regras ativas devolve o perfil intacto e nenhuma alteração", () => {
    const input = { headline: "Diretor no Banco Atlântico", summary: "Texto" };
    const { profile, redactedFields } = redactImportedProfile(input, []);
    expect(profile).toEqual(input);
    expect(redactedFields).toEqual([]);
  });
});
