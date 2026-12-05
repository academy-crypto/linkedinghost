import { describe, expect, it } from "vitest";
import type { Profile, RedactionRule, Workspace, WorkspaceEvidence } from "@ghost/domain";
import {
  buildProfileUpdateDossierMarkdown,
  computeStudioScore,
  evaluateSectionDeterministic,
  hashSectionContent,
  resolveSectionStatus,
  runSectionAiAudit,
  generateSectionProposals,
} from "./profileStudioAudit";

const NOW = "2026-12-05T10:00:00.000Z";

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: crypto.randomUUID(),
    workspaceId: crypto.randomUUID(),
    fullName: "Luciano Amós",
    headline: "Security Operations Manager | Governação de Risco & Segurança Corporativa",
    summary:
      "Lidero operações de segurança corporativa com foco em continuidade operacional, gestão de crise e conformidade. Nos últimos anos reduzi incidentes críticos mantendo rigor de auditoria.\n\nConecta-te comigo para partilharmos boas práticas.",
    industry: "Segurança Corporativa",
    location: "Luanda, Angola",
    experience: [
      {
        title: "Security Operations Manager",
        company: "Hotelaria de Luxo",
        startDate: "2023-01",
        isCurrent: true,
        description: "Coordenação de equipas operacionais e planos de continuidade de negócio.",
      },
    ],
    skills: ["Segurança Corporativa", "Gestão de Crise"],
    languages: ["Português", "Inglês"],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

const WORKSPACE: Workspace = {
  id: crypto.randomUUID(),
  name: "Luciano Amós",
  persona: "P2",
  voice: {
    tone: "Direto e executivo",
    audience: "Gestores e Diretores",
    language: "pt-PT",
    volume: "medium",
    preferredHook: null,
    offLimitsTopics: [],
    publishingWindows: [],
  },
  aiQuotaMonthlyTokens: 2_500_000,
  aiQuotaUsedTokens: 0,
  createdAt: NOW,
  updatedAt: NOW,
};

describe("profileStudioAudit", () => {
  it("deteta violações de limite LinkedIn, Escudo NDA e métricas sem evidência a custo zero", () => {
    const profile = makeProfile({
      headline: "X".repeat(235) + " na EmpresaConfidencial",
      summary: "Reduzi custos em 45% trabalhando na EmpresaConfidencial.",
    });
    const rules: RedactionRule[] = [
      {
        id: crypto.randomUUID(),
        workspaceId: profile.workspaceId,
        forbiddenTerm: "EmpresaConfidencial",
        substituteTerm: "organização do setor",
        isActive: true,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const evidence: WorkspaceEvidence[] = [];

    const heroEval = evaluateSectionDeterministic("hero", profile, {
      redactionRules: rules,
      evidence,
      keywordProfile: null,
    });
    expect(heroEval.ndaHits).toContain("EmpresaConfidencial");
    expect(heroEval.checks.find((c) => c.id === "linkedin_limit")?.passed).toBe(false);

    const aboutEval = evaluateSectionDeterministic("about", profile, {
      redactionRules: rules,
      evidence,
      keywordProfile: null,
    });
    expect(aboutEval.unsupportedNumbers).toEqual(["45"]);
    expect(aboutEval.ndaHits).toContain("EmpresaConfidencial");
  });

  it("aplica Progresso Concedido (≥25%) e deteta edição local após applied_linkedin", () => {
    const profile = makeProfile({
      profileDataSource: "csv_import",
      headline: "Líder de Segurança",
      summary: "",
      experience: [],
      skills: [],
      languages: [],
    });

    const score = computeStudioScore(profile, {
      redactionRules: [],
      evidence: [],
      keywordProfile: null,
    });
    expect(score.totalScore).toBeGreaterThanOrEqual(25);

    const hash = hashSectionContent("hero", profile);
    const appliedProfile = makeProfile({
      ...profile,
      studioData: {
        sectionStates: {
          hero: { status: "applied_linkedin", contentHash: hash, score: 94 },
        },
      },
    });
    expect(resolveSectionStatus("hero", appliedProfile)).toBe("applied_linkedin");

    const modifiedProfile = {
      ...appliedProfile,
      headline: "Nova headline editada localmente",
    };
    expect(resolveSectionStatus("hero", modifiedProfile)).toBe("locally_modified");
  });

  it("gera auditoria determinística e 3 propostas em modo offline sem crash e constrói Dossiê Markdown", async () => {
    const profile = makeProfile();
    const ctx = { redactionRules: [], evidence: [], keywordProfile: null };

    const auditRes = await runSectionAiAudit(WORKSPACE, profile, "hero", ctx);
    expect(auditRes.source).toBe("deterministic");
    expect(auditRes.result.criteria.length).toBeGreaterThan(0);

    const proposalsRes = await generateSectionProposals(WORKSPACE, profile, "hero", ctx);
    expect(proposalsRes.source).toBe("deterministic");
    expect(proposalsRes.proposals).toHaveLength(3);
    expect(proposalsRes.proposals.map((p) => p.angle)).toEqual([
      "Executivo",
      "Técnico & Evidência",
      "Narrativo",
    ]);

    const dossier = buildProfileUpdateDossierMarkdown(profile);
    expect(dossier).toContain("# Dossiê de Atualização LinkedIn — Luciano Amós");
    expect(dossier).toContain("## Cabeçalho & Capa");
    expect(dossier).toContain("## Sobre & Competências-chave");
  });
});
