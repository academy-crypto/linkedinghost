import { describe, expect, it, vi, beforeEach } from "vitest";

/**
 * AUDITORIA 2026-09-19 — CLIENT-02.
 *
 * O `SupabaseGateway` era construído a cada ciclo de sincronização (2s após
 * cada mutação, e a cada 60s pelo timer de segurança) e cada construção
 * chamava `createClient`. Cada `createClient` traz um `GoTrueClient` próprio,
 * com o seu BroadcastChannel e o seu listener de `storage` sobre a MESMA chave
 * de sessão — daí o aviso "Multiple GoTrueClient instances detected in the
 * same browser context", repetido e com timestamps diferentes porque era
 * literalmente uma instância nova por ciclo.
 */
const createClientSpy = vi.fn(() => ({ from: vi.fn() }));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => createClientSpy(...(args as [])),
}));

const { createSupabaseGateway } = await import("../src/gateway.js");

const OPTS = { url: "https://exemplo.supabase.co", anonKey: "anon-key" };

describe("SupabaseGateway — reutilização do cliente", () => {
  beforeEach(() => createClientSpy.mockClear());

  it("com cliente injetado NÃO chama createClient, por muitos ciclos que haja", () => {
    const shared = { from: vi.fn() } as never;
    for (let i = 0; i < 30; i++) {
      createSupabaseGateway({ ...OPTS, client: shared });
    }
    expect(createClientSpy).not.toHaveBeenCalled();
  });

  it("usa exatamente a instância que lhe foi passada", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const shared = { from: vi.fn(() => ({ upsert })) } as never;
    const gateway = createSupabaseGateway({ ...OPTS, client: shared });
    await gateway.upsert("workspaces", { id: "w1" }, "id");
    expect((shared as unknown as { from: ReturnType<typeof vi.fn> }).from).toHaveBeenCalledWith("workspaces");
  });

  it("sem cliente injetado continua a funcionar (testes e contextos sem app)", () => {
    createSupabaseGateway(OPTS);
    expect(createClientSpy).toHaveBeenCalledTimes(1);
  });
});
