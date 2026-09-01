import { describe, expect, it, vi } from "vitest";
import { SlidingWindowRateLimiter } from "../src/rateLimiter.js";
import { AiGateway } from "../src/gateway.js";
import type { Workspace, AiRun } from "@ghost/domain";

const WS = "22222222-2222-4222-8222-222222222222";

describe("SlidingWindowRateLimiter", () => {
  it("primeira requisição é permitida", () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 5, windowMs: 60_000 }, { limit: 100, windowMs: 86_400_000 });
    const result = limiter.check(WS);
    expect(result.allowed).toBe(true);
    expect(result.used).toBe(1);
    expect(result.limit).toBe(5);
  });

  it("bloqueia após exceder o limite por minuto", () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 2, windowMs: 60_000 }, { limit: 100, windowMs: 86_400_000 });
    expect(limiter.check(WS).allowed).toBe(true);
    expect(limiter.check(WS).allowed).toBe(true);
    const denied = limiter.check(WS);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterMs).toBeGreaterThan(0);
    expect(denied.used).toBe(2);
  });

  it("bloqueia após exceder o limite por dia", () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 100, windowMs: 60_000 }, { limit: 2, windowMs: 86_400_000 });
    expect(limiter.check(WS).allowed).toBe(true);
    expect(limiter.check(WS).allowed).toBe(true);
    const denied = limiter.check(WS);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterMs).toBeGreaterThan(0);
  });

  it("reset limpa o estado", () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 60_000 }, { limit: 100, windowMs: 86_400_000 });
    expect(limiter.check(WS).allowed).toBe(true);
    expect(limiter.check(WS).allowed).toBe(false);
    limiter.reset(WS);
    expect(limiter.check(WS).allowed).toBe(true);
  });

  it("reset sem argumento limpa todos os workspaces", () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 60_000 }, { limit: 100, windowMs: 86_400_000 });
    expect(limiter.check(WS).allowed).toBe(true);
    expect(limiter.check(WS).allowed).toBe(false);
    limiter.reset();
    expect(limiter.check(WS).allowed).toBe(true);
  });

  it("isola workspaces diferentes", () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 1, windowMs: 60_000 }, { limit: 100, windowMs: 86_400_000 });
    expect(limiter.check("ws-a").allowed).toBe(true);
    expect(limiter.check("ws-b").allowed).toBe(true);
    expect(limiter.check("ws-a").allowed).toBe(false);
    expect(limiter.check("ws-b").allowed).toBe(false);
  });
});

describe("AiGateway — rate limit integrado", () => {
  it("lança erro se rate limit excedido", async () => {
    const mockProvider = vi.fn().mockReturnValue({
      model: "test-model",
      complete: vi.fn().mockResolvedValue({ text: "ok", inputTokens: 5, outputTokens: 3 }),
    });
    const mockRunStore = {
      createRun: vi.fn().mockResolvedValue({ id: "run-1" } as AiRun),
      findByKey: vi.fn().mockResolvedValue(null),
      updateStatus: vi.fn().mockResolvedValue(undefined),
    };
    const mockQuotaLoader = {
      load: vi.fn().mockResolvedValue({ monthlyTokens: 100_000, usedTokens: 0 }),
      save: vi.fn().mockResolvedValue(undefined),
    };
    const rateLimiter = new SlidingWindowRateLimiter(
      { limit: 1, windowMs: 60_000 },
      { limit: 100, windowMs: 86_400_000 },
    );

    const gateway = new AiGateway(mockProvider, mockRunStore, mockQuotaLoader, rateLimiter);
    const ws = { id: WS, persona: "P4", name: "test" } as Workspace;

    // Primeira passa
    await gateway.run(ws, { operation: "generate_content", variables: { topic: "x" } });
    expect(mockQuotaLoader.load).toHaveBeenCalledTimes(1);

    // Segunda bloqueia
    await expect(
      gateway.run(ws, { operation: "generate_content", variables: { topic: "y" } }),
    ).rejects.toThrow(/rate limit/);

    // Quota só foi lida uma vez (a segunda nem chegou a verificar quota)
    expect(mockQuotaLoader.load).toHaveBeenCalledTimes(1);
  });

  it("sem rate limiter, funciona normalmente", async () => {
    const mockProvider = vi.fn().mockReturnValue({
      model: "test-model",
      complete: vi.fn().mockResolvedValue({ text: "ok", inputTokens: 5, outputTokens: 3 }),
    });
    const mockRunStore = {
      createRun: vi.fn().mockResolvedValue({ id: "run-2" } as AiRun),
      findByKey: vi.fn().mockResolvedValue(null),
      updateStatus: vi.fn().mockResolvedValue(undefined),
    };
    const mockQuotaLoader = {
      load: vi.fn().mockResolvedValue({ monthlyTokens: 100_000, usedTokens: 0 }),
      save: vi.fn().mockResolvedValue(undefined),
    };

    const gateway = new AiGateway(mockProvider, mockRunStore, mockQuotaLoader);
    const ws = { id: WS, persona: "P4", name: "test" } as Workspace;

    await gateway.run(ws, { operation: "generate_content", variables: { topic: "a" } });
    await gateway.run(ws, { operation: "generate_content", variables: { topic: "b" } });
    // Sem rate limiter, ambas passam
    expect(mockQuotaLoader.load).toHaveBeenCalledTimes(2);
  });
});