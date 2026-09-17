import { describe, expect, it, vi } from "vitest";
import { generateWithValidation } from "../src/generateWithValidation.js";
import { AiGateway } from "../src/gateway.js";
import type { AiProvider, ProviderFactory } from "../src/providers.js";
import type { AiRunStore } from "../src/aiRun.js";
import type { AiRun, Workspace } from "@ghost/domain";

const WS = "22222222-2222-4222-8222-222222222222";

/** Provedor configurável: devolve textos em sequência (um por chamada). */
class ScriptedProvider implements AiProvider {
  readonly model = "scripted-v1";
  call = 0;
  seenUser: string[] = [];
  constructor(private readonly texts: string[]) {}
  async complete(messages: { system: string; user: string }) {
    this.seenUser.push(messages.user);
    const text = this.texts[Math.min(this.call, this.texts.length - 1)]!;
    this.call++;
    return { text, inputTokens: 10, outputTokens: 10 };
  }
}

const makeWorkspace = (): Workspace => ({
  id: WS,
  name: "Teste",
  persona: "P2",
  voice: { tone: "direto", audience: "", language: "pt-PT", volume: "medium", preferredHook: null, offLimitsTopics: [] },
  aiQuotaMonthlyTokens: 100_000,
  aiQuotaUsedTokens: 0,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

function makeRunStore(): AiRunStore {
  return {
    createRun: vi.fn().mockImplementation((r: AiRun) => Promise.resolve(r)),
    findByKey: vi.fn().mockResolvedValue(null),
    updateStatus: vi.fn().mockResolvedValue(undefined),
  };
}

function makeGateway(provider: AiProvider): AiGateway {
  const factory: ProviderFactory = () => provider;
  const quotaLoader = {
    load: vi.fn().mockResolvedValue({ monthlyTokens: 100_000, usedTokens: 0 }),
    save: vi.fn().mockResolvedValue(undefined),
  };
  return new AiGateway(factory, makeRunStore(), quotaLoader);
}

describe("generateWithValidation — regeneração com feedback (RF-1.2)", () => {
  it("devolve texto limpo à 1ª tentativa com violations=[] e iterations=1", async () => {
    const provider = new ScriptedProvider(["Este é um texto limpo e direto."]);
    const gateway = makeGateway(provider);

    const out = await generateWithValidation(
      gateway,
      makeWorkspace(),
      { operation: "generate_strategic_comment", variables: { postText: "Post", postType: "dados" } },
      "comment",
    );

    expect(out.iterations).toBe(1);
    expect(out.text).toContain("texto limpo");
    expect(out.violations).toEqual([]);
    expect(provider.call).toBe(1);
    expect(out.promptVersion).toBe("1.1.0");
    expect(out.run.status).toBe("succeeded");
  });

  it("regenera quando a 1ª chamada tem palavra banida e devolve texto limpo na 2ª (iterations=2)", async () => {
    const provider = new ScriptedProvider([
      "O processo é robusto e confiável.",
      "O processo é simples e confiável.",
    ]);
    const gateway = makeGateway(provider);

    const out = await generateWithValidation(
      gateway,
      makeWorkspace(),
      { operation: "generate_cold_connection", variables: { contact: "Ana", topic: "Liderança" } },
      "dm",
    );

    expect(provider.call).toBe(2);
    expect(out.iterations).toBe(2);
    expect(out.text).not.toContain("robusto");
    expect(out.text).toContain("simples");
    expect(out.violations).toEqual([]);
    // O feedback das violações é injetado na 2ª chamada.
    expect(provider.seenUser[1]).toContain("Palavra banida");
  });

  it("se a violação persistir após maxAttempts, devolve as violações finais", async () => {
    const provider = new ScriptedProvider([
      "O processo é robusto e confiável.",
      "Ainda robusto outra vez.",
      "Terceira robusto tentativa.",
    ]);
    const gateway = makeGateway(provider);

    const out = await generateWithValidation(
      gateway,
      makeWorkspace(),
      { operation: "generate_follow_up", variables: { contact: "Carlos", topic: "Gestão" } },
      "dm",
      /* maxAttempts */ 2,
    );

    expect(provider.call).toBe(2);
    expect(out.iterations).toBe(2);
    expect(out.text).toContain("robusto");
    const blocking = out.violations.filter((v) => v.blocking);
    expect(blocking.length).toBeGreaterThan(0);
    expect(blocking.some((v) => v.message.includes("robusto"))).toBe(true);
  });

  it("maxAttempts configura o número máximo de chamadas ao gateway", async () => {
    const provider = new ScriptedProvider(["robusto 1", "robusto 2", "robusto 3", "limpo"]);
    const gateway = makeGateway(provider);

    const out = await generateWithValidation(
      gateway,
      makeWorkspace(),
      { operation: "generate_post_connect_dm", variables: { contact: "Marta", topic: "Hotelaria" } },
      "dm",
      3,
    );

    expect(provider.call).toBe(3);
    expect(out.iterations).toBe(3);
    expect(out.text).toContain("robusto");
  });
});