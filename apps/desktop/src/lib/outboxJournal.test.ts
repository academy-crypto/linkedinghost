/**
 * OUTBOX-01 (diagnosing-bugs Fase 5) — o outbox do MemoryStore tem de sobreviver
 * a um F5 e tem de encolher quando as operações são sincronizadas.
 *
 * Causa raiz provada (Fase 0/H3): o outbox era um array Volátil em memória
 * (store.ts:308) — mutações feitas <2s antes de um refresh (debounce do
 * auto-sync) ou durante queda de rede perdiam-se SEM volta, porque a cloud
 * nunca as viu. Além disso `markSent` não removia entradas do array, e
 * `pending()` só lia as primeiras 100 → starvation para além disso.
 *
 * Seam: MemoryStore público (enqueue via mutações de domínio + asOutboxSource),
 * com um shim de localStorage a simular o mesmo browser entre "boot"s.
 * Sem rede, sem Supabase, sem produção.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { MemoryStore } from "./store";

/** Shim mínimo de localStorage (o node environment do vitest não tem). */
function installLocalStorage(seed: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(seed));
  const shim = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
  vi.stubGlobal("localStorage", shim);
  return shim;
}

const USER_A = "user-aaaaaaaa-0000-0000-0000-00000000000a";
const USER_B = "user-bbbbbbbb-0000-0000-0000-00000000000b";

function sessionOf(id: string): string {
  return JSON.stringify({ id, email: `${id}@test.local`, demo: false });
}

const wsInput = { name: "WS Journal", persona: "P2" as const, ownerId: USER_A };

describe("OUTBOX-01: journal de outbox sobrevive a F5 e não ressente entradas", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("operações pendentes são recuperadas por um MemoryStore novo (mesmo utilizador)", async () => {
    installLocalStorage({ "ghost.session": sessionOf(USER_A) });

    const store1 = new MemoryStore();
    const ws = await store1.createWorkspace(wsInput);
    const story = await store1.createStory({
      workspaceId: ws.id,
      title: "t",
      context: "c",
      fact: "f",
      categories: ["learning"],
    });
    const pendingBefore = store1.pendingOutbox.map((o) => o.id);
    expect(store1.outboxCount).toBeGreaterThan(0);

    // F5: tudo o que vive em memória morre; o novo boot reconstrói a partir
    // do journal no localStorage.
    const store2 = new MemoryStore();
    const restoredIds = store2.pendingOutbox.map((o) => o.id);
    for (const id of pendingBefore) {
      expect(restoredIds).toContain(id);
    }
    expect(store2.outboxCount).toBe(store1.outboxCount);
    // as operações restauradas mantêm payload utilizável para o SyncEngine
    const storyOp = store2.pendingOutbox.find((o) => o.entity === "story_bank_item" && o.entityId === story.id);
    expect(storyOp?.payload).toMatchObject({ title: "t" });
  });

  it("entrada marcada como enviada sai do array E do journal (sem reenvio, sem starvation)", async () => {
    installLocalStorage({ "ghost.session": sessionOf(USER_A) });
    const store = new MemoryStore();
    const ws = await store.createWorkspace(wsInput);

    const before = store.outboxCount;
    expect(before).toBeGreaterThan(0);
    const op = store.pendingOutbox[0]!;
    await store.asOutboxSource().markSent(op.id);

    // sai do array (fix starvation: pending() deixa de re-ler entradas enviadas)
    expect(store.pendingOutbox.find((o) => o.id === op.id)).toBeUndefined();
    expect(store.outboxCount).toBe(before - 1);

    // e sai do journal — um boot novo não a re-envia
    const store2 = new MemoryStore();
    expect(store2.pendingOutbox.find((o) => o.id === op.id)).toBeUndefined();
    expect(store2.outboxCount).toBe(store.outboxCount);
    expect(ws).toBeTruthy();
  });

  it("falhas de rede mantêm as entradas no journal para retry pós-F5", async () => {
    installLocalStorage({ "ghost.session": sessionOf(USER_A) });
    const store = new MemoryStore();
    await store.createWorkspace(wsInput);
    const op = store.pendingOutbox[0]!;
    await store.asOutboxSource().markFailed(op.id, "offline");

    const store2 = new MemoryStore();
    expect(store2.pendingOutbox.find((o) => o.id === op.id)).toBeDefined();
  });

  it("isolamento: o journal não vaza entre contas no mesmo browser (USER_A → USER_B)", async () => {
    const ls = installLocalStorage({ "ghost.session": sessionOf(USER_A) });
    const storeA = new MemoryStore();
    await storeA.createWorkspace(wsInput);
    expect(storeA.outboxCount).toBeGreaterThan(0);

    // logout + login com outro utilizador NO MESMO browser:
    ls.setItem("ghost.session", sessionOf(USER_B));
    const storeB = new MemoryStore();
    expect(storeB.outboxCount).toBe(0);
    expect(storeB.pendingOutbox.length).toBe(0);

    // e o que o B escrever não contamina o journal do A
    await storeB.createWorkspace({ ...wsInput, ownerId: USER_B });
    expect(ls.getItem("ghost.outbox.v1:" + USER_A)).not.toContain(USER_B);
  });

  it("sem localStorage (SSR/node tests) a store continua funcional e silenciosa", async () => {
    // vi.stubGlobal("localStorage", undefined) — o ambiente node já não o tem
    const store = new MemoryStore();
    const ws = await store.createWorkspace(wsInput);
    expect(store.outboxCount).toBeGreaterThan(0);
    expect(ws.id).toBeTruthy();
  });
});

