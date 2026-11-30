import { describe, expect, it, vi } from "vitest";
import { MemoryStore } from "./store";
import {
  aboutVariables,
  cleanHeadlineVariant,
  extractHashtags,
  hashtagsVariables,
  headlineVariables,
  runArchitectGenerator,
  splitLines,
} from "./generateArchitect";

describe("generateArchitect — variáveis de prompt (The Architect)", () => {
  it("headlineVariables monta o mapa de variáveis esperado", () => {
    const vars = headlineVariables({ niche: "Growth Marketing", result: "Dobrar MRR", fullName: "João", currentRole: "Head of Growth" });
    expect(vars.niche).toBe("Growth Marketing");
    expect(vars.result).toBe("Dobrar MRR");
    expect(vars.fullName).toBe("João");
    expect(vars.currentRole).toBe("Head of Growth");
  });

  it("headlineVariables tolera campos omissos", () => {
    const vars = headlineVariables({ niche: "X", result: "Y" });
    expect(vars.fullName).toBe("");
    expect(vars.currentRole).toBe("");
  });

  it("aboutVariables monta o mapa de variáveis esperado", () => {
    const vars = aboutVariables({ problem: "P", solution: "S", fullName: "Ana" });
    expect(vars.problem).toBe("P");
    expect(vars.solution).toBe("S");
    expect(vars.fullName).toBe("Ana");
  });

  it("hashtagsVariables junta keywords com vírgula", () => {
    const vars = hashtagsVariables({ topic: "IA", niche: "Tech", keywords: ["ia", "produto"] });
    expect(vars.topic).toBe("IA");
    expect(vars.niche).toBe("Tech");
    expect(vars.keywords).toBe("ia, produto");
  });
});

describe("generateArchitect — parsing da resposta", () => {
  it("splitLines divide a resposta em linhas limpas", () => {
    const lines = splitLines("  1. Primeira  \n\n2. Segunda\n   \n3. Terceira");
    expect(lines).toEqual(["1. Primeira", "2. Segunda", "3. Terceira"]);
  });

  it("extractHashtags extrai e deduplica hashtags", () => {
    const tags = extractHashtags("#marketing #b2b #marketing \n usa também #ptBR");
    expect(tags).toEqual(["#marketing", "#b2b", "#ptBR"]);
  });

  it("extractHashtags devolve [] quando não há hashtags", () => {
    expect(extractHashtags("sem hashtags aqui")).toEqual([]);
  });

  it("cleanHeadlineVariant remove prefixos numerados e aspas", () => {
    expect(cleanHeadlineVariant('1. "Líder de Engenharia | Escala B2B"')).toBe("Líder de Engenharia | Escala B2B");
    expect(cleanHeadlineVariant("2) CTO | Segurança Corporativa")).toBe("CTO | Segurança Corporativa");
    expect(cleanHeadlineVariant("• Diretor de Operações")).toBe("Diretor de Operações");
  });

  it("fallback determinístico sem accessToken usa PT-PT sem emojis nem 'você'", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta PT", persona: "P2" });

    const headlineOut = await runArchitectGenerator(store, ws, {
      workspaceId: ws.id,
      operation: "generate_headline",
      variables: { niche: "Operações", result: "reduzir incidentes" },
    });
    expect(headlineOut.source).toBe("deterministic");
    expect(headlineOut.text).not.toMatch(/Transformando|🎯|💡|🚀|você/i);

    const aboutOut = await runArchitectGenerator(store, ws, {
      workspaceId: ws.id,
      operation: "generate_about",
      variables: { problem: "falhas manuais", solution: "auditoria contínua" },
    });
    expect(aboutOut.source).toBe("deterministic");
    expect(aboutOut.text).not.toMatch(/🎯|💡|🚀|você/i);
  });
});

describe("runArchitectGenerator (Fase 4)", () => {
  it("chama a Edge Function quando accessToken é fornecido e retorna source ai", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          text: "Headline 1\nHeadline 2\nHeadline 3",
          runId: "run-arch-123",
          promptVersion: "arch-v1",
          tokensUsed: 40,
        }),
      }),
    );

    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Arch", persona: "P2" });

    const out = await runArchitectGenerator(
      store,
      ws,
      {
        workspaceId: ws.id,
        operation: "generate_headline",
        variables: { niche: "Tech", result: "Escala" },
      },
      undefined,
      "fake-jwt-token",
    );

    expect(out.source).toBe("ai");
    expect(out.text).toContain("Headline 1");
    expect(out.runId).toBe("run-arch-123");

    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("gera conteúdo determinístico transparente quando a Edge Function falha", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Sem conexão de rede")),
    );

    const store = new MemoryStore();
    const ws = await store.createWorkspace({ name: "Conta Arch Offline", persona: "P2" });

    const out = await runArchitectGenerator(
      store,
      ws,
      {
        workspaceId: ws.id,
        operation: "generate_headline",
        variables: { niche: "Fintech", result: "Crescer 10x" },
      },
      undefined,
      "fake-jwt-token",
    );

    expect(out.source).toBe("deterministic");
    expect(out.text).toContain("Fintech");
    expect(out.fallbackReason).toBeDefined();

    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

