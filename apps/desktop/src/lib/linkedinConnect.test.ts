import { describe, expect, it, vi } from "vitest";
import {
  buildAuthorizeRedirect,
  persistOAuthStateBeforeRedirect,
  resetLinkedInClientIdCache,
} from "./linkedinConnect";

describe("buildAuthorizeRedirect", () => {
  it("devolve erro quando não há clientId", async () => {
    const original = import.meta.env.VITE_LINKEDIN_CLIENT_ID;
    import.meta.env.VITE_LINKEDIN_CLIENT_ID = "";
    try {
      const result = await buildAuthorizeRedirect({ clientId: "", redirectUri: "http://localhost/callback" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain("client_id");
      }
    } finally {
      import.meta.env.VITE_LINKEDIN_CLIENT_ID = original;
    }
  });

  it("usa VITE_LINKEDIN_CLIENT_ID do ambiente quando não passado no config", async () => {
    const result = await buildAuthorizeRedirect({ redirectUri: "http://localhost/callback" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const url = new URL(result.url);
      expect(url.searchParams.get("client_id")).toBe(import.meta.env.VITE_LINKEDIN_CLIENT_ID);
    }
  });

  it("devolve URL com state e response_type=code quando há clientId", async () => {
    const result = await buildAuthorizeRedirect({
      clientId: "test-client-123",
      redirectUri: "http://localhost/oauth/callback",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const url = new URL(result.url);
      expect(url.searchParams.get("response_type")).toBe("code");
      expect(url.searchParams.get("client_id")).toBe("test-client-123");
      expect(url.searchParams.get("state")).toBe(result.state);
      expect(url.searchParams.has("code_challenge")).toBe(false);
      expect(result.verifier).toBeTruthy();
    }
  });

  it("inclui code_challenge apenas quando usePkce é explicitamente true", async () => {
    const result = await buildAuthorizeRedirect({
      clientId: "test-client-123",
      redirectUri: "http://localhost/oauth/callback",
      usePkce: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const url = new URL(result.url);
      expect(url.searchParams.get("code_challenge")).toBeTruthy();
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    }
  });

  it("usa o clientId do config em vez do env", async () => {
    const result = await buildAuthorizeRedirect({
      clientId: "explicit-client",
      redirectUri: "http://localhost/callback",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const url = new URL(result.url);
      expect(url.searchParams.get("client_id")).toBe("explicit-client");
    }
  });

  it("inclui w_member_social, openid, profile e email no parâmetro scope", async () => {
    const result = await buildAuthorizeRedirect({
      clientId: "test-client-scopes",
      redirectUri: "http://localhost/callback",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const url = new URL(result.url);
      const scopeParam = url.searchParams.get("scope");
      expect(scopeParam).toBeTruthy();
      const scopes = scopeParam!.split(" ");
      expect(scopes).toContain("w_member_social");
      expect(scopes).toContain("openid");
      expect(scopes).toContain("profile");
      expect(scopes).toContain("email");
    }
  });

  it("resolve redirectUri padrão da Edge Function do Supabase quando VITE_SUPABASE_URL existe", async () => {
    const originalUrl = process.env.VITE_SUPABASE_URL;
    process.env.VITE_SUPABASE_URL = "https://example.supabase.co";
    try {
      const result = await buildAuthorizeRedirect({
        clientId: "test-client",
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        const url = new URL(result.url);
        expect(url.searchParams.get("redirect_uri")).toBe("https://example.supabase.co/functions/v1/linkedin-oauth-callback");
      }
    } finally {
      process.env.VITE_SUPABASE_URL = originalUrl;
    }
  });

  it("devolve erro quando VITE_SUPABASE_URL está ausente e nenhum redirectUri foi fornecido (WP-05 / F8)", async () => {
    const originalMeta = import.meta.env.VITE_SUPABASE_URL;
    const originalProc = process.env.VITE_SUPABASE_URL;
    import.meta.env.VITE_SUPABASE_URL = "";
    delete process.env.VITE_SUPABASE_URL;
    try {
      const result = await buildAuthorizeRedirect({
        clientId: "test-client",
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain("VITE_SUPABASE_URL");
      }
    } finally {
      import.meta.env.VITE_SUPABASE_URL = originalMeta;
      if (originalProc !== undefined) {
        process.env.VITE_SUPABASE_URL = originalProc;
      }
    }
  });

  it("faz fallback para a Edge Function linkedin-oauth-callback?action=config quando VITE_LINKEDIN_CLIENT_ID falta no frontend", async () => {
    resetLinkedInClientIdCache();
    const originalClientId = import.meta.env.VITE_LINKEDIN_CLIENT_ID;
    const originalSupaUrl = import.meta.env.VITE_SUPABASE_URL;
    import.meta.env.VITE_LINKEDIN_CLIENT_ID = "";
    import.meta.env.VITE_SUPABASE_URL = "https://example.supabase.co";

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe(
        "https://example.supabase.co/functions/v1/linkedin-oauth-callback?action=config",
      );
      return new Response(JSON.stringify({ clientId: "srv-li-client-777" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const result = await buildAuthorizeRedirect();
      expect(result.ok).toBe(true);
      if (result.ok) {
        const url = new URL(result.url);
        expect(url.searchParams.get("client_id")).toBe("srv-li-client-777");
        expect(url.searchParams.get("redirect_uri")).toBe(
          "https://example.supabase.co/functions/v1/linkedin-oauth-callback",
        );
      }
    } finally {
      vi.unstubAllGlobals();
      resetLinkedInClientIdCache();
      import.meta.env.VITE_LINKEDIN_CLIENT_ID = originalClientId;
      import.meta.env.VITE_SUPABASE_URL = originalSupaUrl;
    }
  });
});

describe("persistOAuthStateBeforeRedirect", () => {
  it("sem cliente Supabase configurado (demo / offline), devolve ok: true", async () => {
    const authService = await import("./authService");
    const spy = vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
    try {
      const result = await persistOAuthStateBeforeRedirect({
        workspaceId: "00000000-0000-4000-8000-000000000001",
        state: "test-state",
        verifier: "test-verifier",
      });
      expect(result.ok).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("com cliente Supabase, insere nova linha em integration_connections com status pending", async () => {
    const authService = await import("./authService");
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    const selectMock = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    });
    const fromMock = vi.fn((table: string) => {
      if (table === "integration_connections") {
        return {
          select: selectMock,
          insert: insertMock,
        };
      }
      return {};
    });

    const fakeClient = { from: fromMock } as unknown as ReturnType<typeof authService.getSupabaseClient>;
    const spy = vi.spyOn(authService, "getSupabaseClient").mockReturnValue(fakeClient);

    try {
      const result = await persistOAuthStateBeforeRedirect({
        workspaceId: "00000000-0000-4000-8000-000000000001",
        state: "state-123",
        verifier: "verifier-456",
      });

      expect(result.ok).toBe(true);
      expect(fromMock).toHaveBeenCalledWith("integration_connections");
      expect(insertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          workspace_id: "00000000-0000-4000-8000-000000000001",
          provider: "linkedin",
          status: "pending",
          oauth_state: "state-123",
          code_verifier: "verifier-456",
          token_ref: null,
        }),
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("com cliente Supabase e conexão existente, atualiza a linha existente", async () => {
    const authService = await import("./authService");
    const updateEqMock = vi.fn().mockResolvedValue({ error: null });
    const updateMock = vi.fn().mockReturnValue({ eq: updateEqMock });
    const selectMock = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: { id: "conn-existing-id" }, error: null }),
        }),
      }),
    });
    const fromMock = vi.fn((table: string) => {
      if (table === "integration_connections") {
        return {
          select: selectMock,
          update: updateMock,
        };
      }
      return {};
    });

    const fakeClient = { from: fromMock } as unknown as ReturnType<typeof authService.getSupabaseClient>;
    const spy = vi.spyOn(authService, "getSupabaseClient").mockReturnValue(fakeClient);

    try {
      const result = await persistOAuthStateBeforeRedirect({
        workspaceId: "00000000-0000-4000-8000-000000000001",
        state: "state-updated",
        verifier: "verifier-updated",
      });

      expect(result.ok).toBe(true);
      expect(updateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "pending",
          oauth_state: "state-updated",
          code_verifier: "verifier-updated",
          token_ref: null,
        }),
      );
      expect(updateEqMock).toHaveBeenCalledWith("id", "conn-existing-id");
    } finally {
      spy.mockRestore();
    }
  });
});