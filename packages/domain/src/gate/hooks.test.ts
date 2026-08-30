import { describe, expect, it } from "vitest";
import {
  HOOK_STRUCTURES,
  detectHookStructure,
  hasValidHook,
} from "./hooks.js";

describe("hooks — 5 estruturas (RF-2.1)", () => {
  it("HOOK_STRUCTURES tem 5 categorias, incluindo polarizing_statement", () => {
    expect(HOOK_STRUCTURES).toHaveLength(5);
    expect(HOOK_STRUCTURES).toContain("polarizing_statement");
    expect(HOOK_STRUCTURES).toContain("story_open");
  });

  it("detecta polarizing_statement com «a maioria ainda»", () => {
    expect(
      detectHookStructure("A maioria ainda acha que liderança se aprende na escola."),
    ).toBe("polarizing_statement");
  });

  it("detecta polarizing_statement com «muitos acreditam»", () => {
    expect(
      detectHookStructure("Muitos acreditam que só o talento explica o crescimento."),
    ).toBe("polarizing_statement");
  });

  it("detecta polarizing_statement com «não é sobre»", () => {
    expect(
      detectHookStructure("Não é sobre trabalhar mais: é sobre escolher o que cortar."),
    ).toBe("polarizing_statement");
  });

  it("hasValidHook aceita polarizing_statement", () => {
    expect(hasValidHook("A maioria dos gestores ainda ignora o dado que importa.")).toBe(
      true,
    );
  });
});
