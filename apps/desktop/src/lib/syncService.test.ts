import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { triggerDebouncedSync, startAutoSync, runSync } from "./syncService";
import { MemoryStore } from "./store";
import type { SessionUser } from "./appState";

// mock appState para que o import dinâmico em syncService não falhe nos testes
const setLastSyncMock = vi.fn();
vi.mock("./appState", () => ({
  useAppStore: {
    getState: () => ({
      setLastSync: setLastSyncMock,
    }),
  },
}));

// Helper: cria um contacto com todos os campos obrigatórios
function makeContact(id: string, workspaceId: string, name: string) {
  return {
    id,
    workspaceId,
    name,
    tags: [] as string[],
    lastInteractionAt: null,
  } as const;
}

describe("syncService (Fase 5 — Auto-Sync debounced & periódico)", () => {
  beforeEach(() => {
    setLastSyncMock.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  // Utilizador em modo demo: não tenta ligar ao Supabase real
  const demoUser: SessionUser = {
    id: "usr-demo",
    email: "demo@test.com",
    name: "Demo User",
    demo: true,
    accessToken: undefined,
  };

  // Utilizador real: accessToken presente
  const realUser: SessionUser = {
    id: "usr-real",
    email: "real@test.com",
    name: "Real User",
    demo: false,
    accessToken: "jwt-token-xyz",
  };

  it("executa runSync em modo demo (user.demo=true) sem contactar o Supabase", async () => {
    const store = new MemoryStore();
    await store.upsertContact(makeContact("c-1", "ws-1", "Maria Santos"));

    expect(store.outboxCount).toBe(1);

    const summary = await runSync(store, demoUser);
    expect(summary.demo).toBe(true);
    expect(summary.sent).toBe(1);
    expect(summary.failed).toBe(0);
    expect(store.outboxCount).toBe(0);
  });

  it("runSync com user.demo=false resulta em demo=false — não falha mesmo sem Supabase acessível", async () => {
    const store = new MemoryStore();
    await store.upsertContact(makeContact("c-r", "ws-1", "Real Contact"));

    // SYNCENV-01: antes este teste dependia do .env não-rastreado do checkout
    // ("o env tem Supabase configurado") — partia em worktrees limpos e em CI.
    // Agora emula a configuração explicitamente com uma URL inatingível:
    // demo=false pelo config presente, gateway falha, runSync degrada sem lançar.
    vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:9");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "sync-test-placeholder-key");
    try {
      const summary = await runSync(store, realUser);
      expect(summary.demo).toBe(false);
      // Não lança excepção mesmo que a chamada falhe
      expect(typeof summary.sent).toBe("number");
      expect(typeof summary.failed).toBe("number");
      // MEDIA-04: a primeira mensagem de erro chega ao summary (superfície UI).
      expect(summary.failed).toBe(1);
      expect(typeof summary.error).toBe("string");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("triggerDebouncedSync agrupa mutações e sincroniza após debounce", async () => {
    const store = new MemoryStore();

    // Mutação 1
    await store.upsertContact(makeContact("c-1", "ws-1", "Contacto 1"));
    triggerDebouncedSync(store, () => demoUser, 2000);

    // Antes do debounce expirar: item ainda no outbox
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.outboxCount).toBe(1);

    // Mutação 2 reinicia o debounce
    await store.upsertContact(makeContact("c-2", "ws-1", "Contacto 2"));
    triggerDebouncedSync(store, () => demoUser, 2000);
    expect(store.outboxCount).toBe(2);

    // Avança além dos 2000ms desde a última chamada
    await vi.advanceTimersByTimeAsync(2100);
    expect(store.outboxCount).toBe(0);
  });

  it("startAutoSync reage automaticamente a mutações via subscribeOutbox", async () => {
    const store = new MemoryStore();
    const cleanup = startAutoSync(store, () => demoUser, 60_000);

    // Criar contacto → outbox → subscribeOutbox notifica → debounce 2s
    await store.upsertContact(makeContact("c-crm-1", "ws-1", "Lead CRM"));

    // Antes de 2000ms: ainda não sincronizou
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.outboxCount).toBe(1);

    // Após 2000ms: sync automático
    await vi.advanceTimersByTimeAsync(2000);
    expect(store.outboxCount).toBe(0);

    cleanup();
  });

  it("startAutoSync sincroniza periodicamente a cada intervalMs", async () => {
    const store = new MemoryStore();
    const cleanup = startAutoSync(store, () => demoUser, 5_000);

    // Adiciona item e deixa o debounce expirar
    await store.upsertContact(makeContact("c-p", "ws-1", "Periódico"));
    await vi.advanceTimersByTimeAsync(2500);
    expect(store.outboxCount).toBe(0);

    // Novo item adicionado — não dispara debounce porque cleanup vai ser chamado primeiro
    // Simula manualmente adição ao outbox via upsert
    await store.upsertContact(makeContact("c-p2", "ws-1", "Periódico 2"));
    expect(store.outboxCount).toBe(1);

    // Avança 5s (ciclo periódico)
    await vi.advanceTimersByTimeAsync(5_000);
    expect(store.outboxCount).toBe(0);

    cleanup();
  });

  it("cleanup cancela listeners e timers — sem sync após cleanup", async () => {
    const store = new MemoryStore();
    const cleanup = startAutoSync(store, () => demoUser, 60_000);

    await store.upsertContact(makeContact("c-cancel", "ws-1", "Cancel"));
    expect(store.outboxCount).toBe(1);

    cleanup();

    // Avança tempo além de qualquer debounce ou ciclo periódico
    await vi.advanceTimersByTimeAsync(120_000);
    // Não sincronizou porque cleanup removeu os listeners
    expect(store.outboxCount).toBe(1);
  });

  it("P2-1: não aplica setLastSync se o utilizador ativo mudou durante o ciclo de sync", async () => {
    const store = new MemoryStore();
    await store.upsertContact(makeContact("c-race", "ws-1", "Race Contact"));

    let activeUser: SessionUser | null = demoUser;
    let callCount = 0;
    const getUser = () => {
      callCount += 1;
      // 1ª chamada lê o user do início do ciclo; chamadas seguintes simulam troca de conta/logout
      if (callCount > 1) {
        activeUser = { ...realUser, id: "usr-other" };
      }
      return activeUser;
    };

    triggerDebouncedSync(store, getUser, 500);
    await vi.advanceTimersByTimeAsync(600);
    await Promise.resolve();
    await Promise.resolve();

    expect(setLastSyncMock).not.toHaveBeenCalled();
  });

  it("startAutoSync faz flush imediato (0ms) quando já existem itens pendentes no outbox", async () => {
    const store = new MemoryStore();
    await store.upsertContact(makeContact("c-boot", "ws-1", "Pendente pré-boot"));
    expect(store.outboxCount).toBe(1);

    const cleanup = startAutoSync(store, () => demoUser, 60_000);

    // Sem esperar 2000ms nem 60_000ms: delayMs = 0 dispara no próximo tick de timer
    await vi.advanceTimersByTimeAsync(1);
    expect(store.outboxCount).toBe(0);

    cleanup();
  });
});
