import { describe, expect, it } from "vitest";
import type { Contact, Lead, StoryBankItem } from "@ghost/domain";
import {
  exportContactsToCsv,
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
});
