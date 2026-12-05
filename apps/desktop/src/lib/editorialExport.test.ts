import { describe, expect, it } from "vitest";
import type {
  Contact,
  ContentItem,
  KeywordProfile,
  Lead,
  MaturitySnapshot,
  StoryBankItem,
} from "@ghost/domain";
import {
  exportContactsToCsv,
  exportContentToMarkdown,
  exportEditorialArchiveMarkdown,
  exportLeadsToCsv,
  exportStoriesToCsv,
  exportStoriesToMarkdown,
} from "./editorialExport";

const NOW = "2026-12-04T12:00:00.000Z";
const WS_ID = "11111111-1111-4111-8111-111111111111";

describe("editorialExport (Ponto 4)", () => {
  it("escapa vírgulas e aspas em CSV (RFC 4180) e inclui BOM UTF-8", () => {
    const stories: StoryBankItem[] = [
      {
        id: "s1",
        workspaceId: WS_ID,
        title: 'Decisão "crítica", Q4',
        context: "Contexto com, vírgula",
        fact: "Facto direto",
        number: "38%",
        categories: ["decision"],
        sensitive: true,
        reuseCount: 2,
        lastUsedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];

    const csv = exportStoriesToCsv(stories);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Decisão ""crítica"", Q4"');
    expect(csv).toContain('"Contexto com, vírgula"');

    const md = exportStoriesToMarkdown(stories);
    expect(md).toContain('## Decisão "crítica", Q4 [NDA]');
    expect(md).toContain("38%");
  });

  it("exporta contactos, leads e acervo completo em Markdown", () => {
    const contacts: Contact[] = [
      {
        id: "c1",
        workspaceId: WS_ID,
        name: "Ana Costa",
        company: "Acme",
        role: "CTO",
        tags: [],
        priority: "high",
        tier: 1,
        connectionPhase: "commenting",
        lastDMAt: null,
        commentActivityStartedAt: NOW,
        lastInteractionAt: NOW,
        interactionHistory: [
          { id: "e1", type: "comment", at: NOW },
          { id: "e2", type: "dm", at: NOW },
        ],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const leads: Lead[] = [
      {
        id: "l1",
        workspaceId: WS_ID,
        name: "Bruno Silva",
        status: "qualified",
        tier: 1,
        source: "post_comment",
        lastContactAt: NOW,
        interactionHistory: [{ id: "e3", type: "dm", at: NOW }],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];

    expect(exportContactsToCsv(contacts)).toContain("Ana Costa,Acme,CTO,1,high,commenting,,,2");
    expect(exportLeadsToCsv(leads)).toContain("Bruno Silva,,,qualified,1,post_comment,,,1");

    const archive = exportEditorialArchiveMarkdown({
      workspace: {
        name: "Estúdio",
        persona: "P4",
        voice: {
          tone: "direto",
          audience: "CEOs",
          language: "pt-PT",
          volume: "medium",
          preferredHook: null,
          offLimitsTopics: [],
        },
      },
      stories: [],
      evidences: [{ claim: "Redução de latência", number: "-40%", source: "APM", date: "2026-11" }],
      redactionRules: [],
      contacts,
    });
    expect(archive).toContain("# Acervo Editorial — Estúdio");
    expect(archive).toContain("-40%");
    expect(archive).toContain("**Ana Costa** (Acme)");
  });

  it("exporta conteúdos em Markdown e inclui Topic DNA, conteúdos, leads e snapshots no acervo completo", () => {
    const contentItems: ContentItem[] = [
      {
        id: "p1",
        workspaceId: WS_ID,
        type: "post",
        status: "published",
        topic: "Observabilidade sem ruído",
        body: "Reduzimos alertas falsos em 60%.\n\nO que mudou na vossa equipa?",
        hashtags: ["engenharia"],
        cta: "O que mudou na vossa equipa?",
        keywordsUsed: ["observabilidade", "fiabilidade"],
        storyBankItemId: null,
        source: "user_written",
        aiRunId: null,
        lastGateResultId: null,
        scheduledFor: null,
        publishedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const keywords: KeywordProfile = {
      id: "kw1",
      workspaceId: WS_ID,
      priorityKeywords: ["observabilidade", "fiabilidade"],
      differentiationKeywords: ["resiliência"],
      preset: null,
      isActive: true,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const leads: Lead[] = [
      {
        id: "l1",
        workspaceId: WS_ID,
        name: "Bruno Silva",
        company: "Beta",
        status: "qualified",
        tier: 1,
        source: "post_comment",
        lastContactAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const maturitySnapshots: MaturitySnapshot[] = [
      {
        id: "m1",
        workspaceId: WS_ID,
        level: "solid_profile",
        checks: [],
        maturityVersion: "0.3.0",
        selfReportedSSI: 74,
        selfNominationSubmitted: false,
        computedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];

    const contentMd = exportContentToMarkdown(contentItems, "Estúdio");
    expect(contentMd).toContain("# Publicações & Rascunhos — Estúdio");
    expect(contentMd).toContain("## Observabilidade sem ruído [Publicado]");
    expect(contentMd).toContain("#engenharia");

    const archive = exportEditorialArchiveMarkdown({
      workspace: {
        name: "Estúdio",
        persona: "P3",
        voice: {
          tone: "direto",
          audience: "CTOs",
          language: "pt-PT",
          volume: "medium",
          preferredHook: null,
          offLimitsTopics: [],
        },
      },
      stories: [],
      evidences: [],
      redactionRules: [],
      contacts: [],
      contentItems,
      keywords,
      leads,
      maturitySnapshots,
      profile: {
        niche: "Arquitetura de sistemas críticos",
        audiencePriority: "VPs de Engenharia",
        bannedFramings: ["humble brag"],
        vocabulary: ["disruptivo"],
        evidence: [],
      },
    });

    expect(archive).toContain("## Topic DNA & Palavras-chave");
    expect(archive).toContain("Arquitetura de sistemas críticos");
    expect(archive).toContain("observabilidade, fiabilidade");
    expect(archive).toContain("## Conteúdos & Rascunhos (1)");
    expect(archive).toContain("## Leads & Pipeline (1)");
    expect(archive).toContain("## Histórico de Maturidade & SSI (1)");
    expect(archive).toContain("SSI 74/100");
  });

  it("neutraliza formula injection em exportação CSV", () => {
    const leads: Lead[] = [
      {
        id: "lead-inj",
        workspaceId: WS_ID,
        name: "=CMD('calc')",
        linkedinUrl: "+https://linkedin.com/in/test",
        email: "-evil@example.com",
        position: "@CEO",
        company: "\tAcme",
        status: "contacted",
        tier: 1,
        source: "manual",
        lastContactAt: null,
        notes: "Normal",
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-01T10:00:00.000Z",
      },
    ];
    const csv = exportLeadsToCsv(leads);

    expect(csv).toContain("'=CMD('calc')");
    expect(csv).toContain("'+https://linkedin.com/in/test");
    expect(csv).toContain("'-evil@example.com");
    expect(csv).toContain("'@CEO");
    expect(csv).toContain("'\tAcme");
  });

  it("inclui biblioteca de media, regras NDA inativas e histórico CRM no arquivo completo", () => {
    const archive = exportEditorialArchiveMarkdown({
      workspace: {
        name: "Estúdio",
        persona: "P3",
        voice: {
          tone: "direto",
          audience: "CTOs",
          language: "pt-PT",
          volume: "medium",
          preferredHook: null,
          offLimitsTopics: [],
        },
      },
      stories: [],
      evidences: [],
      redactionRules: [
        {
          id: "r1",
          workspaceId: WS_ID,
          forbiddenTerm: "Projeto Alpha",
          substituteTerm: "[cliente]",
          isActive: false,
          createdAt: "2026-12-01T10:00:00.000Z",
          updatedAt: "2026-12-01T10:00:00.000Z",
        },
      ],
      contacts: [
        {
          id: "c1",
          workspaceId: WS_ID,
          name: "Ana Costa",
          role: "VP Eng",
          company: "Tech",
          linkedinUrl: "https://linkedin.com/in/ana",
          tags: [],
          priority: "high",
          tier: 1,
          connectionPhase: "connected",
          lastDMAt: null,
          commentActivityStartedAt: null,
          lastInteractionAt: "2026-12-02T10:00:00.000Z",
          interactionHistory: [
            { id: "ev-1", at: "2026-12-02T10:00:00.000Z", type: "comment", note: "Debate técnico" },
          ],
          createdAt: "2026-12-01T10:00:00.000Z",
          updatedAt: "2026-12-02T10:00:00.000Z",
        },
      ],
      mediaItems: [
        {
          id: "m1",
          workspaceId: WS_ID,
          kind: "post_image",
          mime: "image/png",
          size: 2048,
          originalName: "arquitetura.png",
          localPath: "/tmp/arquitetura.png",
          remoteUrl: "https://cdn.example/arquitetura.png",
          createdAt: "2026-12-01T10:00:00.000Z",
          updatedAt: "2026-12-01T10:00:00.000Z",
        },
      ],
    });

    expect(archive).toContain("Projeto Alpha");
    expect(archive).toContain("[Inativa]");
    expect(archive).toContain("https://linkedin.com/in/ana");
    expect(archive).toContain("1 interações");
    expect(archive).toContain("## Biblioteca de Media (1)");
    expect(archive).toContain("arquitetura.png");
    expect(archive).toContain("2048 bytes");
  });
});