/**
 * LEAK-01 (code-review 2026-09-14, eixo Spec) — o journal resolvia a chave
 * pela sessão ATUAL DA ESCrita, mas a app usa um MemoryStore singleton que
 * sobrevive à troca de conta na mesma janela (logout sem reload + login B).
 * Resultado: a fila de A (com payloads de dados pessoais) era escrita na
 * chave `ghost.outbox.v1:B` — fuga entre contas exatamente no mecanismo que
 * o comentário prometia impedir. O store também nunca era limpo: B via a
 * memória de A.
 */
describe("LEAK-01: o journal pertence ao dono da fila, não à sessão do momento", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("store viva ligada a A NÃO escreve a fila de A na chave de B quando a sessão muda", async () => {
    const ls = installLocalStorage({ "ghost.session": sessionOf(USER_A) });
    const store = new MemoryStore();
    await store.createWorkspace(wsInput); // dono do store: A
    const opA = store.pendingOutbox[0]!.id;

    // troca de conta SEM reload (App liga bindUser no login de B):
    ls.setItem("ghost.session", sessionOf(USER_B));
    store.bindUser(USER_B);

    // a fila de A desaparece da memória (B não vê dados de A)...
    expect(store.outboxCount).toBe(0);
    expect(store.pendingOutbox.find((o) => o.id === opA)).toBeUndefined();
    // ...mas continua no journal de A, à espera do próximo login de A...
    const journalA = JSON.parse(ls.getItem("ghost.outbox.v1:" + USER_A) ?? "[]") as Array<{ id: string }>;
    expect(journalA.map((o) => o.id)).toContain(opA);

    // e o que B escrever vai só para a chave de B — nunca a de A, nunca com
    // as entradas de A pelo meio.
    await store.createWorkspace({ ...wsInput, ownerId: USER_B, name: "WS B" });
    const journalB = JSON.parse(ls.getItem("ghost.outbox.v1:" + USER_B) ?? "[]") as Array<{ id: string }>;
    expect(journalB.map((o) => o.id)).not.toContain(opA);
    const journalA2 = JSON.parse(ls.getItem("ghost.outbox.v1:" + USER_A) ?? "[]") as Array<{ id: string }>;
    expect(journalA2.map((o) => o.id)).toEqual(journalA.map((o) => o.id));
  });

  it("bindUser(utid) reentra: voltar a ligar ao mesmo dono não duplica nem perde entradas", async () => {
    const ls = installLocalStorage({ "ghost.session": sessionOf(USER_A) });
    const store = new MemoryStore();
    await store.createWorkspace(wsInput);
    const idsBefore = store.pendingOutbox.map((o) => o.id);
    store.bindUser(USER_A); // no-op esperado (mesmo dono)
    expect(store.pendingOutbox.map((o) => o.id)).toEqual(idsBefore);
    store.bindUser(USER_A);
    expect(store.pendingOutbox.map((o) => o.id)).toEqual(idsBefore);
    expect(ls.getItem("ghost.outbox.v1:" + USER_A)).toBeTruthy();
  });

  it("troca de dono via bindUser(NOUTRO) preserva o journal do dono anterior no sítio dele", async () => {
    const ls = installLocalStorage({ "ghost.session": sessionOf(USER_A) });
    const s1 = new MemoryStore();
    await s1.createWorkspace(wsInput);
    const opId = s1.pendingOutbox[0]!.id;
    const countA = s1.outboxCount;

    s1.bindUser(USER_B); // login de B na mesma janela (sem logout purge)
    // o journal de A fica intacto na chave de A — se A voltar, a fila dele está lá
    const journalA = JSON.parse(ls.getItem("ghost.outbox.v1:" + USER_A) ?? "[]") as Array<{ id: string }>;
    expect(journalA.map((o) => o.id)).toContain(opId);
    expect(journalA.length).toBe(countA);
  });

  it("logout purga o journal do browser (dados pessoais não ficam em repouso)", async () => {
    const ls = installLocalStorage({ "ghost.session": sessionOf(USER_A) });
    const store = new MemoryStore();
    await store.createWorkspace(wsInput);
    expect(ls.getItem("ghost.outbox.v1:" + USER_A)).toBeTruthy();

    store.purgeOnLogout();
    expect(ls.getItem("ghost.outbox.v1:" + USER_A)).toBeNull();
    expect(store.outboxCount).toBe(0);
  });
});
