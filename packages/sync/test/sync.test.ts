import { describe, expect, it } from "vitest";
import { SyncEngine, type OutboxSource, type PendingOperation } from "../src/sync.js";
import type { CloudGateway } from "../src/gateway.js";
import { toDbRow, tableFor, camelToSnake } from "../src/map.js";

class FakeOutbox implements OutboxSource {
  entries: PendingOperation[] = [];
  sent: string[] = [];
  failed: { id: string; error: string }[] = [];
  failEntities = new Set<string>();

  async pending(): Promise<PendingOperation[]> {
    return [...this.entries];
  }
  async markSent(id: string): Promise<void> {
    this.sent.push(id);
  }
  async markFailed(id: string, error: string): Promise<void> {
    this.failed.push({ id, error });
  }
}

class FakeGateway implements CloudGateway {
  upserts: { table: string; row: Record<string, unknown>; onConflict: string }[] = [];
  deletes: { table: string; id: string }[] = [];
  failTables = new Set<string>();

  async upsert(table: string, row: Record<string, unknown>, onConflict: string): Promise<void> {
    if (this.failTables.has(table)) throw new Error(`erro em ${table}`);
    this.upserts.push({ table, row, onConflict });
  }
  async delete(table: string, id: string): Promise<void> {
    this.deletes.push({ table, id });
  }
}

const WS = "22222222-2222-4222-8222-222222222222";

describe("map (camelCase → snake_case)", () => {
  it("converte chaves camelCase para snake_case com tratamento de siglas", () => {
    expect(camelToSnake("workspaceId")).toBe("workspace_id");
    expect(camelToSnake("lastGateResultId")).toBe("last_gate_result_id");
    expect(camelToSnake("lastDMAt")).toBe("last_dm_at");
    expect(camelToSnake("linkedinSsiRelevance")).toBe("linkedin_ssi_relevance");
  });

  it("omite valores null/undefined no upsert", () => {
    const row = toDbRow({ id: "1", workspaceId: WS, topic: null, body: "x", aiRunId: undefined, lastDMAt: "2026-09-11T12:00:00Z" });
    expect(row).toEqual({ id: "1", workspace_id: WS, body: "x", last_dm_at: "2026-09-11T12:00:00Z" });
  });

  it("mapeia entidades conhecidas e rejeita desconhecidas", () => {
    expect(tableFor("content_item")).toBe("content_items");
    expect(tableFor("contact")).toBe("contacts");
    expect(tableFor("redaction_rule")).toBe("redaction_rules");
    expect(tableFor("keyword_profile")).toBe("keyword_profiles");
    expect(() => tableFor("nao_existe")).toThrow(/desconhecida/);
  });
});

describe("SyncEngine", () => {
  it("faz upsert por entidade com on_conflict no id (idempotente)", async () => {
    const outbox = new FakeOutbox();
    outbox.entries = [
      { id: "o1", operation: "upsert", entity: "content_item", entityId: "c1", payload: { id: "c1", workspaceId: WS, topic: "Tema", status: "draft" } },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);

    const result = await engine.runOnce();

    expect(result.sent).toBe(1);
    expect(result.failed).toBe(0);
    expect(outbox.sent).toEqual(["o1"]);
    expect(gateway.upserts[0]?.table).toBe("content_items");
    expect(gateway.upserts[0]?.onConflict).toBe("id");
    expect(gateway.upserts[0]?.row).toEqual({ id: "c1", workspace_id: WS, topic: "Tema", status: "draft" });
  });

  it("faz delete quando a operação é delete", async () => {
    const outbox = new FakeOutbox();
    outbox.entries = [
      { id: "o2", operation: "delete", entity: "contact", entityId: "ct1", payload: {} },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);

    const result = await engine.runOnce();

    expect(result.sent).toBe(1);
    expect(gateway.deletes).toEqual([{ table: "contacts", id: "ct1" }]);
    expect(gateway.upserts).toHaveLength(0);
  });

  it("marca como falhado e regista o erro quando a cloud falha", async () => {
    const outbox = new FakeOutbox();
    outbox.entries = [
      { id: "o3", operation: "upsert", entity: "contact", entityId: "c2", payload: { id: "c2", workspaceId: WS, name: "Ana" } },
    ];
    const gateway = new FakeGateway();
    gateway.failTables.add("contacts");
    const engine = new SyncEngine(outbox, gateway);

    const result = await engine.runOnce();

    expect(result.sent).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.errors[0]?.entryId).toBe("o3");
    expect(outbox.failed).toHaveLength(1);
    expect(outbox.sent).toHaveLength(0);
  });

  it("usa o entityId como id quando o payload não o traz", async () => {
    const outbox = new FakeOutbox();
    outbox.entries = [
      { id: "o4", operation: "insert", entity: "redaction_rule", entityId: "r1", payload: { workspaceId: WS, forbiddenTerm: "x", substituteTerm: "y" } },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);

    await engine.runOnce();

    expect(gateway.upserts[0]?.row.id).toBe("r1");
  });
});
