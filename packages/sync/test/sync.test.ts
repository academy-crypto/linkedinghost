import { describe, expect, it } from "vitest";
import { SyncEngine, type OutboxSource, type PendingOperation } from "../src/sync.js";
import type { CloudGateway } from "../src/gateway.js";
import { toDbRow, fromDbRow, tableFor, camelToSnake, snakeToCamel } from "../src/map.js";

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
  updates: { table: string; id: string; row: Record<string, unknown> }[] = [];
  deletes: { table: string; id: string }[] = [];
  failTables = new Set<string>();

  async upsert(table: string, row: Record<string, unknown>, onConflict: string): Promise<void> {
    if (this.failTables.has(table)) throw new Error(`erro em ${table}`);
    this.upserts.push({ table, row, onConflict });
  }
  async update(table: string, id: string, row: Record<string, unknown>): Promise<void> {
    if (this.failTables.has(table)) throw new Error(`erro em ${table}`);
    this.updates.push({ table, id, row });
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
    expect(camelToSnake("repliedWithin90min")).toBe("replied_within_90min");
    expect(snakeToCamel("workspace_id")).toBe("workspaceId");
    expect(snakeToCamel("last_dm_at")).toBe("lastDMAt");
    expect(snakeToCamel("linkedin_ssi_relevance")).toBe("linkedinSsiRelevance");
    expect(snakeToCamel("replied_within_90min")).toBe("repliedWithin90min");
  });

  it("converte linha Postgres snake_case para payload camelCase do domínio (fromDbRow)", () => {
    const domainObj = fromDbRow({
      id: "1",
      workspace_id: WS,
      replied_within_90min: true,
      last_dm_at: "2026-09-11T12:00:00Z",
    });
    expect(domainObj).toEqual({
      id: "1",
      workspaceId: WS,
      repliedWithin90min: true,
      lastDMAt: "2026-09-11T12:00:00Z",
    });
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
    expect(tableFor("credit_transaction")).toBe("credit_transactions");
    expect(tableFor("post_engagement")).toBe("post_engagements");
    expect(tableFor("reference_document")).toBe("reference_documents");
    expect(tableFor("post_media")).toBe("post_media"); // MEDIA-01 galeria
    expect(tableFor("profile_audit")).toBe("profile_audits");
    expect(tableFor("profile")).toBe("profiles");
    expect(() => tableFor("nao_existe")).toThrow(/desconhecida/);
  });
});

