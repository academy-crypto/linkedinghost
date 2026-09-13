import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalStore, type LocalStore } from "../src/index.js";

let dir: string;
let store: LocalStore;
let wsId: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ghost-story-"));
  store = await openLocalStore({
    dbPath: join(dir, "ghost.db"),
    dataDir: join(dir, "keys"),
  });
  const ws = await store.workspaces.create({ name: "Conta", persona: "P1" });
  wsId = ws.id;
});

afterAll(async () => {
  store.close();
  await rm(dir, { recursive: true, force: true });
});

async function addStory(workspaceId: string, title: string, sensitive = false) {
  return store.stories.create({
    workspaceId,
    title,
    context: `Contexto de ${title}`,
    fact: `Facto de ${title}`,
    categories: ["learning"],
    sensitive,
  });
}

async function newWorkspace(name: string): Promise<string> {
  const ws = await store.workspaces.create({ name, persona: "P1" });
  return ws.id;
}

describe("StoryRepository", () => {
  it("cria e lista histórias", async () => {
    await addStory(wsId, "Primeiro cliente");
    const list = await store.stories.listByWorkspace(wsId);
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list.some((s) => s.title === "Primeiro cliente")).toBe(true);
  });

  it("RF-06: registar uso incrementa o contador", async () => {
    const story = await addStory(wsId, "Uso contabilizado");
    await store.stories.registerUse(story.id);
    await store.stories.registerUse(story.id);
    const found = await store.stories.get(story.id);
    expect(found?.reuseCount).toBe(2);
    expect(found?.lastUsedAt).not.toBeNull();
  });
});

describe("sugestão de história menos usada (Jornada 4)", () => {
  it("sugere a menos usada primeiro (isolado por workspace)", async () => {
    const isolated = await newWorkspace("sugestão-1");
    const a = await addStory(isolated, "Sugerida raramente");
    const b = await addStory(isolated, "Sugerida muito");
    await store.stories.registerUse(b.id);
    await store.stories.registerUse(b.id);

    const suggested = await store.stories.suggestLeastUsed(isolated, "2026-02-28");
    expect(suggested?.id).toBe(a.id);
  });

  it("guarda de idempotência: não volta a sugerir no mesmo dia", async () => {
    const isolated = await newWorkspace("sugestão-2");
    await addStory(isolated, "Única história");
    const suggested = await store.stories.suggestLeastUsed(isolated, "2026-02-28");
    const again = await store.stories.suggestLeastUsed(isolated, "2026-02-28");
    expect(suggested).not.toBeNull();
    expect(again).toBeNull();
  });

  it("permite sugerir noutro dia (idempotencyKey diferente)", async () => {
    const isolated = await newWorkspace("sugestão-3");
    await addStory(isolated, "Outra história");
    const d1 = await store.stories.suggestLeastUsed(isolated, "2026-02-28");
    const d2 = await store.stories.suggestLeastUsed(isolated, "2026-03-01");
    expect(d1).not.toBeNull();
    expect(d2).not.toBeNull();
  });

  it("não sugere quando não há histórias no workspace", async () => {
    const isolated = await newWorkspace("sugestão-vazia");
    const suggested = await store.stories.suggestLeastUsed(isolated, "2026-02-28");
    expect(suggested).toBeNull();
  });
});
