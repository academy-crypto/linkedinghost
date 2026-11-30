import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = fileURLToPath(
  new URL(
    "../../../supabase/migrations/20260926000000_gate_and_idempotency_hardening.sql",
    import.meta.url,
  ),
);

const RLS_TEST_PATH = fileURLToPath(
  new URL("../../../supabase/tests/database/rls.test.sql", import.meta.url),
);

function normalizeSql(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

describe("20260926000000_gate_and_idempotency_hardening.sql", () => {
  const rawSql = readFileSync(MIGRATION_PATH, "utf8");
  const normalized = normalizeSql(rawSql);

  it("hardens content_gate_guard to validate new.last_gate_result_id and reset draft on body edit", () => {
    expect(normalized).toContain("create or replace function public.content_gate_guard()");
    expect(normalized).toContain("new.body is distinct from old.body");
    expect(normalized).toContain("new.status := 'draft'");
    expect(normalized).toContain("new.last_gate_result_id := null");
    expect(normalized).toContain("if new.last_gate_result_id is null then");
    expect(normalized).toContain("r.id = new.last_gate_result_id");
    expect(normalized).toContain("r.content_item_id = new.id");
    expect(normalized).toContain("r.status = 'approved'");
  });

  it("replaces ai_runs_idempotency_idx with a partial UNIQUE index", () => {
    expect(normalized).toContain("drop index if exists public.ai_runs_idempotency_idx");
    expect(normalized).toContain(
      "create unique index ai_runs_idempotency_idx on public.ai_runs (workspace_id, idempotency_key) where idempotency_key is not null",
    );
  });

  it("enables admin_can_view_all_requests SELECT policy on support_requests for platform admins", () => {
    expect(normalized).toContain(
      'drop policy if exists "admin_can_view_all_requests" on public.support_requests',
    );
    expect(normalized).toContain(
      'create policy "admin_can_view_all_requests" on public.support_requests for select to authenticated using (public.is_platform_admin())',
    );
  });

  it("keeps rls.test.sql select plan(N) synchronized with the exact number of pgTAP assertions", () => {
    const rlsSql = readFileSync(RLS_TEST_PATH, "utf8");
    const planMatch = rlsSql.match(/select\s+plan\((\d+)\)\s*;/i);
    expect(planMatch).not.toBeNull();
    const planned = Number(planMatch![1]);
    const assertionMatches = rlsSql.match(/^\s*select\s+(?:is|ok|isnt|throws_ok|lives_ok)\(/gim) ?? [];
    expect(assertionMatches.length).toBe(planned);
  });
});
