/**
 * Gestão canónica da persistência de workspace no localStorage (WP-05 / F12 / LEAK-01).
 * Chave canónica: `ghost.workspace`.
 * A chave legada `ghost_current_workspace` migra-na-leitura e nunca mais é escrita.
 *
 * LEAK-01: O objeto persistido em `localStorage` é sanitizado para omitir
 * `profile` (nicho, público prioritário, frases banidas, vocabulário, evidências)
 * e detalhes sensíveis de `voice` (tom, audiência, tópicos proibidos). Apenas os
 * metadados operacionais mínimos de routing/quota permanecem no browser.
 */

import { DEFAULT_AI_QUOTA_MONTHLY_TOKENS, DEFAULT_VOICE_CONFIG, type Workspace } from "@ghost/domain";

export const WORKSPACE_STORAGE_KEY = "ghost.workspace";
export const LEGACY_WORKSPACE_STORAGE_KEY = "ghost_current_workspace";

export type WorkspaceWithOptionalOwner = Workspace & { ownerId?: string };

export interface SanitizedStoredWorkspace {
  id: string;
  name: string;
  persona: Workspace["persona"];
  ownerId?: string;
  createdAt: string;
  updatedAt: string;
  aiQuotaMonthlyTokens: number;
  aiQuotaUsedTokens: number;
}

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
 * Projeta apenas os campos não-sensíveis do workspace para persistência em `localStorage`.
 * Omite `profile` e detalhes sensíveis de `voice` (LEAK-01).
 */
export function sanitizeWorkspaceForStorage(workspace: WorkspaceWithOptionalOwner): SanitizedStoredWorkspace {
  const sanitized: SanitizedStoredWorkspace = {
    id: workspace.id,
    name: workspace.name,
    persona: workspace.persona,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
    aiQuotaMonthlyTokens:
      typeof workspace.aiQuotaMonthlyTokens === "number"
        ? workspace.aiQuotaMonthlyTokens
        : DEFAULT_AI_QUOTA_MONTHLY_TOKENS,
    aiQuotaUsedTokens: typeof workspace.aiQuotaUsedTokens === "number" ? workspace.aiQuotaUsedTokens : 0,
  };
  if (typeof workspace.ownerId === "string" && workspace.ownerId.length > 0) {
    sanitized.ownerId = workspace.ownerId;
  }
  return sanitized;
}

function hydrateSanitizedWorkspace(raw: unknown): Workspace | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<SanitizedStoredWorkspace> & Partial<WorkspaceWithOptionalOwner>;
  if (typeof obj.id !== "string" || typeof obj.name !== "string" || typeof obj.persona !== "string") {
    return null;
  }

  return {
    id: obj.id,
    name: obj.name,
    persona: obj.persona,
    voice: { ...DEFAULT_VOICE_CONFIG },
    aiQuotaMonthlyTokens:
      typeof obj.aiQuotaMonthlyTokens === "number" ? obj.aiQuotaMonthlyTokens : DEFAULT_AI_QUOTA_MONTHLY_TOKENS,
    aiQuotaUsedTokens: typeof obj.aiQuotaUsedTokens === "number" ? obj.aiQuotaUsedTokens : 0,
    createdAt: typeof obj.createdAt === "string" ? obj.createdAt : new Date(0).toISOString(),
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date(0).toISOString(),
    ...(typeof obj.ownerId === "string" && obj.ownerId.length > 0 ? { ownerId: obj.ownerId } : {}),
  } as Workspace;
}

/**
 * Lê o workspace persistido usando a chave canónica `ghost.workspace`.
 * Se a chave canónica não existir e a chave legada `ghost_current_workspace` existir,
 * efetua migração-na-leitura já sanitizada: grava em `ghost.workspace`, remove a chave legada
 * e devolve o workspace hidratado sem dados sensíveis (WP-05 / F12 / LEAK-01).
 */
export function getStoredWorkspace(): Workspace | null {
  const storage = getStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      return hydrateSanitizedWorkspace(parsed);
    }

    // Migração-na-leitura da chave legada (F12), já sanitizada (LEAK-01)
    const legacyRaw = storage.getItem(LEGACY_WORKSPACE_STORAGE_KEY);
    if (legacyRaw) {
      const legacyParsed: unknown = JSON.parse(legacyRaw);
      const hydrated = hydrateSanitizedWorkspace(legacyParsed);
      if (hydrated) {
        const sanitized = sanitizeWorkspaceForStorage(legacyParsed as WorkspaceWithOptionalOwner);
        storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(sanitized));
        storage.removeItem(LEGACY_WORKSPACE_STORAGE_KEY);
        return hydrated;
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Persiste (sanitizado) ou remove o workspace no localStorage usando a chave canónica `ghost.workspace`.
 * Nunca escreve na chave legada e limpa qualquer resíduo dela.
 */
export function saveStoredWorkspace(workspace: WorkspaceWithOptionalOwner | null): void {
  const storage = getStorage();
  if (!storage) return;

  try {
    if (workspace) {
      const sanitized = sanitizeWorkspaceForStorage(workspace);
      storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(sanitized));
    } else {
      storage.removeItem(WORKSPACE_STORAGE_KEY);
    }
    // Garante que a chave legada nunca é escrita e qualquer resíduo é limpo
    storage.removeItem(LEGACY_WORKSPACE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** Remove chaves de localStorage associadas a um workspace eliminado. */
export function purgeWorkspaceLocalStorage(workspaceId: string): void {
  const storage = getStorage();
  if (!storage || !workspaceId) return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (!k) continue;
      if (
        k === `ghost.billingNif.${workspaceId}` ||
        k === `ghost_concierge_chat_${workspaceId}` ||
        k === `ghost.mediaAlt.${workspaceId}` ||
        k === `ghost.checklist.dismissed:${workspaceId}` ||
        k.startsWith(`ghost.liExpiryNotified.${workspaceId}.`) ||
        k.startsWith(`ghost:r2-upload:${workspaceId}:`)
      ) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) storage.removeItem(k);
  } catch {
    // ignore
  }
}
