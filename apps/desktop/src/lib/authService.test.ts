import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { signIn, signUp } from "./authService";

/**
 * Testes da correção AA-02 (auditoria 2026-09-01):
 * o modo demo nunca deve ser o fallback silencioso — exige VITE_DEMO_MODE=true.
 */

// Vite expõe import.meta.env em runtime; manipulamos as vars por teste.
function setEnv(vars: Record<string, string | undefined>): void {
  const env = import.meta.env as Record<string, string | undefined>;
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
}

describe("authService — modo demo explícito (AA-02)", () => {
  beforeEach(() => {
    // Sem cloud e sem demo por omissão.
    setEnv({ VITE_SUPABASE_URL: undefined, VITE_SUPABASE_ANON_KEY: undefined, VITE_DEMO_MODE: undefined });
  });

  afterEach(() => {
    setEnv({ VITE_SUPABASE_URL: undefined, VITE_SUPABASE_ANON_KEY: undefined, VITE_DEMO_MODE: undefined });
  });

  it("recusa login sem cloud e sem VITE_DEMO_MODE (fallback silencioso eliminado)", async () => {
    const result = await signIn("alice@example.com", "qualquer");
    expect(result.user).toBeNull();
    expect(result.error).toContain("modo demo desativado");
  });

  it("ativa demo apenas com VITE_DEMO_MODE=true", async () => {
    setEnv({ VITE_DEMO_MODE: "true" });
    const result = await signIn("alice@example.com", "qualquer");
    expect(result.error).toBeNull();
    expect(result.user?.demo).toBe(true);
    expect(result.user?.id).toBe("00000000-0000-4000-8000-000000000001");
  });

  it("signUp em modo demo continua a recusar (sem cloud não faz sentido registar)", async () => {
    setEnv({ VITE_DEMO_MODE: "true" });
    const result = await signUp("alice@example.com", "qualquer");
    expect(result.user).toBeNull();
    expect(result.error).toContain("Sem Supabase configurado");
  });

  it("com cloud configurada, signIn não cai no modo demo (tenta Supabase)", async () => {
    setEnv({
      VITE_SUPABASE_URL: "https://example.supabase.co",
      VITE_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.invalido",
    });
    const result = await signIn("alice@example.com", "qualquer");
    // Não é demo: deve tentar Supabase e falhar com erro do servidor/cliente.
    expect(result.user).toBeNull();
    expect(result.error).toBeTruthy();
    expect(result.error).not.toContain("modo demo desativado");
  });
});
