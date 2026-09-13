/**
 * Gestão canónica da persistência de workspace no localStorage (WP-05 / F12).
 * Chave canónica: `ghost.workspace`.
 * A chave legada `ghost_current_workspace` migra-na-leitura e nunca mais é escrita.
 */

import type { Workspace } from "@ghost/domain";

export const WORKSPACE_STORAGE_KEY = "ghost.workspace";
export const LEGACY_WORKSPACE_STORAGE_KEY = "ghost_current_workspace";

let customStorage: Storage | null = null;

/** Permite injetar um Storage customizado (ex: ambiente de testes). */
export function setStorageAdapter(storage: Storage | null): void {
  customStorage = storage;
}

function getStorage(): Storage | null {
  if (customStorage) return customStorage;
  if (typeof window !== "undefined" && window.localStorage) {
    return window.localStorage;
  }
  if (typeof localStorage !== "undefined") {
    return localStorage;
  }
  if (typeof globalThis !== "undefined" && (globalThis as unknown as { localStorage?: Storage }).localStorage) {
    return (globalThis as unknown as { localStorage: Storage }).localStorage;
  }
  return null;
}

/**
 * Lê o workspace persistido usando a chave canónica `ghost.workspace`.
 * Se a chave canónica não existir e a chave legada `ghost_current_workspace` existir,
 * efetua migração-na-leitura: grava em `ghost.workspace`, remove a chave legada
 * e devolve o workspace migrado (WP-05 / F12).
 */
export function getStoredWorkspace(): Workspace | null {
  const storage = getStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Workspace;
      return parsed && typeof parsed.id === "string" ? parsed : null;
    }

    // Migração-na-leitura da chave legada (F12)
    const legacyRaw = storage.getItem(LEGACY_WORKSPACE_STORAGE_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw) as Workspace;
      if (legacyParsed && typeof legacyParsed.id === "string") {
        storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(legacyParsed));
        storage.removeItem(LEGACY_WORKSPACE_STORAGE_KEY);
        return legacyParsed;
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Persiste ou remove o workspace no localStorage usando a chave canónica `ghost.workspace`.
 * Nunca escreve na chave legada e limpa qualquer resíduo dela.
 */
export function saveStoredWorkspace(workspace: Workspace | null): void {
  const storage = getStorage();
  if (!storage) return;

  try {
    if (workspace) {
      storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(workspace));
    } else {
      storage.removeItem(WORKSPACE_STORAGE_KEY);
    }
    // Garante que a chave legada nunca é escrita e qualquer resíduo é limpo
    storage.removeItem(LEGACY_WORKSPACE_STORAGE_KEY);
  } catch {
    // ignore
  }
}
