import { describe, expect, it } from "vitest";
import { auditProfile } from "../src/audit.js";
import type { Profile } from "@ghost/domain";

const WS = "22222222-2222-4222-8222-222222222222";
const PROFILE_ID = "33333333-3333-4333-8333-333333333333";

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: PROFILE_ID,
    workspaceId: WS,
    fullName: "João Silva",
    headline: "Diretor de Engenharia · Scale-up · +15 anos a liderar equipas de produto",
    summary:
      "Lidero equipas de engenharia em scale-ups, com foco em entrega contínua e crescimento. " +
      "Ao longo da minha carreira ajudei a escalar equipas de 4 para 40 pessoas e a reduzir " +
      "o tempo de lançamento de semanas para dias. Acredito em liderança prática e em decisões " +
      "orientadas por dados. Fora do trabalho, escrevo sobre liderança de equipas técnicas.",
    experience: [
      {
        title: "Diretor de Engenharia",
        company: "Empresa X",
        startDate: "2019",
        isCurrent: true,
        description:
          "Responsável por 4 equipas de produto. Reduzi o tempo de onboarding de 3 semanas para 1 e " +
          "aumentei a retenção do trimestre em 18 pontos.",
      },
      {
        title: "Engineering Manager",
        company: "Empresa Y",
        startDate: "2015",
        endDate: "2019",
        isCurrent: false,
        description:
          "Construí a equipa de plataforma do zero, de 2 para 12 engenheiros, com impacto direto na " +
          "fiabilidade do produto.",
      },
    ],
    skills: [
      "Liderança",
      "Gestão de equipas",
      "Escala",
      "Produto",
      "Dados",
      "Recrutamento",
      "Onboarding",
      "Cultura",
      "OKRs",
      "Roadmap",
    ],
    languages: ["Português", "Inglês"],
    photoUrl: "https://example.com/photo.png",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("auditProfile", () => {
  it("dá score alto a um perfil completo", () => {
    const audit = auditProfile(makeProfile());
    expect(audit.status).toBe("completed");
    expect(audit.completenessScore).toBeGreaterThanOrEqual(80);
    expect(audit.strengths).toContain("headline");
    expect(audit.strengths).toContain("summary");
    expect(audit.weaknesses).toHaveLength(0);
  });

  it("dá score baixo a um perfil vazio e aponta lacunas", () => {
    const audit = auditProfile(
      makeProfile({ headline: "", summary: "", experience: [], skills: [], languages: [], photoUrl: undefined }),
    );
    expect(audit.completenessScore).toBe(0);
    expect(audit.weaknesses.length).toBeGreaterThanOrEqual(5);
    expect(audit.opportunities.length).toBeGreaterThan(0);
    expect(audit.recommendations.length).toBeGreaterThan(0);
  });

  it("score parcial para perfil intermédio (só headline forte)", () => {
    const audit = auditProfile(
      makeProfile({
        headline: "Diretor de Engenharia · Scale-up · 15 anos a liderar equipas de produto",
        summary: "",
        experience: [],
        skills: [],
        languages: [],
        photoUrl: undefined,
      }),
    );
    expect(audit.completenessScore).toBeGreaterThan(0);
    expect(audit.completenessScore).toBeLessThan(80);
    expect(audit.strengths).toContain("headline");
  });
});
