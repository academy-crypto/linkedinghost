import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = fileURLToPath(
  new URL(
    "../../../supabase/migrations/20260923000000_multichannel_publishing_foundation.sql",
    import.meta.url,
  ),
);

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ");
}

function normalizeSql(sql: string): string {
  return stripSqlComments(sql).replace(/\s+/g, " ").trim().toLowerCase();
}

describe("20260923000000_multichannel_publishing_foundation.sql", () => {
  const rawSql = readFileSync(MIGRATION_PATH, "utf8");
  const normalized = normalizeSql(rawSql);

  it("is strictly additive and never drops tables", () => {
    expect(rawSql.length).toBeGreaterThan(500);
    expect(normalized).not.toMatch(/\bdrop\s+table\b/);
    expect(normalized).not.toMatch(/\btruncate\s+table\b/);
  });

  it("enables RLS and defines explicit authenticated and service_role policies on every new table", () => {
    const newTables = [
      "content_variants",
      "publish_targets",
      "workspace_api_keys",
      "scheduler_heartbeats",
    ];

    for (const table of newTables) {
      expect(normalized).toContain(`create table if not exists public.${table}`);
      expect(normalized).toContain(
        `alter table public.${table} enable row level security`,
      );
      expect(normalized).toMatch(
        new RegExp(`create policy [^;]*on public\\.${table}[^;]*to service_role`),
      );
    }
  });

  it("expands integration_connections provider check and adds multi-channel metadata columns idempotently", () => {
    expect(normalized).toContain("pg_constraint");
    expect(normalized).toContain(
      "check (provider in ('linkedin', 'x', 'threads', 'bluesky', 'mastodon'))",
    );

    const expectedColumns = [
      "add column if not exists transport text not null default 'direct'",
      "add column if not exists handle text",
      "add column if not exists display_name text",
      "add column if not exists avatar_url text",
      "add column if not exists instance_url text",
      "add column if not exists meta_json jsonb not null default '{}'::jsonb",
    ];

    for (const clause of expectedColumns) {
      expect(normalized).toContain(clause);
    }

    expect(normalized).toContain("check (transport in ('direct', 'zernio'))");
  });

  it("extends post_media with thread segment, alt_text, dimensions and R2 columns", () => {
    const expectedColumns = [
      "add column if not exists segment_index integer not null default 0",
      "add column if not exists alt_text text",
      "add column if not exists width integer",
      "add column if not exists height integer",
      "add column if not exists storage_provider text not null default 'supabase'",
      "add column if not exists storage_key text",
      "add column if not exists cover_storage_key text",
      "add column if not exists video_meta_json jsonb",
    ];

    for (const clause of expectedColumns) {
      expect(normalized).toContain(clause);
    }

    expect(normalized).toContain("check (segment_index >= 0)");
    expect(normalized).toContain(
      "check (alt_text is null or char_length(alt_text) <= 4086)",
    );
    expect(normalized).toContain("check (width is null or width > 0)");
    expect(normalized).toContain("check (height is null or height > 0)");
    expect(normalized).toContain("check (storage_provider in ('supabase', 'r2'))");
  });

  it("creates content_variants with unique (content_item_id, platform) and workspace-member RLS", () => {
    const start = normalized.indexOf(
      "create table if not exists public.content_variants",
    );
    const end = normalized.indexOf(
      "create table if not exists public.publish_targets",
    );
    const section = normalized.slice(start, end);

    expect(section).toContain(
      "workspace_id uuid not null references public.workspaces (id) on delete cascade",
    );
    expect(section).toContain(
      "content_item_id uuid not null references public.content_items (id) on delete cascade",
    );
    expect(section).toContain(
      "platform text not null check (platform in ('linkedin', 'x', 'threads', 'bluesky', 'mastodon'))",
    );
    expect(section).toContain("body text");
    expect(section).toContain("options_json jsonb not null default '{}'::jsonb");
    expect(section).toContain(
      "gate_result_id uuid references public.content_gate_results (id) on delete set null",
    );
    expect(section).toContain("unique (content_item_id, platform)");
    expect(section).toContain("public.is_workspace_member(workspace_id)");
  });

  it("creates publish_targets, indexes, RF-05 guard trigger, RLS and idempotent backfill", () => {
    const start = normalized.indexOf(
      "create table if not exists public.publish_targets",
    );
    const end = normalized.indexOf(
      "create table if not exists public.workspace_api_keys",
    );
    const section = normalized.slice(start, end);

    for (const status of [
      "pending",
      "scheduled",
      "publishing",
      "processing_media",
      "published",
      "failed",
      "ambiguous",
      "canceled",
    ]) {
      expect(section).toContain(`'${status}'`);
    }

    expect(section).toContain(
      "calendar_entry_id uuid references public.calendar_entries (id) on delete set null",
    );
    expect(section).toContain(
      "connection_id uuid not null references public.integration_connections (id) on delete cascade",
    );
    expect(section).toContain(
      "variant_id uuid references public.content_variants (id) on delete set null",
    );

    // Required indexes
    expect(section).toContain("on public.publish_targets (status, scheduled_for)");
    expect(section).toContain("on public.publish_targets (status, next_retry_at)");
    expect(section).toContain("on public.publish_targets (workspace_id, status)");
    expect(section).toContain("on public.publish_targets (content_item_id)");
    expect(section).toContain(
      "create unique index if not exists publish_targets_calendar_connection_uidx on public.publish_targets (calendar_entry_id, connection_id) where calendar_entry_id is not null",
    );

    // RF-05 trigger
    expect(section).toContain(
      "create or replace function public.enforce_publish_target_rf05_guard()",
    );
    expect(section).toContain("security definer set search_path = public");
    expect(section).toContain("if new.status in ('scheduled', 'publishing')");
    expect(section).toContain("ci.workspace_id = new.workspace_id");
    expect(section).toContain(
      "ci.status in ('approved', 'scheduled', 'published')",
    );
    expect(section).toContain("drop trigger if exists");
    expect(section).toContain(
      "before insert or update on public.publish_targets for each row execute function public.enforce_publish_target_rf05_guard()",
    );

    // RLS
    expect(section).toContain("public.is_workspace_member(workspace_id)");

    // Idempotent backfill
    expect(section).toContain("insert into public.publish_targets");
    expect(section).toContain("from public.calendar_entries ce");
    expect(section).toContain("ic.provider = 'linkedin'");
    expect(section).toContain("where ce.content_item_id is not null");
    expect(section).toContain("when 'draft' then 'pending'");
    expect(section).toContain("when 'published' then 'published'");
    expect(section).toContain("when 'skipped' then 'canceled'");
    expect(section).toContain("on conflict do nothing");
  });

  it("creates workspace_api_keys restricted to workspace approvers and service_role", () => {
    const start = normalized.indexOf(
      "create table if not exists public.workspace_api_keys",
    );
    const end = normalized.indexOf(
      "create table if not exists public.scheduler_heartbeats",
    );
    const section = normalized.slice(start, end);

    expect(section).toContain(
      "created_by uuid references auth.users (id) on delete set null",
    );
    expect(section).toContain("key_hash text not null unique");
    expect(section).toContain(
      "scopes text[] not null default array['read']::text[] check (scopes <@ array['read', 'draft:write', 'schedule:write', 'publish:approved']::text[])",
    );
    expect(section).toContain("public.is_workspace_approver(workspace_id)");
    expect(section).not.toContain("public.is_workspace_member(workspace_id)");
  });

  it("creates scheduler_heartbeats readable only by platform_admins and writable by service_role", () => {
    const start = normalized.indexOf(
      "create table if not exists public.scheduler_heartbeats",
    );
    const section = normalized.slice(start);

    expect(section).toContain("worker_id text primary key");
    expect(section).toContain("last_ok_at timestamptz not null");
    expect(section).toContain("overdue_count integer not null default 0");
    expect(section).toContain("stuck_count integer not null default 0");
    expect(section).toContain(
      "exists ( select 1 from public.platform_admins pa where pa.user_id = auth.uid() )",
    );
  });
});
