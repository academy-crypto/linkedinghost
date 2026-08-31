import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { applySchema, openLocalStore, SCHEMA_VERSION, type LocalStore } from "../src/index.js";

let dir: string;
let store: LocalStore;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ghost-contact-"));
  store = await openLocalStore({
    dbPath: join(dir, "data", "ghost.db"),
    dataDir: join(dir, "keys"),
  });
});

afterAll(async () => {
  store.close();
  await rm(dir, { recursive: true, force: true });
});

describe("ContactRepository — extensão RF-4.1", () => {
  it("persiste tier, connectionPhase, lastDMAt e commentActivityStartedAt no upsert", async () => {
    const ws = await store.workspaces.create({ name: "crm-rf41", persona: "P4" });
    const lastDMAt = new Date("2026-08-20T10:00:00.000Z").toISOString();
    const startedAt = new Date("2026-08-01T09:00:00.000Z").toISOString();
    await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Cliente Tier 1",
      tags: [],
      lastInteractionAt: null,
      tier: 1,
      connectionPhase: "connect_requested",
      lastDMAt,
      commentActivityStartedAt: startedAt,
    });

    const list = await store.contacts.list(ws.id);
    const c = list.find((x) => x.name === "Cliente Tier 1");
    expect(c).toBeDefined();
    expect(c?.tier).toBe(1);
    expect(c?.connectionPhase).toBe("connect_requested");
    expect(c?.lastDMAt).toBe(lastDMAt);
    expect(c?.commentActivityStartedAt).toBe(startedAt);
  });

  it("aplica defaults tier=2 e connectionPhase=observing quando omissos", async () => {
    const ws = await store.workspaces.create({ name: "crm-rf41-default", persona: "P4" });
    await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Contacto Default",
      tags: [],
      lastInteractionAt: null,
    });

    const list = await store.contacts.list(ws.id);
    const c = list.find((x) => x.name === "Contacto Default");
    expect(c).toBeDefined();
    expect(c?.tier).toBe(2);
    expect(c?.connectionPhase).toBe("observing");
    expect(c?.lastDMAt).toBeNull();
    expect(c?.commentActivityStartedAt).toBeNull();
  });

  it("persiste linkedinSsiRelevance no upsert e devolve-o na leitura", async () => {
    const ws = await store.workspaces.create({ name: "crm-ssi", persona: "P4" });
    await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Contacto SSI 88",
      tags: [],
      lastInteractionAt: null,
      linkedinSsiRelevance: 88,
    });

    const list = await store.contacts.list(ws.id);
    const c = list.find((x) => x.name === "Contacto SSI 88");
    expect(c).toBeDefined();
    expect(c?.linkedinSsiRelevance).toBe(88);
  });

  it("devolve linkedinSsiRelevance indefinido quando a coluna está ausente", async () => {
    const ws = await store.workspaces.create({ name: "crm-ssi-absent", persona: "P4" });
    await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Contacto Sem SSI",
      tags: [],
      lastInteractionAt: null,
    });

    const list = await store.contacts.list(ws.id);
    expect(list[0]?.linkedinSsiRelevance).toBeUndefined();
  });

  it("upsert atualiza os novos campos em contacto existente", async () => {
    const ws = await store.workspaces.create({ name: "crm-rf41-update", persona: "P4" });
    const first = await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Evolução",
      tags: [],
      lastInteractionAt: null,
      tier: 1,
      connectionPhase: "commenting",
      lastDMAt: null,
      commentActivityStartedAt: null,
    });
    await store.contacts.upsert({
      ...first,
      tier: 3,
      connectionPhase: "relationship",
      lastDMAt: new Date("2026-08-21T12:00:00.000Z").toISOString(),
      commentActivityStartedAt: new Date("2026-08-01T09:00:00.000Z").toISOString(),
    });

    const list = await store.contacts.list(ws.id);
    expect(list[0]!.tier).toBe(3);
    expect(list[0]!.connectionPhase).toBe("relationship");
    expect(list[0]!.lastDMAt).not.toBeNull();
    expect(list[0]!.commentActivityStartedAt).not.toBeNull();
  });
});

describe("migração incremental de schema (v4 → v7)", () => {
  it("regista SCHEMA_VERSION = 7", () => {
    expect(SCHEMA_VERSION).toBe(7);
  });

  it("adiciona as colunas RF-4.1 a uma base criada antes da extensão", () => {
    const db = new DatabaseSync(join(dir, "data", "legacy.db"));
    try {
      // Schema v4: contacts sem as colunas novas.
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
        CREATE TABLE contacts (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          company TEXT,
          role TEXT,
          linkedin_url TEXT,
          email TEXT,
          tags_json TEXT NOT NULL DEFAULT '[]',
          priority TEXT NOT NULL DEFAULT 'standard'
            CHECK (priority IN ('standard', 'high', 'critical')),
          notes TEXT,
          last_interaction_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);

      applySchema((sql) => db.exec(sql));

      const cols = db.prepare(`PRAGMA table_info(contacts)`).all() as { name: string }[];
      const names = cols.map((c) => c.name);
      expect(names).toContain("tier");
      expect(names).toContain("connection_phase");
      expect(names).toContain("last_dm_at");
      expect(names).toContain("comment_activity_started_at");
      expect(names).toContain("linkedin_ssi_relevance");

      const version = db
        .prepare(`SELECT value FROM meta WHERE key = 'schema_version'`)
        .get() as { value: string };
      expect(version.value).toBe("7");
    } finally {
      db.close();
    }
  });

  it("é idempotente: aplicar o schema duas vezes não quebra (colunas já existem)", () => {
    const db = new DatabaseSync(join(dir, "data", "idempotent.db"));
    try {
      applySchema((sql) => db.exec(sql));
      // Segunda aplicação: CREATE TABLE IF NOT EXISTS + ALTER TABLE com colunas
      // já presentes têm de ser inócuos (migração idempotente).
      expect(() => applySchema((sql) => db.exec(sql))).not.toThrow();
      const cols = db.prepare(`PRAGMA table_info(contacts)`).all() as { name: string }[];
      const names = cols.map((c) => c.name);
      expect(names).toContain("tier");
      expect(names).toContain("linkedin_ssi_relevance");
      expect(names).toContain("comment_activity_started_at");
    } finally {
      db.close();
    }
  });
});
