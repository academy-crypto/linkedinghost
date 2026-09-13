import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { applySchema, openLocalStore, SCHEMA_VERSION, type LocalStore } from "../src/index.js";

let dir: string;
let store: LocalStore;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ghost-engagement-"));
  store = await openLocalStore({
    dbPath: join(dir, "data", "ghost.db"),
    dataDir: join(dir, "keys"),
  });
});

afterAll(async () => {
  store.close();
  await rm(dir, { recursive: true, force: true });
});

describe("EngagementRepository — extensão RF-3.1", () => {
  it("persiste saves, longComments e repliedWithin90min no upsert", async () => {
    const ws = await store.workspaces.create({ name: "eng-rf31", persona: "P2" });
    const recordedAt = new Date("2026-08-30T10:00:00.000Z").toISOString();
    await store.engagements.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      contentItemId: crypto.randomUUID(),
      likes: 42,
      comments: 4,
      shares: 2,
      impressions: 1200,
      saves: 7,
      longComments: 1,
      repliedWithin90min: true,
      recordedAt,
    });

    const list = store.engagements.list(ws.id);
    expect(list).toHaveLength(1);
    expect(list[0]!.saves).toBe(7);
    expect(list[0]!.longComments).toBe(1);
    expect(list[0]!.repliedWithin90min).toBe(true);
  });

  it("aplica defaults saves=0, longComments=0, repliedWithin90min=false quando omissos", async () => {
    const ws = await store.workspaces.create({ name: "eng-rf31-default", persona: "P2" });
    const recordedAt = new Date("2026-08-30T11:00:00.000Z").toISOString();
    await store.engagements.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      contentItemId: crypto.randomUUID(),
      likes: 10,
      comments: 0,
      shares: 0,
      impressions: 0,
      recordedAt,
    });

    const list = store.engagements.list(ws.id);
    expect(list[0]!.saves).toBe(0);
    expect(list[0]!.longComments).toBe(0);
    expect(list[0]!.repliedWithin90min).toBe(false);
  });

  it("listByContentItem devolve os novos campos", async () => {
    const ws = await store.workspaces.create({ name: "eng-rf31-item", persona: "P2" });
    const itemId = crypto.randomUUID();
    const recordedAt = new Date("2026-08-30T12:00:00.000Z").toISOString();
    await store.engagements.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      contentItemId: itemId,
      likes: 5,
      comments: 1,
      shares: 0,
      impressions: 100,
      saves: 2,
      longComments: 0,
      repliedWithin90min: false,
      recordedAt,
    });

    const list = store.engagements.listByContentItem(itemId);
    expect(list[0]!.saves).toBe(2);
    expect(list[0]!.longComments).toBe(0);
  });
});

describe("migração incremental de schema (v5 → v11+)", () => {
  it("regista SCHEMA_VERSION >= 11", () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(11);
  });

  it("adiciona as colunas RF-3.1 a uma base criada antes da extensão", () => {
    const db = new DatabaseSync(join(dir, "data", "legacy-v5.db"));
    try {
      // Schema v5: post_engagements sem as colunas novas (saves, long_comments, replied_within_90min).
      db.exec(`
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE workspaces (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          persona TEXT NOT NULL,
          voice_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE post_engagements (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          content_item_id TEXT NOT NULL,
          likes INTEGER NOT NULL DEFAULT 0,
          comments INTEGER NOT NULL DEFAULT 0,
          shares INTEGER NOT NULL DEFAULT 0,
          impressions INTEGER NOT NULL DEFAULT 0,
          recorded_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);

      applySchema((sql) => db.exec(sql));

      const cols = db.prepare(`PRAGMA table_info(post_engagements)`).all() as { name: string }[];
      const names = cols.map((c) => c.name);
      expect(names).toContain("saves");
      expect(names).toContain("long_comments");
      expect(names).toContain("replied_within_90min");

      const version = db
        .prepare(`SELECT value FROM meta WHERE key = 'schema_version'`)
        .get() as { value: string };
      expect(Number(version.value)).toBeGreaterThanOrEqual(11);
    } finally {
      db.close();
    }
  });

  it("é idempotente: aplicar o schema duas vezes não quebra (colunas já existem)", () => {
    const db = new DatabaseSync(join(dir, "data", "idempotent-v6.db"));
    try {
      applySchema((sql) => db.exec(sql));
      expect(() => applySchema((sql) => db.exec(sql))).not.toThrow();
      const cols = db.prepare(`PRAGMA table_info(post_engagements)`).all() as { name: string }[];
      expect(cols.map((c) => c.name)).toContain("saves");
    } finally {
      db.close();
    }
  });
});
