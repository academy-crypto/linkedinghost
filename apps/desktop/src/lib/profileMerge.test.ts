/**
 * profileMerge — regras de construção e merge do `Profile`.
 *
 * A regra de proveniência é o ponto onde este plano parte mais facilmente: se
 * uma edição manual apagasse o rasto de um import do Profile.csv, o badge
 * "✓ Importado do LinkedIn" desapareceria do Architect logo após o utilizador
 * corrigir uma vírgula — e com ele a informação de que aquele texto era
 * export oficial. Os três casos base do plano estão aqui cobertos: sem perfil
 * prévio, perfil vindo de CSV, perfil já manual.
 */
import { describe, expect, it } from "vitest";
import type { Profile } from "@ghost/domain";
import {
  PROFILE_LIMITS,
  applyProfilePatch,
  emptyProfileFor,
  mergeProfileProvenance,
} from "./profileMerge";

const NOW = "2026-09-20T12:00:00.000Z";
const WS = { id: "00000000-0000-4000-8000-000000000001", name: "Teresa Costa" };

function csvProfile(over: Partial<Profile> = {}): Profile {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    workspaceId: WS.id,
    fullName: "Teresa Costa",
    headline: "Headline importada",
    summary: "About importado do export do LinkedIn",
    industry: "Computer Software",
    location: "Lisbon, Portugal",
    experience: [],
    skills: [],
    languages: [],
    profileDataSource: "csv_import",
    profileImportedAt: "2026-09-01T09:00:00.000Z",
    createdAt: "2026-09-01T09:00:00.000Z",
    updatedAt: "2026-09-01T09:00:00.000Z",
    ...over,
  };
}

function manualProfile(over: Partial<Profile> = {}): Profile {
  return csvProfile({
    id: "22222222-2222-4222-8222-222222222222",
    headline: "Headline escrita à mão",
    summary: "About escrito à mão",
    profileDataSource: "manual",
    profileImportedAt: undefined,
    ...over,
  });
}

describe("mergeProfileProvenance — regra de proveniência", () => {
  it("sem perfil prévio + edição manual → 'manual'", () => {
    expect(mergeProfileProvenance(null, "manual", NOW)).toEqual({
      profileDataSource: "manual",
    });
  });

  it("perfil vindo de CSV + edição manual → MANTÉM csv_import e o timestamp do import", () => {
    const current = csvProfile();

    const out = mergeProfileProvenance(current, "manual", NOW);

    expect(out).toEqual({
      profileDataSource: "csv_import",
      profileImportedAt: "2026-09-01T09:00:00.000Z",
      rawImportedAt: undefined,
    });
  });

  it("perfil já manual + edição manual → continua 'manual'", () => {
    expect(mergeProfileProvenance(manualProfile(), "manual", NOW)).toEqual({
      profileDataSource: "manual",
    });
  });

  it("perfil manual + novo import CSV → vira csv_import com timestamp novo", () => {
    const out = mergeProfileProvenance(manualProfile(), "csv_import", NOW);

    expect(out.profileDataSource).toBe("csv_import");
    expect(out.profileImportedAt).toBe(NOW);
  });

  it("perfil de CSV + re-import CSV → atualiza o timestamp do import", () => {
    const out = mergeProfileProvenance(csvProfile(), "csv_import", NOW);

    expect(out.profileDataSource).toBe("csv_import");
    expect(out.profileImportedAt).toBe(NOW);
  });

  it("preserva rawImportedAt existente num re-import", () => {
    const current = csvProfile({ rawImportedAt: "2026-08-01T00:00:00.000Z" });

    expect(mergeProfileProvenance(current, "csv_import", NOW).rawImportedAt).toBe(
      "2026-08-01T00:00:00.000Z",
    );
  });
});

