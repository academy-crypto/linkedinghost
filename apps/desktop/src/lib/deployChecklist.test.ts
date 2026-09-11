import { describe, expect, it } from "vitest";
import {
  extractSchemaFromMigrations,
  checkEdgeFunctionColumns,
  checkFrontendEnvVars,
  checkRedirectUri,
  checkVerifyJwtConfig,
  runDeployChecklist,
} from "../../../../scripts/deploy-checklist.mjs";

describe("Checklist de Deploy Automatizado (Fase 8 / Anti-Regressão)", () => {
  it("Regra 1: toda coluna referenciada nas Edge Functions existe no schema das migrations", () => {
    const schema = extractSchemaFromMigrations();
    expect(Object.keys(schema).length).toBeGreaterThan(5);

    // Tabelas críticas verificadas
    expect(schema["workspaces"]).toBeDefined();
    expect(schema["workspaces"]?.has("ai_quota_monthly_tokens")).toBe(true);
    expect(schema["workspaces"]?.has("ai_quota_used_tokens")).toBe(true);

    expect(schema["integration_connections"]).toBeDefined();
    expect(schema["integration_connections"]?.has("expires_at")).toBe(true);
    expect(schema["integration_connections"]?.has("oauth_state")).toBe(true);
    expect(schema["integration_connections"]?.has("code_verifier")).toBe(true);

    const errors = checkEdgeFunctionColumns(undefined, schema);
    expect(errors, JSON.stringify(errors, null, 2)).toEqual([]);
  });

  it("Regra 1 (detector de regressão): falha se uma coluna inexistente for referenciada", () => {
    const fakeSchema = {
      workspaces: new Set(["id", "name"]),
      integration_connections: new Set(["id", "workspace_id"]),
      ai_runs: new Set(["id"]),
    };
    const errors = checkEdgeFunctionColumns(undefined, fakeSchema);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e: { column?: string }) => e.column === "ai_quota_monthly_tokens" || e.column === "expires_at")).toBe(true);
  });

  it("Regra 2: toda variável VITE_* usada em apps/desktop/src consta em .env.example", () => {
    const errors = checkFrontendEnvVars();
    expect(errors, JSON.stringify(errors, null, 2)).toEqual([]);
  });

  it("Regra 3: redirect_uri do front bate literalmente com a Edge Function de callback", () => {
    const errors = checkRedirectUri();
    expect(errors, JSON.stringify(errors, null, 2)).toEqual([]);
  });

  it("Regra 4: cada Edge Function com --no-verify-jwt possui verify_jwt = false em config.toml", () => {
    const errors = checkVerifyJwtConfig();
    expect(errors, JSON.stringify(errors, null, 2)).toEqual([]);
  });

  it("Checklist completo executa e retorna sucesso", () => {
    expect(runDeployChecklist()).toBe(true);
  });
});
