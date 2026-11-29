import type { PendingOperation } from "@ghost/sync";

/**
 * LEAK-01 / OUTBOX-01 — Persistência transitória de outbox em `sessionStorage`.
 *
 * - Sobrevive a F5 na mesma aba (`sessionStorage`), isolado por dono (`ghost.outbox.v2:<uid>`).
 * - Nunca persiste payloads de conteúdo/histórias em `localStorage` (sobrevivência limitada à aba e TTL de 30 min).
 * - Limpa proativamente chaves legadas `ghost.outbox.v1:<uid>` em `localStorage` na leitura e na purga.
 */
export const OUTBOX_SESSION_PREFIX = "ghost.outbox.v2:";
export const LEGACY_OUTBOX_LOCAL_PREFIX = "ghost.outbox.v1:";
export const OUTBOX_JOURNAL_TTL_MS = 30 * 60 * 1000;
export const OUTBOX_JOURNAL_CAP = 500;

export interface OutboxJournalEnvelope {
  expiresAt: number;
  entries: PendingOperation[];
}

function resolveSessionStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
    if (typeof sessionStorage !== "undefined") {
      return sessionStorage;
    }
    const globalStorage = (globalThis as unknown as { sessionStorage?: Storage }).sessionStorage;
    return globalStorage ?? null;
  } catch {
    return null;
  }
}

function resolveLocalStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== "undefined") {
      return localStorage;
    }
    const globalStorage = (globalThis as unknown as { localStorage?: Storage }).localStorage;
    return globalStorage ?? null;
  } catch {
    return null;
  }
}

export function sessionJournalKeyFor(owner: string | null): string {
  return OUTBOX_SESSION_PREFIX + (owner ?? "anon");
}

export function legacyLocalJournalKeyFor(owner: string | null): string {
  return LEGACY_OUTBOX_LOCAL_PREFIX + (owner ?? "anon");
}

/**
 * Remove chaves legadas `ghost.outbox.v1:<uid>` do `localStorage` para garantir
 * que payloads de conteúdo/histórias não permanecem em disco entre sessões.
 */
export function purgeLegacyLocalOutbox(owner: string | null): void {
  const ls = resolveLocalStorage();
  if (!ls) return;

  try {
    ls.removeItem(legacyLocalJournalKeyFor(owner));

    // Também remove quaisquer outras chaves residuais `ghost.outbox.v1:*` em localStorage.
    const keysToRemove: string[] = [];
    for (let i = 0; i < ls.length; i += 1) {
      const key = ls.key(i);
      if (key && key.startsWith(LEGACY_OUTBOX_LOCAL_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      ls.removeItem(key);
    }
  } catch (e) {
    console.warn("[outbox] falha ao limpar chave legada em localStorage:", e);
  }
}

function isValidPendingOperation(item: unknown): item is PendingOperation {
  if (!item || typeof item !== "object") return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.entity === "string" &&
    typeof candidate.entityId === "string"
  );
}

/**
 * Lê as operações pendentes do dono em `sessionStorage`, validando o TTL de 30 minutos
 * e removendo chaves legadas em `localStorage`.
 */
export function readOutboxJournal(owner: string | null, now = Date.now()): PendingOperation[] {
  purgeLegacyLocalOutbox(owner);

  const ss = resolveSessionStorage();
  if (!ss) return [];

  const key = sessionJournalKeyFor(owner);
  try {
    const raw = ss.getItem(key);
    if (!raw) return [];

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      ss.removeItem(key);
      return [];
    }

    const envelope = parsed as Partial<OutboxJournalEnvelope>;
    if (typeof envelope.expiresAt !== "number" || !Array.isArray(envelope.entries)) {
      ss.removeItem(key);
      return [];
    }

    if (now >= envelope.expiresAt) {
      ss.removeItem(key);
      return [];
    }

    return envelope.entries.filter(isValidPendingOperation);
  } catch (e) {
    console.warn("[outbox] journal ilegível em sessionStorage — a começar com fila vazia:", e);
    try {
      ss.removeItem(key);
    } catch {
      // ignore
    }
    return [];
  }
}

/**
 * Persiste o estado atual da fila em `sessionStorage` com TTL de 30 minutos.
 * Nunca escreve em `localStorage`.
 */
export function writeOutboxJournal(
  owner: string | null,
  entries: ReadonlyArray<PendingOperation>,
  now = Date.now(),
): void {
  const ss = resolveSessionStorage();
  if (!ss) return;

  const key = sessionJournalKeyFor(owner);
  try {
    if (entries.length === 0) {
      ss.removeItem(key);
      return;
    }

    const envelope: OutboxJournalEnvelope = {
      expiresAt: now + OUTBOX_JOURNAL_TTL_MS,
      entries: entries.slice(-OUTBOX_JOURNAL_CAP),
    };
    ss.setItem(key, JSON.stringify(envelope));
  } catch (e) {
    console.warn("[outbox] falha a persistir journal em sessionStorage (continua em memória):", e);
  }
}

/**
 * Purga o journal do utilizador em `sessionStorage` e remove chaves legadas em `localStorage`.
 */
export function purgeOutboxJournal(owner: string | null): void {
  const ss = resolveSessionStorage();
  if (ss) {
    try {
      ss.removeItem(sessionJournalKeyFor(owner));
    } catch (e) {
      console.warn("[outbox] falha a purgar journal em sessionStorage:", e);
    }
  }
  purgeLegacyLocalOutbox(owner);
}