describe("emptyProfileFor — perfil base", () => {
  it("preenche a identidade da sessão e deixa os campos editoriais vazios", () => {
    const base = emptyProfileFor(WS, { fullName: "  Teresa Costa  ", photoUrl: "https://x.com/f.jpg" }, NOW);

    expect(base.fullName).toBe("Teresa Costa");
    expect(base.photoUrl).toBe("https://x.com/f.jpg");
    expect(base.workspaceId).toBe(WS.id);
    expect(base.headline).toBe("");
    expect(base.summary).toBe("");
    expect(base.experience).toEqual([]);
    expect(base.skills).toEqual([]);
    expect(base.languages).toEqual([]);
    expect(base.createdAt).toBe(NOW);
    expect(base.updatedAt).toBe(NOW);
  });

  it("sem identidade de sessão, cai no nome do workspace", () => {
    expect(emptyProfileFor(WS, {}, NOW).fullName).toBe("Teresa Costa");
  });

  it("gera um id novo por perfil base (o onboarding precisa do seu)", () => {
    const a = emptyProfileFor(WS, {}, NOW);
    const b = emptyProfileFor(WS, {}, NOW);

    expect(a.id).not.toBe(b.id);
  });
});

describe("applyProfilePatch — merge sem apagar o que não tocou", () => {
  it("num perfil inexistente, parte do base e aplica o patch", () => {
    const base = emptyProfileFor(WS, { fullName: "Teresa Costa" }, NOW);

    const out = applyProfilePatch(null, base, { headline: "Nova headline" }, "manual", NOW);

    expect(out.headline).toBe("Nova headline");
    expect(out.fullName).toBe("Teresa Costa");
    expect(out.workspaceId).toBe(WS.id);
    expect(out.profileDataSource).toBe("manual");
  });

  it("num perfil existente, preserva a identidade e os campos não editados", () => {
    const current = csvProfile({ photoUrl: "https://x.com/f.jpg", skills: ["B2B", "Growth"] });

    const out = applyProfilePatch(current, emptyProfileFor(WS, {}), { headline: "Corrigida" }, "manual", NOW);

    expect(out.headline).toBe("Corrigida");
    expect(out.summary).toBe("About importado do export do LinkedIn");
    expect(out.photoUrl).toBe("https://x.com/f.jpg");
    expect(out.skills).toEqual(["B2B", "Growth"]);
    expect(out.id).toBe(current.id);
    expect(out.createdAt).toBe(current.createdAt);
  });

  it("guardar só a headline não apaga a proveniência de um import", () => {
    const current = csvProfile();

    const out = applyProfilePatch(current, emptyProfileFor(WS, {}), { headline: "Headline da IA" }, "manual", NOW);

    expect(out.profileDataSource).toBe("csv_import");
    expect(out.profileImportedAt).toBe("2026-09-01T09:00:00.000Z");
  });

  it("atualiza updatedAt em qualquer gravação", () => {
    const current = manualProfile();

    const out = applyProfilePatch(current, emptyProfileFor(WS, {}), { skills: ["A"] }, "manual", NOW);

    expect(out.updatedAt).toBe(NOW);
  });

  it("listas no patch substituem as listas (o formulário envia a lista inteira)", () => {
    const current = csvProfile({ skills: ["Velha"], languages: ["PT"] });

    const out = applyProfilePatch(
      current,
      emptyProfileFor(WS, {}),
      { skills: ["Nova 1", "Nova 2"] },
      "manual",
      NOW,
    );

    expect(out.skills).toEqual(["Nova 1", "Nova 2"]);
    // Quem o patch não toca, mantém-se.
    expect(out.languages).toEqual(["PT"]);
  });
});

describe("PROFILE_LIMITS — derivados do schema, não hardcoded", () => {
  it("os limites do schema estão todos preenchidos", () => {
    // Se algum dia um campo do schema deixar de ter .max(), isto falha aqui em
    // vez de silenciosamente gerar um input sem limite.
    expect(PROFILE_LIMITS.headline).toBe(300);
    expect(PROFILE_LIMITS.summary).toBe(5000);
    expect(PROFILE_LIMITS.industry).toBe(200);
    expect(PROFILE_LIMITS.location).toBe(200);
    expect(PROFILE_LIMITS.skill).toBe(100);
    expect(PROFILE_LIMITS.language).toBe(50);
    expect(PROFILE_LIMITS.experienceTitle).toBe(200);
    expect(PROFILE_LIMITS.experienceCompany).toBe(200);
    expect(PROFILE_LIMITS.experienceDescription).toBe(5000);
    expect(PROFILE_LIMITS.experienceDates).toBe(30);
  });
});
