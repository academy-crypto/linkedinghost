import { describe, expect, it } from "vitest";
import { suggestNextAction } from "./networkingSuggestions";
import type { Contact } from "@ghost/domain";

const NOW = "2026-08-31T10:00:00.000Z";

function contact(overrides: Partial<Contact>): Contact {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    workspaceId: "22222222-2222-4222-8222-222222222222",
    name: "Ana Silva",
    company: "ScaleUpX",
    role: "Head of Growth",
    tags: [],
    priority: "standard",
    tier: 2,
    connectionPhase: "observing",
    lastDMAt: null,
    commentActivityStartedAt: null,
    lastInteractionAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("suggestNextAction", () => {
  it("recomenda continuar a comentar quando não há atividade registada (tier 2)", () => {
    const s = suggestNextAction(contact({ tier: 2, connectionPhase: "observing" }), NOW);
    expect(s.allowed).toBe(false);
    expect(s.action).toContain("sem atividade de comentário");
    expect(s.source).toBe("offline");
  });

  it("permite convite quando há 14+ dias de atividade de comentário (tier 2)", () => {
    const started = new Date(Date.parse(NOW) - 20 * 24 * 60 * 60 * 1000).toISOString();
    const s = suggestNextAction(
      contact({ tier: 2, connectionPhase: "commenting", commentActivityStartedAt: started }),
      NOW,
    );
    expect(s.allowed).toBe(true);
    expect(s.action).toContain("enviar convite");
  });

  it("tier 3 permite convite mesmo sem atividade registada", () => {
    const s = suggestNextAction(contact({ tier: 3, connectionPhase: "observing" }), NOW);
    expect(s.allowed).toBe(true);
  });

  it("contacto conectado recebe ação de manutenção, nunca novo convite", () => {
    const s = suggestNextAction(contact({ tier: 2, connectionPhase: "connected" }), NOW);
    expect(s.allowed).toBe(true);
    expect(s.action).toContain("Manter relação");
  });

  it("convite já enviado não é duplicado", () => {
    const s = suggestNextAction(contact({ tier: 2, connectionPhase: "connect_requested" }), NOW);
    expect(s.allowed).toBe(false);
    expect(s.reason).toBe("convite já enviado");
  });
});
