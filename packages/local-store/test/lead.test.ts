import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalStore, type LocalStore } from "../src/index.js";

let dir: string;
let store: LocalStore;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ghost-lead-"));
  store = await openLocalStore({
    dbPath: join(dir, "data", "ghost.db"),
    dataDir: join(dir, "keys"),
  });
});

afterAll(async () => {
  store.close();
  await rm(dir, { recursive: true, force: true });
});

describe("LeadRepository — funil de captação (Lead Magnet)", () => {
  it("cria lead com defaults (status=new, tier=2, source=manual)", async () => {
    const ws = await store.workspaces.create({ name: "lead-default", persona: "P4" });
    const lead = await store.leads.create({
      workspaceId: ws.id,
      name: "Oportunidade A",
    });

    expect(lead.status).toBe("new");
    expect(lead.tier).toBe(2);
    expect(lead.source).toBe("manual");
    expect(lead.lastContactAt).toBeNull();

    const list = await store.leads.list(ws.id);
    expect(list).toHaveLength(1);
    expect(list[0]?.name).toBe("Oportunidade A");
  });

  it("persiste campos completos (email, company, position, notes, source)", async () => {
    const ws = await store.workspaces.create({ name: "lead-full", persona: "P4" });
    await store.leads.create({
      workspaceId: ws.id,
      name: "João Angola",
      email: "joao@empresa.ao",
      linkedinUrl: "https://www.linkedin.com/in/joao",
      company: "Empresa AO",
      position: "CTO",
      source: "dm_inbound",
      tier: 1,
      notes: "Interessado em concierge",
    });

    const list = await store.leads.list(ws.id);
    const l = list[0];
    expect(l?.email).toBe("joao@empresa.ao");
    expect(l?.company).toBe("Empresa AO");
    expect(l?.position).toBe("CTO");
    expect(l?.source).toBe("dm_inbound");
    expect(l?.tier).toBe(1);
    expect(l?.notes).toBe("Interessado em concierge");
  });

  it("atualiza status e tier (update)", async () => {
    const ws = await store.workspaces.create({ name: "lead-update", persona: "P4" });
    const lead = await store.leads.create({ workspaceId: ws.id, name: "Lead B" });

    const updated = await store.leads.update(lead.id, { status: "qualified", tier: 1 });
    expect(updated?.status).toBe("qualified");
    expect(updated?.tier).toBe(1);

    const list = await store.leads.list(ws.id);
    const first = list[0];
    expect(first?.status).toBe("qualified");
  });

  it("filtra por status e remove", async () => {
    const ws = await store.workspaces.create({ name: "lead-filter", persona: "P4" });
    const a = await store.leads.create({ workspaceId: ws.id, name: "Novo Lead" });
    await store.leads.create({ workspaceId: ws.id, name: "Convertido Lead" });
    await store.leads.update(a.id, { status: "converted" });

    const converted = await store.leads.list(ws.id, "converted");
    expect(converted).toHaveLength(1);
    const c = converted[0];
    expect(c?.name).toBe("Novo Lead");

    await store.leads.remove(a.id);
    expect(await store.leads.list(ws.id)).toHaveLength(1);
  });

  it("stats do funil: total, byStatus e taxa de conversão", async () => {
    const ws = await store.workspaces.create({ name: "lead-stats", persona: "P4" });
    const a = await store.leads.create({ workspaceId: ws.id, name: "L1" });
    await store.leads.create({ workspaceId: ws.id, name: "L2" });
    await store.leads.create({ workspaceId: ws.id, name: "L3" });
    await store.leads.update(a.id, { status: "converted" });

    const stats = store.leads.stats(ws.id);
    expect(stats.total).toBe(3);
    expect(stats.byStatus.converted).toBe(1);
    expect(stats.byStatus.new).toBe(2);
    expect(stats.conversionRate).toBe(33);
  });

  it("isola leads entre workspaces (RLS local)", async () => {
    const wsA = await store.workspaces.create({ name: "lead-iso-a", persona: "P4" });
    const wsB = await store.workspaces.create({ name: "lead-iso-b", persona: "P4" });
    await store.leads.create({ workspaceId: wsA.id, name: "Só do A" });

    expect(await store.leads.list(wsA.id)).toHaveLength(1);
    expect(await store.leads.list(wsB.id)).toHaveLength(0);
  });
});
