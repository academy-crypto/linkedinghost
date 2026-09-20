import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fetchWorkspaceFromCloud } from "./authService";
import type { SessionUser } from "./appState";

/**
 * DATA-02 — fetchWorkspaceFromCloud deve ler a quota REAL da cloud em vez de
 * usar sempre o default. Ficheiro separado porque faz `vi.mock` do cliente
 * Supabase ao nível do módulo (não deve afetar authService.test.ts). Vitest
 * iça `vi.hoisted`/`vi.mock` acima dos imports, logo o mock já está ativo
 * quando `./authService` é carregado.
 */

interface FakeQ {
  select: (cols: string) => FakeQ;
  eq: (col: string, val: unknown) => FakeQ;
  limit: (n: number) => Promise<{ data: unknown; error: unknown }>;
}

const h = vi.hoisted(() => {
  const WS_ID = "22222222-2222-4222-8222-222222222222";
  const USER_ID = "33333333-3333-4333-8333-333333333333";
  const state: { workspaceRow: Record<string, unknown> | null; lastSelect: string } = {
    workspaceRow: null,
    lastSelect: "",
  };
  const makeQuery = (
    result: { data: unknown; error: unknown },
    onSelect?: (cols: string) => void,
  ): FakeQ => {
    const q: FakeQ = {
      select: (cols) => {
        onSelect?.(cols);
        return q;
      },
      eq: () => q,
      limit: () => Promise.resolve(result),
    };
    return q;
  };
  const client = {
    from: (table: string): FakeQ => {
      if (table === "workspace_members") {
        return makeQuery({ data: [{ workspace_id: WS_ID, role: "owner" }], error: null });
      }
      if (table === "platform_admins") {
        // Utilizador de teste não é platform admin
        return makeQuery({ data: [], error: null });
      }
      if (table === "workspaces") {
        return makeQuery(
          { data: state.workspaceRow ? [state.workspaceRow] : [], error: null },
          (cols) => {
            state.lastSelect = cols;
          },
        );
      }
      return makeQuery({ data: null, error: new Error("tabela inesperada " + table) });
    },
  };
  return { WS_ID, USER_ID, state, client };
});

vi.mock("@supabase/supabase-js", () => ({ createClient: () => h.client }));

function setEnv(vars: Record<string, string | undefined>): void {
  const env = import.meta.env as Record<string, string | undefined>;
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
}

describe("fetchWorkspaceFromCloud — quota real da cloud (DATA-02)", () => {
  const user: SessionUser = { id: h.USER_ID, email: "dono@exemplo.ao", demo: false };

  beforeEach(() => {
    setEnv({
      VITE_SUPABASE_URL: "https://example.supabase.co",
      VITE_SUPABASE_ANON_KEY: "chave-anon-fake",
      VITE_DEMO_MODE: undefined,
    });
    h.state.workspaceRow = null;
    h.state.lastSelect = "";
  });

  afterEach(() => {
    setEnv({ VITE_SUPABASE_URL: undefined, VITE_SUPABASE_ANON_KEY: undefined, VITE_DEMO_MODE: undefined });
  });

  it("mantém a quota real quando difere do default (reproduz o bug DATA-02)", async () => {
    h.state.workspaceRow = {
      id: h.WS_ID,
      name: "Marca",
      persona: "P1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
      ai_quota_monthly_tokens: 250000,
      ai_quota_used_tokens: 1234,
    };
    const res = await fetchWorkspaceFromCloud(user);
    expect(res).not.toBeNull();
    expect(res!.workspace.aiQuotaMonthlyTokens).toBe(250000);
    expect(res!.workspace.aiQuotaUsedTokens).toBe(1234);
    expect(res!.role).toBe("owner");
    expect(res!.isPlatformAdmin).toBe(false); // utilizador de teste não é platform admin
  });

  it("inclui as colunas de quota no select (senão a cloud não as devolve)", async () => {
    h.state.workspaceRow = {
      id: h.WS_ID,
      name: "Marca",
      persona: "P1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
      ai_quota_monthly_tokens: 250000,
      ai_quota_used_tokens: 0,
    };
    await fetchWorkspaceFromCloud(user);
    expect(h.state.lastSelect).toContain("ai_quota_monthly_tokens");
    expect(h.state.lastSelect).toContain("ai_quota_used_tokens");
  });

  it("cai para o default/0 em linhas legado sem as colunas (pré-migração)", async () => {
    h.state.workspaceRow = {
      id: h.WS_ID,
      name: "Marca",
      persona: "P1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
    };
    const res = await fetchWorkspaceFromCloud(user);
    expect(res!.workspace.aiQuotaMonthlyTokens).toBe(100000); // DEFAULT_AI_QUOTA_MONTHLY_TOKENS
    expect(res!.workspace.aiQuotaUsedTokens).toBe(0);
    expect(res!.role).toBe("owner");
  });
});
