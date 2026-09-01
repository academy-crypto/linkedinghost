import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalStore, type LocalStore } from "../src/index.js";

let dir: string;
let store: LocalStore;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ghost-billing-"));
  store = await openLocalStore({
    dbPath: join(dir, "data", "ghost.db"),
    dataDir: join(dir, "keys"),
  });
});

afterAll(async () => {
  store.close();
  await rm(dir, { recursive: true, force: true });
});

describe("BillingRequestRepository — pedidos de upgrade (planos KZ)", () => {
  it("cria pedido com status pending", async () => {
    const ws = await store.workspaces.create({ name: "billing-test", persona: "P4" });
    const req = await store.billingRequests.create({
      workspaceId: ws.id,
      plan: "silver",
      billingCycle: "monthly",
      paymentMethod: "transferencia",
      paymentRef: "GP-TEST-001",
      amountKz: 9_900,
    });

    expect(req.plan).toBe("silver");
    expect(req.billingCycle).toBe("monthly");
    expect(req.status).toBe("pending");
    expect(req.paymentMethod).toBe("transferencia");
    expect(req.amountKz).toBe(9_900);
    expect(req.decidedBy).toBeNull();
    expect(req.decidedAt).toBeNull();
  });

  it("lista pedidos por workspace", async () => {
    const ws = await store.workspaces.create({ name: "billing-list", persona: "P4" });
    await store.billingRequests.create({ workspaceId: ws.id, plan: "gold", paymentMethod: "multicaixa_express", paymentRef: "GP-002", amountKz: 19_900 });
    await store.billingRequests.create({ workspaceId: ws.id, plan: "silver", paymentMethod: "unitel_money", paymentRef: "GP-003", amountKz: 9_900 });

    const list = await store.billingRequests.list(ws.id);
    expect(list).toHaveLength(2);
  });

  it("altera status (approve/reject)", async () => {
    const ws = await store.workspaces.create({ name: "billing-status", persona: "P4" });
    const req = await store.billingRequests.create({ workspaceId: ws.id, plan: "bronze", paymentMethod: "referencia", paymentRef: "GP-004", amountKz: 4_900 });

    const approved = await store.billingRequests.updateStatus(req.id, "approved", ws.id);
    expect(approved?.status).toBe("approved");
    expect(approved?.decidedBy).toBe(ws.id);
    expect(approved?.decidedAt).toBeTruthy();

    const rejected = await store.billingRequests.updateStatus(req.id, "rejected", ws.id);
    expect(rejected?.status).toBe("rejected");
  });

  it("get devolve null para id inexistente", async () => {
    const got = await store.billingRequests.get("00000000-0000-0000-0000-000000000000");
    expect(got).toBeNull();
  });

  it("isola pedidos entre workspaces", async () => {
    const wsA = await store.workspaces.create({ name: "billing-iso-a", persona: "P4" });
    const wsB = await store.workspaces.create({ name: "billing-iso-b", persona: "P4" });
    await store.billingRequests.create({ workspaceId: wsA.id, plan: "platinum", paymentMethod: "transferencia", paymentRef: "GP-ISO", amountKz: 49_900 });

    expect(await store.billingRequests.list(wsA.id)).toHaveLength(1);
    expect(await store.billingRequests.list(wsB.id)).toHaveLength(0);
  });
});