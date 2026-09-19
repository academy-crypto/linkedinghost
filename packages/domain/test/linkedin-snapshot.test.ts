import { describe, expect, it } from "vitest";
import { LinkedInProfileSnapshotSchema } from "@ghost/domain";

const base = {
  sub: "abc123",
  name: "Nome Exemplo",
  source: "linkedin_oidc_userinfo" as const,
  fetchedAt: new Date().toISOString(),
};

/**
 * AUDITORIA 2026-09-19: o `/v2/userinfo` devolve `locale` ora como texto
 * ("en-US"), que é o que a documentação oficial descreve, ora como objecto
 * ({country, language}), que é o que aparece na maioria das respostas reais.
 * O schema só aceitava objecto — e rejeitava o snapshot INTEIRO por causa de um
 * campo decorativo, fazendo a UI dizer "indisponível" para o nome e a foto que
 * tinham chegado sem problema nenhum.
 */
describe("LinkedInProfileSnapshotSchema — locale", () => {
  it("aceita locale como string", () => {
    const parsed = LinkedInProfileSnapshotSchema.safeParse({ ...base, locale: "en-US" });
    expect(parsed.success).toBe(true);
  });

  it("aceita locale como objecto", () => {
    const parsed = LinkedInProfileSnapshotSchema.safeParse({
      ...base,
      locale: { country: "PT", language: "pt" },
    });
    expect(parsed.success).toBe(true);
  });

  it("aceita snapshot sem locale", () => {
    expect(LinkedInProfileSnapshotSchema.safeParse(base).success).toBe(true);
  });

  it("continua a recusar um locale de tipo inesperado", () => {
    expect(LinkedInProfileSnapshotSchema.safeParse({ ...base, locale: 42 }).success).toBe(false);
  });
});
