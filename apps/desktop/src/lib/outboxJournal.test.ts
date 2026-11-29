/**
 * OUTBOX-01 + LEAK-01 — o outbox do MemoryStore sobrevive a F5 em `sessionStorage`
 * com TTL de 30 minutos, encolhe ao sincronizar e NUNCA grava payloads de
 * conteúdo/histórias em `localStorage`. Chaves legadas `ghost.outbox.v1:<uid>`
 * em `localStorage` são limpas proativamente na leitura e no logout.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { MemoryStore } from "./store";
import {
  LEGACY_OUTBOX_LOCAL_PREFIX,
  OUTBOX_JOURNAL_TTL_MS,
  OUTBOX_SESSION_PREFIX,
  type OutboxJournalEnvelope,
} from "./secureOutboxStorage";

function createStorageShim(seed: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(seed));
  const setItemSpy = vi.fn((k: string, v: string) => {
    map.set(k, v);
  });
  const shim: Storage & { setItemSpy: typeof setItemSpy } = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: setItemSpy,
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
    setItemSpy,
  };
  return shim;
}

function installBrowserStorages(opts?: {
  localSeed?: Record<string, string>;
  sessionSeed?: Record<string, string>;
}) {
  const ls = createStorageShim(opts?.localSeed);
  const ss = createStorageShim(opts?.sessionSeed);
  vi.stubGlobal("localStorage", ls);
  vi.stubGlobal("sessionStorage", ss);
  return { ls, ss };
}

const USER_A = "user-aaaaaaaa-0000-0000-0000-00000000000a";
const USER_B = "user-bbbbbbbb-0000-0000-0000-00000000000b";

function sessionOf(id: string): string {
  return JSON.stringify({ id, email: `${id}@test.local`, demo: false });
}

const wsInput = { name: "WS Journal", persona: "P2" as const, ownerId: USER_A };

describe("OUTBOX-01 / LEAK-01: journal de outbox em sessionStorage com TTL e zero escrita em localStorage", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("operações pendentes sobrevivem a F5 via sessionStorage e nunca gravam em localStorage", async () => {
    const { ls, ss } = installBrowserStorages({
      localSeed: { "ghost.session": sessionOf(USER_A) },
    });

    const store1 = new MemoryStore();
    const ws = await store1.createWorkspace(wsInput);
    const story = await store1.createStory({
      workspaceId: ws.id,
      title: "História confidencial",
      context: "Contexto",
      fact: "Facto real",
      categories: ["learning"],
    });
    const pendingBefore = store1.pendingOutbox.map((o) => o.id);
    expect(store1.outboxCount).toBeGreaterThan(0);

    // Zero escritas em localStorage para payloads de outbox
    expect(ls.setItemSpy).not.toHaveBeenCalled();
    expect(ls.getItem(LEGACY_OUTBOX_LOCAL_PREFIX + USER_A)).toBeNull();
    expect(ls.getItem(OUTBOX_SESSION_PREFIX + USER_A)).toBeNull();

    // Journal existe em sessionStorage com envelope e expiresAt
    const rawSession = ss.getItem(OUTBOX_SESSION_PREFIX + USER_A);
    expect(rawSession).toBeTruthy();
    const envelope = JSON.parse(rawSession!) as OutboxJournalEnvelope;
    expect(typeof envelope.expiresAt).toBe("number");
    expect(envelope.entries.length).toBe(store1.outboxCount);

    // F5 na mesma aba: novo MemoryStore recupera a fila a partir do sessionStorage
    const store2 = new MemoryStore();
    const restoredIds = store2.pendingOutbox.map((o) => o.id);
    for (const id of pendingBefore) {
      expect(restoredIds).toContain(id);
    }
    expect(store2.outboxCount).toBe(store1.outboxCount);
    const storyOp = store2.pendingOutbox.find(
      (o) => o.entity === "story_bank_item" && o.entityId === story.id,
    );
    expect(storyOp?.payload).toMatchObject({ title: "História confidencial" });
  });

  it("expira após TTL de 30 minutos e limpa o registo em sessionStorage", async () => {
    vi.useFakeTimers();
    const baseTime = new Date("2026-09-25T10:00:00.000Z");
    vi.setSystemTime(baseTime);

    const { ss } = installBrowserStorages({
      localSeed: { "ghost.session": sessionOf(USER_A) },
    });

    const store1 = new MemoryStore();
    await store1.createWorkspace(wsInput);
    expect(store1.outboxCount).toBeGreaterThan(0);
    expect(ss.getItem(OUTBOX_SESSION_PREFIX + USER_A)).toBeTruthy();

    // Avança 29m59s: ainda válido
    vi.setSystemTime(new Date(baseTime.getTime() + OUTBOX_JOURNAL_TTL_MS - 1_000));
    const storeStillValid = new MemoryStore();
    expect(storeStillValid.outboxCount).toBe(store1.outboxCount);

    // Avança além de 30m: expirado -> devolve vazio e remove chave de sessionStorage
    vi.setSystemTime(new Date(baseTime.getTime() + OUTBOX_JOURNAL_TTL_MS + 1));
    const storeExpired = new MemoryStore();
    expect(storeExpired.outboxCount).toBe(0);
    expect(storeExpired.pendingOutbox).toHaveLength(0);
    expect(ss.getItem(OUTBOX_SESSION_PREFIX + USER_A)).toBeNull();
  });

  it("remove proativamente chave legada ghost.outbox.v1:<uid> em localStorage na leitura e no purge", async () => {
    const legacyPayload = JSON.stringify([{ id: "legacy-op", entity: "story_bank_item", entityId: "s-1", operation: "upsert", payload: { title: "Segredo antigo" } }]);
    const { ls } = installBrowserStorages({
      localSeed: {
        "ghost.session": sessionOf(USER_A),
        [LEGACY_OUTBOX_LOCAL_PREFIX + USER_A]: legacyPayload,
      },
    });

    // Leitura no arranque remove proativamente a chave legada em localStorage
    const store = new MemoryStore();
    expect(ls.getItem(LEGACY_OUTBOX_LOCAL_PREFIX + USER_A)).toBeNull();
    expect(store.outboxCount).toBe(0);

    // Se por algum motivo reaparecer uma chave legada antes do logout, purgeOnLogout limpa-a também
    ls.setItem(LEGACY_OUTBOX_LOCAL_PREFIX + USER_A, legacyPayload);
    ls.setItemSpy.mockClear();
    store.purgeOnLogout();
    expect(ls.getItem(LEGACY_OUTBOX_LOCAL_PREFIX + USER_A)).toBeNull();
    expect(ls.setItemSpy).not.toHaveBeenCalled();
  });

  it("entrada marcada como enviada sai do array E do sessionStorage (sem reenvio, sem starvation)", async () => {
    installBrowserStorages({ localSeed: { "ghost.session": sessionOf(USER_A) } });
    const store = new MemoryStore();
    const ws = await store.createWorkspace(wsInput);

    const before = store.outboxCount;
    expect(before).toBeGreaterThan(0);
    const op = store.pendingOutbox[0]!;
    await store.asOutboxSource().markSent(op.id);

    expect(store.pendingOutbox.find((o) => o.id === op.id)).toBeUndefined();
    expect(store.outboxCount).toBe(before - 1);

    const store2 = new MemoryStore();
    expect(store2.pendingOutbox.find((o) => o.id === op.id)).toBeUndefined();
    expect(store2.outboxCount).toBe(store.outboxCount);
    expect(ws).toBeTruthy();
  });

  it("falhas de rede mantêm as entradas no journal para retry pós-F5", async () => {
    installBrowserStorages({ localSeed: { "ghost.session": sessionOf(USER_A) } });
    const store = new MemoryStore();
    await store.createWorkspace(wsInput);
    const op = store.pendingOutbox[0]!;
    await store.asOutboxSource().markFailed(op.id, "offline");

    const store2 = new MemoryStore();
    expect(store2.pendingOutbox.find((o) => o.id === op.id)).toBeDefined();
  });

  it("isolamento: o journal não vaza entre contas no mesmo browser (USER_A → USER_B)", async () => {
    const { ls, ss } = installBrowserStorages({
      localSeed: { "ghost.session": sessionOf(USER_A) },
    });
    const storeA = new MemoryStore();
    await storeA.createWorkspace(wsInput);
    expect(storeA.outboxCount).toBeGreaterThan(0);

    // logout + login com outro utilizador na mesma aba:
    ls.setItem("ghost.session", sessionOf(USER_B));
    const storeB = new MemoryStore();
    expect(storeB.outboxCount).toBe(0);
    expect(storeB.pendingOutbox.length).toBe(0);

    await storeB.createWorkspace({ ...wsInput, ownerId: USER_B });
    expect(ss.getItem(OUTBOX_SESSION_PREFIX + USER_A)).not.toContain(USER_B);
    expect(ls.getItem(LEGACY_OUTBOX_LOCAL_PREFIX + USER_A)).toBeNull();
    expect(ls.getItem(LEGACY_OUTBOX_LOCAL_PREFIX + USER_B)).toBeNull();
  });

  it("sem sessionStorage/localStorage (SSR/node tests) a store continua funcional e silenciosa", async () => {
    const store = new MemoryStore();
    const ws = await store.createWorkspace(wsInput);
    expect(store.outboxCount).toBeGreaterThan(0);
    expect(ws.id).toBeTruthy();
  });
});

describe("LEAK-01: o journal pertence ao dono da fila, não à sessão do momento", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("store viva ligada a A NÃO escreve a fila de A na chave de B quando a sessão muda", async () => {
    const { ls, ss } = installBrowserStorages({
      localSeed: { "ghost.session": sessionOf(USER_A) },
    });
    const store = new MemoryStore();
    await store.createWorkspace(wsInput);
    const opA = store.pendingOutbox[0]!.id;

    ls.setItem("ghost.session", sessionOf(USER_B));
    store.bindUser(USER_B);

    expect(store.outboxCount).toBe(0);
    expect(store.pendingOutbox.find((o) => o.id === opA)).toBeUndefined();

    const envA = JSON.parse(ss.getItem(OUTBOX_SESSION_PREFIX + USER_A) ?? "{}") as OutboxJournalEnvelope;
    expect(envA.entries.map((o) => o.id)).toContain(opA);

    await store.createWorkspace({ ...wsInput, ownerId: USER_B, name: "WS B" });
    const envB = JSON.parse(ss.getItem(OUTBOX_SESSION_PREFIX + USER_B) ?? "{}") as OutboxJournalEnvelope;
    expect(envB.entries.map((o) => o.id)).not.toContain(opA);
    const envA2 = JSON.parse(ss.getItem(OUTBOX_SESSION_PREFIX + USER_A) ?? "{}") as OutboxJournalEnvelope;
    expect(envA2.entries.map((o) => o.id)).toEqual(envA.entries.map((o) => o.id));
  });

  it("bindUser(utid) reentra: voltar a ligar ao mesmo dono não duplica nem perde entradas", async () => {
    const { ss } = installBrowserStorages({
      localSeed: { "ghost.session": sessionOf(USER_A) },
    });
    const store = new MemoryStore();
    await store.createWorkspace(wsInput);
    const idsBefore = store.pendingOutbox.map((o) => o.id);
    store.bindUser(USER_A);
    expect(store.pendingOutbox.map((o) => o.id)).toEqual(idsBefore);
    store.bindUser(USER_A);
    expect(store.pendingOutbox.map((o) => o.id)).toEqual(idsBefore);
    expect(ss.getItem(OUTBOX_SESSION_PREFIX + USER_A)).toBeTruthy();
  });

  it("troca de dono via bindUser(NOUTRO) preserva o journal do dono anterior em sessionStorage", async () => {
    const { ss } = installBrowserStorages({
      localSeed: { "ghost.session": sessionOf(USER_A) },
    });
    const s1 = new MemoryStore();
    await s1.createWorkspace(wsInput);
    const opId = s1.pendingOutbox[0]!.id;
    const countA = s1.outboxCount;

    s1.bindUser(USER_B);
    const envA = JSON.parse(ss.getItem(OUTBOX_SESSION_PREFIX + USER_A) ?? "{}") as OutboxJournalEnvelope;
    expect(envA.entries.map((o) => o.id)).toContain(opId);
    expect(envA.entries.length).toBe(countA);
  });

  it("logout purga o journal do sessionStorage e remove vestígios legados do localStorage", async () => {
    const { ls, ss } = installBrowserStorages({
      localSeed: {
        "ghost.session": sessionOf(USER_A),
        [LEGACY_OUTBOX_LOCAL_PREFIX + USER_A]: "[]",
      },
    });
    const store = new MemoryStore();
    await store.createWorkspace(wsInput);
    expect(ss.getItem(OUTBOX_SESSION_PREFIX + USER_A)).toBeTruthy();

    store.purgeOnLogout();
    expect(ss.getItem(OUTBOX_SESSION_PREFIX + USER_A)).toBeNull();
    expect(ls.getItem(LEGACY_OUTBOX_LOCAL_PREFIX + USER_A)).toBeNull();
    expect(store.outboxCount).toBe(0);
  });
});
