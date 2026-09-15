import { describe, expect, it } from "vitest";
import { suggestCalendarTopics, suggestionsToCalendarEntries } from "../src/calendar.js";
import type { StoryBankItem } from "@ghost/domain";

const WORKSPACE = "22222222-2222-4222-8222-222222222222";
const kwProfile = {
  priorityKeywords: ["liderança", "gestão de equipa", "escala"],
  differentiationKeywords: ["liderança remota", "cultura de equipa"],
};

const stories: Pick<StoryBankItem, "id" | "title" | "context" | "categories" | "reuseCount">[] = [
  { id: "s1", title: "Como reduzi o onboarding de 3 para 1 semana", context: "Scale-up", categories: ["win", "team"], reuseCount: 0 },
  { id: "s2", title: "O erro que me custou um trimestre", context: "Falha", categories: ["failure", "learning"], reuseCount: 3 },
  { id: "s3", title: "Construir cultura em equipa remota", context: "Remote", categories: ["vision", "team"], reuseCount: 1 },
];

describe("suggestCalendarTopics", () => {
  it("sugere 3 temas por omissão, as histórias menos usadas primeiro", () => {
    const result = suggestCalendarTopics({
      workspaceId: WORKSPACE,
      weekKey: "2026-03-02",
      keywordProfile: kwProfile,
      stories,
    });
    expect(result).toHaveLength(3);
    expect(result.map((r) => r.storyId)).toEqual(["s1", "s3", "s2"]);
  });

  it("usa keywords quando não há histórias suficientes (fallback)", () => {
    const result = suggestCalendarTopics({
      workspaceId: WORKSPACE,
      weekKey: "2026-03-02",
      keywordProfile: kwProfile,
      stories: [stories[0]!],
      count: 3,
    });
    expect(result).toHaveLength(3);
    expect(result[0]?.storyId).toBe("s1");
    // 2.º e 3.º slots vêm de keywords de diferenciação/prioridade.
    expect(result[1]?.storyId).toBeNull();
    expect(result[2]?.storyId).toBeNull();
  });

  it("respeita o count pedido", () => {
    const result = suggestCalendarTopics({
      workspaceId: WORKSPACE,
      weekKey: "2026-03-02",
      keywordProfile: kwProfile,
      stories,
      count: 2,
    });
    expect(result).toHaveLength(2);
  });

  it("gera entradas de calendário a partir de sugestões", () => {
    const suggestions = suggestCalendarTopics({
      workspaceId: WORKSPACE,
      weekKey: "2026-03-02",
      keywordProfile: kwProfile,
      stories,
      count: 3,
    });
    const entries = suggestionsToCalendarEntries(WORKSPACE, "2026-03-02", suggestions);
    expect(entries).toHaveLength(3);
    expect(entries[0]?.weekKey).toBe("2026-03-02");
    expect(entries[0]?.workspaceId).toBe(WORKSPACE);
    expect(entries[0]?.status).toBe("draft");
    // A entrada transporta o storyId da sugestão de origem (aprovação em bloco
    // liga rascunho↔tema sem joins por índice).
    expect(entries.map((e) => e.storyId)).toEqual(suggestions.map((s) => s.storyId));
  });
});