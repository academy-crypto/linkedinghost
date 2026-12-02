import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore } from "./store";
import * as authService from "./authService";

const OWNER = "11111111-1111-4111-8111-111111111111";

/**
 * AUDITORIA 2026-09-19 — RLS-02.
 *
 * O `SyncEngine` converte todas as operações não-delete num
 * `INSERT ... ON CONFLICT (id) DO UPDATE`. O Postgres avalia o `WITH CHECK` da
 * policy de INSERT sobre a linha PROPOSTA, antes de resolver o conflito, e a
 * policy `workspace_owner_insert` exige `owner_id = auth.uid()`. Sem `owner_id`
 * no payload, a linha proposta trazia `owner_id` nulo, `NULL = auth.uid()` dá
 * NULL, e o resultado era `new row violates row-level security policy for
 * table "workspaces"`.
 */
describe("outbox de workspace — owner_id no payload", () => {
  beforeEach(() => {
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);
  });

  it("createWorkspace leva o ownerId recebido", async () => {
    const store = new MemoryStore();
    store.bindUser(OWNER);
    const ws = await store.createWorkspace({ name: "Marca", persona: "P3", ownerId: OWNER });

    const pending = await store.asOutboxSource().pending();
    const entry = pending.find((o) => o.entity === "workspace" && o.entityId === ws.id);
    expect(entry).toBeDefined();
    expect(entry!.payload.ownerId).toBe(OWNER);
  });

  it("updateWorkspace omite ownerId para não colidir com trigger de proteção quando admin grava", async () => {
    const store = new MemoryStore();
    store.bindUser(OWNER);
    const ws = await store.createWorkspace({ name: "Marca", persona: "P3", ownerId: OWNER });

    await store.updateWorkspace(ws.id, { name: "Marca Nova" });

    const pending = await store.asOutboxSource().pending();
    const updates = pending.filter((o) => o.entity === "workspace" && o.operation === "update");
    expect(updates.length).toBeGreaterThan(0);
    expect(updates[updates.length - 1]!.payload.ownerId).toBeUndefined();
  });

  it("sem dono ligado não inventa um ownerId", async () => {
    const store = new MemoryStore();
    store.bindUser(null);
    const ws = await store.createWorkspace({ name: "Marca", persona: "P3" });
    await store.updateWorkspace(ws.id, { name: "Outra" });

    const pending = await store.asOutboxSource().pending();
    const updates = pending.filter((o) => o.entity === "workspace" && o.operation === "update");
    expect(updates[updates.length - 1]!.payload.ownerId).toBeUndefined();
  });

  it("convidar ou remover membros não enfileira operações impossíveis (OUTBOX-02)", async () => {
    const store = new MemoryStore();
    store.bindUser(OWNER);
    const ws = await store.createWorkspace({ name: "Marca", persona: "P3", ownerId: OWNER });

    await store.inviteMember({ workspaceId: ws.id, email: "novo@exemplo.pt" });

    const pending = await store.asOutboxSource().pending();
    expect(pending.some((o) => o.entity === "workspace_member")).toBe(false);
  });
});
