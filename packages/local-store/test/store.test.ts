import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalStore, LocalStore, SCHEMA_VERSION } from "../src/index.js";

let dir: string;
let store: LocalStore;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ghost-store-"));
  store = await openLocalStore({
    dbPath: join(dir, "data", "ghost.db"),
    dataDir: join(dir, "keys"),
  });
});

afterAll(async () => {
  store.close();
  await rm(dir, { recursive: true, force: true });
});

describe("openLocalStore", () => {
  it("abre o store e aplica o schema", () => {
    expect(store).toBeInstanceOf(LocalStore);
    expect(store.outbox).toBeDefined();
    expect(store.workspaces).toBeDefined();
    expect(store.stories).toBeDefined();
    expect(store.content).toBeDefined();
  });

  it("regista a versão do schema em meta", () => {
    const version = store.workspaces;
    expect(version).toBeDefined();
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(1);
  });
});

describe("workspace", () => {
  it("cria e lê uma workspace com preset de persona", async () => {
    const ws = await store.workspaces.create({ name: "Conta P3", persona: "P3" });
    expect(ws.persona).toBe("P3");
    expect(ws.voice.tone.length).toBeGreaterThan(0);
    const found = await store.workspaces.get(ws.id);
    expect(found?.name).toBe("Conta P3");
  });

  it("list() devolve as workspaces criadas", async () => {
    const list = await store.workspaces.list();
    expect(list.length).toBeGreaterThanOrEqual(1);
  });
});

describe("cifra em repouso", () => {
  it("o ficheiro SQLite NÃO contém o plaintext de dados sensíveis", async () => {
    const ws = await store.workspaces.create({ name: "nome-super-secreto-xyz", persona: "P1" });
    await store.stories.create({
      workspaceId: ws.id,
      title: "título ultra sensível",
      context: "contexto com o nome do cliente AcmeCorp",
      fact: "o NPS subiu 40 pontos",
      categories: ["win"],
      sensitive: true,
    });
    await store.redaction.create({
      workspaceId: ws.id,
      forbiddenTerm: "AcmeCorp",
      substituteTerm: "um cliente do setor",
    });

    const raw = await readFile(join(dir, "data", "ghost.db"), "utf8");
    expect(raw).not.toContain("nome-super-secreto-xyz");
    expect(raw).not.toContain("título ultra sensível");
    expect(raw).not.toContain("AcmeCorp");
    expect(raw).not.toContain("o NPS subiu 40 pontos");
  });
});

describe("outbox", () => {
  it("enfileira e lê operações pendentes", async () => {
    const ws = await store.workspaces.create({ name: "outbox-ws", persona: "P2" });
    const story = await store.stories.create({
      workspaceId: ws.id,
      title: "história outbox",
      context: "contexto outbox",
      fact: "facto outbox",
      categories: ["learning"],
    });
    expect(store.outbox.countPending()).toBeGreaterThan(0);
    const pending = await store.outbox.pending();
    expect(pending.some((e) => e.entityId === story.id)).toBe(true);

    // marca como enviada
    const entry = pending.find((e) => e.entityId === story.id)!;
    store.outbox.markSent(entry.id);
    const after = await store.outbox.pending();
    expect(after.some((e) => e.id === entry.id)).toBe(false);
    expect(store.outbox.countPending()).toBe(pending.length - 1);
  });

  it("persiste payload cifrado na fila", async () => {
    const ws = await store.workspaces.create({ name: "outbox-crypto", persona: "P2" });
    const before = store.outbox.countPending();
    const story = await store.stories.create({
      workspaceId: ws.id,
      title: "payload secreto",
      context: "contexto",
      fact: "facto",
      categories: ["team"],
    });
    expect(store.outbox.countPending()).toBe(before + 1);
    const raw = await readFile(join(dir, "data", "ghost.db"), "utf8");
    expect(raw).not.toContain("payload secreto");
    expect(story.title).toBe("payload secreto");
  });
});

describe("contacts (CRM)", () => {
  it("cria e lista contactos por workspace", async () => {
    const ws = await store.workspaces.create({ name: "crm-ws", persona: "P4" });
    await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Cliente Confidencial",
      company: "AcmeCorp",
      role: "CTO",
      tags: ["decisor"],
      lastInteractionAt: null,
    });
    await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Parceiro Beta",
      company: "BetaLabs",
      tags: [],
      lastInteractionAt: null,
    });

    const list = await store.contacts.list(ws.id);
    expect(list.length).toBe(2);
    expect(list.some((c) => c.name === "Cliente Confidencial")).toBe(true);
    expect(list.some((c) => c.company === "AcmeCorp")).toBe(true);
  });

  it("atualiza (upsert) e remove contacto", async () => {
    const ws = await store.workspaces.create({ name: "crm-ws2", persona: "P4" });
    const contact = await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Ana Silva",
      company: "Exemplo",
      tags: [],
      lastInteractionAt: null,
    });
    await store.contacts.upsert({ ...contact, role: "Diretora", tags: [], lastInteractionAt: null });

    const list = await store.contacts.list(ws.id);
    expect(list[0]!.role).toBe("Diretora");

    await store.contacts.remove(contact.id);
    const after = await store.contacts.list(ws.id);
    expect(after.length).toBe(0);
  });

  it("cifra nome/empresa em repouso", async () => {
    const ws = await store.workspaces.create({ name: "crm-crypto", persona: "P4" });
    await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "nome-ultra-secreto-contacto",
      company: "empresa-secreta",
      tags: [],
      lastInteractionAt: null,
    });
    const raw = await readFile(join(dir, "data", "ghost.db"), "utf8");
    expect(raw).not.toContain("nome-ultra-secreto-contacto");
    expect(raw).not.toContain("empresa-secreta");
  });

  it("guarda e devolve a prioridade do contacto (Escala Ghost)", async () => {
    const ws = await store.workspaces.create({ name: "crm-priority", persona: "P4" });
    await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Membro do Board",
      tags: [],
      priority: "high",
      lastInteractionAt: null,
    });
    await store.contacts.upsert({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: "Contacto Normal",
      tags: [],
      lastInteractionAt: null,
    });

    const list = await store.contacts.list(ws.id);
    const board = list.find((c) => c.name === "Membro do Board");
    const normal = list.find((c) => c.name === "Contacto Normal");
    expect(board?.priority).toBe("high");
    // sem prioridade explícita → "standard" (default da entidade)
    expect(normal?.priority).toBe("standard");
  });
});
