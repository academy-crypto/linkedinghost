import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalStore, type LocalStore } from "../src/index.js";
import { buildGateResult, runGate, type ContentItem, type GateCheck } from "@ghost/domain";

let dir: string;
let store: LocalStore;
let wsId: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ghost-content-"));
  store = await openLocalStore({
    dbPath: join(dir, "ghost.db"),
    dataDir: join(dir, "keys"),
  });
  const ws = await store.workspaces.create({ name: "Conta", persona: "P2" });
  wsId = ws.id;
});

afterAll(async () => {
  store.close();
  await rm(dir, { recursive: true, force: true });
});

function makeDraft(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: crypto.randomUUID(),
    workspaceId: wsId,
    type: "post",
    status: "draft",
    topic: "Liderança em equipas",
    body: [
      "Achava que liderar equipas era intuitivo — na verdade, é a decisão mais estratégica que tomo.",
      "",
      "Quando entrei na equipa, percebi que a gestão de equipa não se improvisa: cada decisão molda a cultura.",
      "",
      "O resultado aparece quando a liderança é prática e consistente.",
    ].join("\n"),
    structure: {
      hook: "Achava que liderar equipas era intuitivo — na verdade, é a decisão mais estratégica que tomo.",
      development:
        "Quando entrei na equipa, percebi que a gestão de equipa não se improvisa: cada decisão molda a cultura.",
      conclusion: "O resultado aparece quando a liderança é prática e consistente.",
    },
    hashtags: ["#liderança", "#gestão", "#equipas"],
    cta: "Concordas? O que farias diferente na tua equipa?",
    keywordsUsed: ["liderança", "gestão de equipa"],
    storyBankItemId: null,
    source: "ai_generated",
    aiRunId: null,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

const keywordProfile = {
  priorityKeywords: ["liderança", "gestão de equipa", "decisão"],
};
const redactionRules = [{ forbiddenTerm: "AcmeCorp", isActive: true }];

describe("ContentRepository — RF-03", () => {
  it("guarda um draft sem gate", async () => {
    const item = makeDraft();
    await store.content.save(item);
    const found = await store.content.get(item.id);
    expect(found?.status).toBe("draft");
  });

  it("bloqueia sair de draft sem gate aprovado", async () => {
    const item = makeDraft();
    await store.content.save(item);
    await expect(
      store.content.save({ ...item, status: "ready", lastGateResultId: null }),
    ).rejects.toThrow("RF-03");
  });

  it("bloqueia sair de draft com gate que falhou", async () => {
    const item = makeDraft();
    await store.content.save(item);
    const failed: GateCheck[] = [
      { key: "hook_present", passed: false, message: "sem hook" },
    ];
    const failedResult = buildGateResult(item.id, failed);
    await store.content.saveGateResult(failedResult);
    await expect(
      store.content.save({
        ...item,
        status: "ready",
        lastGateResultId: failedResult.id,
      }),
    ).rejects.toThrow("RF-03");
  });

  it("permite ready com gate aprovado (RF-03 positivo)", async () => {
    const item = makeDraft();
    await store.content.save(item);
    const result = runGate({
      content: item,
      keywordProfile,
      redactionRules,
      language: "pt-PT",
    });
    expect(result.status).toBe("approved");
    await store.content.saveGateResult(result);
    await store.content.save({ ...item, status: "ready", lastGateResultId: result.id });
    const found = await store.content.get(item.id);
    expect(found?.status).toBe("ready");
    expect(found?.lastGateResultId).toBe(result.id);
  });
});

describe("ContentRepository — persistência", () => {
  it("round-trip completo de um item aprovado com gate", async () => {
    const item = makeDraft({ topic: "História de equipa" });
    await store.content.save(item);
    const result = runGate({
      content: item,
      keywordProfile,
      redactionRules,
      language: "pt-PT",
    });
    await store.content.saveGateResult(result);
    await store.content.save({ ...item, status: "ready", lastGateResultId: result.id });

    const found = await store.content.get(item.id);
    expect(found?.topic).toBe("História de equipa");
    expect(found?.body).toContain("liderar equipas");
    expect(found?.hashtags).toEqual(item.hashtags);
    const gate = await store.content.getLatestGateResult(item.id);
    expect(gate?.status).toBe("approved");
    expect(gate?.checks).toHaveLength(8);
  });

  it("lista por workspace e estado", async () => {
    const approved = makeDraft();
    await store.content.save(approved);
    const result = runGate({ content: approved, keywordProfile, redactionRules, language: "pt-PT" });
    await store.content.saveGateResult(result);
    await store.content.save({ ...approved, status: "ready", lastGateResultId: result.id });

    const drafts = await store.content.listByWorkspace(wsId, "draft");
    const readies = await store.content.listByWorkspace(wsId, "ready");
    expect(drafts.length).toBeGreaterThanOrEqual(1);
    expect(readies.length).toBeGreaterThanOrEqual(1);
  });
});