describe("SyncEngine", () => {
  // AUDITORIA 2026-09-20 — DATA-LOSS-01. `profile` é 1:1 com o workspace, e o
  // `id` do domínio muda a cada `saveProfile` (a UI gera um novo a cada
  // onboarding/recalibração). Um onConflict em "id" teria criado uma linha
  // nova por gravação em vez de actualizar a existente.
  it("profile usa on_conflict em workspace_id, não em id (é 1:1 com o workspace)", async () => {
    const outbox = new FakeOutbox();
    outbox.entries = [
      {
        id: "o1",
        operation: "upsert",
        entity: "profile",
        entityId: "profile-id-1",
        payload: { id: "profile-id-1", workspaceId: WS, fullName: "Ana Silva", headline: "CTO" },
      },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);
    await engine.runOnce();

    expect(gateway.upserts[0]?.table).toBe("profiles");
    expect(gateway.upserts[0]?.onConflict).toBe("workspace_id");
  });

  it("duas gravações de profile do mesmo workspace, com ids diferentes, continuam a conflitar por workspace_id", async () => {
    const outbox = new FakeOutbox();
    outbox.entries = [
      {
        id: "o1",
        operation: "upsert",
        entity: "profile",
        entityId: "profile-id-1",
        payload: { id: "profile-id-1", workspaceId: WS, headline: "CTO" },
      },
      {
        id: "o2",
        operation: "upsert",
        entity: "profile",
        entityId: "profile-id-2",
        payload: { id: "profile-id-2", workspaceId: WS, headline: "CTO Sénior" },
      },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);
    await engine.runOnce();

    expect(gateway.upserts.every((u) => u.onConflict === "workspace_id")).toBe(true);
    expect(gateway.upserts[1]?.row.headline).toBe("CTO Sénior");
  });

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

  it("MEDIA-01 galeria: post_media faz flush upsert+delete para a tabela homónima em snake_case", async () => {
    const outbox = new FakeOutbox();
    const rowId = "33333333-3333-4333-8333-333333333333";
    const postId = "44444444-4444-4444-8444-444444444444";
    const mediaId = "55555555-5555-4555-8555-555555555555";
    outbox.entries = [
      {
        id: "pm-1",
        operation: "upsert",
        entity: "post_media",
        entityId: rowId,
        payload: {
          id: rowId,
          workspaceId: WS,
          postId,
          mediaId,
          position: 0,
          createdAt: "2026-09-15T15:00:00Z",
          updatedAt: "2026-09-15T15:00:00Z",
        },
      },
      {
        id: "pm-2",
        operation: "delete",
        entity: "post_media",
        entityId: mediaId,
        payload: {},
      },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);

    const result = await engine.runOnce();

    expect(result.sent).toBe(2);
    expect(gateway.upserts[0]?.table).toBe("post_media");
    expect(gateway.upserts[0]?.row).toMatchObject({
      id: rowId,
      workspace_id: WS,
      post_id: postId,
      media_id: mediaId,
      position: 0,
    });
    expect(gateway.deletes).toEqual([{ table: "post_media", id: mediaId }]);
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

  it("credit_transaction com client_operation_id usa on_conflict em client_operation_id para idempotência de retries", async () => {
    const outbox = new FakeOutbox();
    const clientOpId = "55555555-5555-4555-8555-555555555555";
    outbox.entries = [
      {
        id: "tx-outbox-1",
        operation: "upsert",
        entity: "credit_transaction",
        entityId: "tx-1",
        payload: {
          id: "tx-1",
          workspaceId: WS,
          amount: -5,
          balanceAfter: 95,
          reason: "generate_post",
          clientOperationId: clientOpId,
        },
      },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);

    const result = await engine.runOnce();

    expect(result.sent).toBe(1);
    expect(gateway.upserts).toHaveLength(1);
    expect(gateway.upserts[0]?.table).toBe("credit_transactions");
    expect(gateway.upserts[0]?.onConflict).toBe("client_operation_id");
    expect(gateway.upserts[0]?.row.client_operation_id).toBe(clientOpId);
    expect(gateway.upserts[0]?.row.amount).toBe(-5);

    // Simulação de retry com a mesma operação (mesmo client_operation_id)
    outbox.entries = [
      {
        id: "tx-outbox-1-retry",
        operation: "upsert",
        entity: "credit_transaction",
        entityId: "tx-1",
        payload: {
          id: "tx-1",
          workspaceId: WS,
          amount: -5,
          balanceAfter: 95,
          reason: "generate_post",
          clientOperationId: clientOpId,
        },
      },
    ];

    const retryResult = await engine.runOnce();
    expect(retryResult.sent).toBe(1);
    expect(gateway.upserts).toHaveLength(2);
    // Ambos usam o mesmo onConflict em client_operation_id, garantindo upsert idempotente no Postgres
    expect(gateway.upserts[1]?.onConflict).toBe("client_operation_id");
    expect(gateway.upserts[1]?.row.client_operation_id).toBe(clientOpId);
  });

  it("duas credit_transactions distintas preservam client_operation_ids diferentes", async () => {    const outbox = new FakeOutbox();
    const op1 = "11111111-1111-4111-8111-111111111111";
    const op2 = "22222222-2222-4222-8222-222222222222";
    outbox.entries = [
      {
        id: "o-tx1",
        operation: "upsert",
        entity: "credit_transaction",
        entityId: "tx-1",
        payload: { id: "tx-1", workspaceId: WS, amount: -5, clientOperationId: op1 },
      },
      {
        id: "o-tx2",
        operation: "upsert",
        entity: "credit_transaction",
        entityId: "tx-2",
        payload: { id: "tx-2", workspaceId: WS, amount: -10, clientOperationId: op2 },
      },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);

    const result = await engine.runOnce();

    expect(result.sent).toBe(2);
    expect(gateway.upserts[0]?.row.client_operation_id).toBe(op1);
    expect(gateway.upserts[1]?.row.client_operation_id).toBe(op2);
    expect(gateway.upserts[0]?.row.client_operation_id).not.toBe(gateway.upserts[1]?.row.client_operation_id);
  });

  it("update em workspace usa gateway.update e omite owner_id para permitir gravação por admin", async () => {
    const outbox = new FakeOutbox();
    outbox.entries = [
      {
        id: "o-ws-upd",
        operation: "update",
        entity: "workspace",
        entityId: WS,
        payload: {
          id: WS,
          ownerId: "user-admin",
          name: "Marca Atualizada",
          persona: "P3",
        },
      },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);

    const result = await engine.runOnce();

    expect(result.sent).toBe(1);
    expect(gateway.upserts).toHaveLength(0);
    expect(gateway.updates).toHaveLength(1);
    expect(gateway.updates[0]?.table).toBe("workspaces");
    expect(gateway.updates[0]?.id).toBe(WS);
    expect(gateway.updates[0]?.row.owner_id).toBeUndefined();
    expect(gateway.updates[0]?.row.id).toBeUndefined();
    expect(gateway.updates[0]?.row.name).toBe("Marca Atualizada");
  });

  it("upsert preserva null explícito para limpar campos opcionais na cloud", async () => {
    const outbox = new FakeOutbox();
    outbox.entries = [
      {
        id: "o-contact-null",
        operation: "upsert",
        entity: "contact",
        entityId: "ct-1",
        payload: {
          id: "ct-1",
          workspaceId: WS,
          name: "Maria Silva",
          commentActivityStartedAt: null,
          email: null,
          notes: undefined,
        },
      },
    ];
    const gateway = new FakeGateway();
    const engine = new SyncEngine(outbox, gateway);

    const result = await engine.runOnce();

    expect(result.sent).toBe(1);
    expect(gateway.upserts[0]?.table).toBe("contacts");
    expect(gateway.upserts[0]?.row.comment_activity_started_at).toBeNull();
    expect(gateway.upserts[0]?.row.email).toBeNull();
    expect("notes" in (gateway.upserts[0]?.row ?? {})).toBe(false);
  });
});
