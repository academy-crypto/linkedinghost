import { describe, expect, it } from "vitest";
import { generateConciergePackage } from "../src/index.js";
import type { Profile, KeywordProfile, VoiceConfig, StoryBankItem } from "@ghost/domain";

const WS = "33333333-3333-4333-8333-333333333333";
const now = new Date().toISOString();

const profile: Profile = {
  id: crypto.randomUUID(),
  workspaceId: WS,
  fullName: "Luciano Teste",
  headline: "Diretor de Engenharia com 12 anos a escalar equipas e produtos",
  summary:
    "Lidero equipas de engenharia em scale-ups. Reduzi o onboarding de novas contratações de 3 semanas para 5 dias e dupliquei a velocidade de entrega em dois trimestres. Escrevo sobre liderança, processos e crescimento.",
  experience: [
    {
      title: "Diretor de Engenharia",
      company: "ScaleUp SA",
      startDate: "2019-01",
      description: "Responsável por 4 squads e 25 engenheiros.",
      isCurrent: true,
    },
    {
      title: "Engenheiro Sénior",
      company: "Corp Inc",
      startDate: "2015-03",
      endDate: "2019-01",
      description: "Construí plataforma de dados.",
      isCurrent: false,
    },
  ],
  skills: ["Liderança", "TypeScript", "Gestão de produto", "Recrutamento", "FinOps", "Mentoria", "SQL", "AWS", "Docker", "CI/CD"],
  photoUrl: "https://example.com/photo.png",
  languages: ["Português", "Inglês"],
  createdAt: now,
  updatedAt: now,
};

const voice: VoiceConfig = {
  tone: "direto",
  audience: "gestores de equipa em scale-ups",
  language: "pt-PT",
  volume: "medium",
  preferredHook: "question_challenge",
  offLimitsTopics: ["política"],
};

const keywordProfile: KeywordProfile = {
  id: crypto.randomUUID(),
  workspaceId: WS,
  priorityKeywords: ["liderança", "escala"],
  differentiationKeywords: ["onboarding"],
  preset: null,
  isActive: true,
  createdAt: now,
  updatedAt: now,
};

type StoryInput = Pick<StoryBankItem, "id" | "title" | "context" | "fact" | "number" | "categories" | "reuseCount">;

const stories: StoryInput[] = [
  { id: "s1", title: "Como reduzimos o onboarding de 3 semanas para 5 dias", context: "Equipa a crescer", fact: "reduzi o onboarding", number: undefined, categories: ["win"], reuseCount: 0 },
  { id: "s2", title: "A decisão que duplicou a velocidade de entrega", context: "Pressão do mercado", fact: "dupliquei a velocidade", number: undefined, categories: ["decision"], reuseCount: 1 },
  { id: "s3", title: "O erro de contratação que me ensinou a entrevistar", context: "Crescimento rápido", fact: "aprendi a entrevistar", number: undefined, categories: ["failure"], reuseCount: 2 },
  { id: "s4", title: "Como montámos o programa de mentoria interna", context: "Retenção", fact: "montei o programa", number: undefined, categories: ["team"], reuseCount: 0 },
];

describe("generateConciergePackage", () => {
  it("gera pacote com auditoria, calendário e rascunhos", () => {
    const pkg = generateConciergePackage({
      workspaceId: WS,
      profile,
      keywordProfile,
      stories,
      voice,
      weekKey: "2026-03-02",
    });

    expect(pkg.audit.completenessScore).toBeGreaterThanOrEqual(0);
    expect(pkg.audit.completenessScore).toBeLessThanOrEqual(100);
    expect(pkg.calendar.length).toBeGreaterThan(0);
    expect(pkg.calendar[0]!.weekKey).toBe("2026-03-02");
    expect(pkg.drafts.length).toBeGreaterThan(0);
    expect(pkg.metadata.storiesUsed).toBe(pkg.drafts.length);
    expect(pkg.metadata.generatedAt).toBeTruthy();
    expect(pkg.metadata.version).toBe("1.0.0");
  });

  it("usa as histórias menos usadas primeiro", () => {
    const pkg = generateConciergePackage({
      workspaceId: WS,
      profile,
      keywordProfile,
      stories,
      voice,
      weekKey: "2026-03-09",
      draftCount: 2,
    });

    // s1 (reuse 0) e s4 (reuse 0) vêm antes de s2/s3.
    const used = pkg.drafts.map((d) => d.item.topic);
    expect(used[0]).toMatch(/onboarding/i);
    expect(used[1]).toMatch(/mentoria/i);
  });

  it("respeita o limite de rascunhos", () => {
    const pkg = generateConciergePackage({
      workspaceId: WS,
      profile,
      keywordProfile,
      stories,
      voice,
      weekKey: "2026-03-16",
      draftCount: 3,
    });
    expect(pkg.drafts).toHaveLength(3);
    expect(pkg.metadata.storiesUsed).toBe(3);
  });

  it("regista contagem de aprovados no gate (RF-03)", () => {
    const pkg = generateConciergePackage({
      workspaceId: WS,
      profile,
      keywordProfile,
      stories,
      voice,
      weekKey: "2026-03-23",
    });
    const total = pkg.metadata.draftsApproved + pkg.metadata.draftsFailed;
    expect(total).toBe(pkg.drafts.length);
    // Todos os drafts passam pelo gate (nenhum fica sem resultado).
    for (const d of pkg.drafts) {
      expect(d.gateResult.status).toMatch(/approved|failed/);
      expect(d.gateResult.checks.length).toBeGreaterThan(0);
    }
  });
});