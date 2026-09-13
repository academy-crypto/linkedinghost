import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getStoredWorkspace,
  saveStoredWorkspace,
  setStorageAdapter,
  WORKSPACE_STORAGE_KEY,
  LEGACY_WORKSPACE_STORAGE_KEY,
} from "./workspaceStorage";
import type { Workspace } from "@ghost/domain";

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe("workspaceStorage (WP-05 / F12)", () => {
  let mockStorage: Storage;

  const dummyWorkspace: Workspace = {
    id: "ws-test-123",
    name: "Workspace de Teste",
    persona: "P2",
    voice: {
      tone: "direto",
      audience: "executivos",
      language: "pt-PT",
      volume: "medium",
      preferredHook: null,
      offLimitsTopics: [],
    },
    aiQuotaMonthlyTokens: 100_000,
    aiQuotaUsedTokens: 0,
    createdAt: "2026-09-13T10:00:00Z",
    updatedAt: "2026-09-13T10:00:00Z",
  };

  beforeEach(() => {
    mockStorage = createMockStorage();
    setStorageAdapter(mockStorage);
  });

  afterEach(() => {
    setStorageAdapter(null);
  });

  it("lê workspace a partir da chave canónica ghost.workspace", () => {
    mockStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(dummyWorkspace));

    const result = getStoredWorkspace();
    expect(result).not.toBeNull();
    expect(result?.id).toBe("ws-test-123");
    expect(result?.name).toBe("Workspace de Teste");
  });

  it("migra-na-leitura de ghost_current_workspace para ghost.workspace quando a chave canónica não existe", () => {
    mockStorage.setItem(LEGACY_WORKSPACE_STORAGE_KEY, JSON.stringify(dummyWorkspace));
    expect(mockStorage.getItem(WORKSPACE_STORAGE_KEY)).toBeNull();

    const result = getStoredWorkspace();
    expect(result).not.toBeNull();
    expect(result?.id).toBe("ws-test-123");

    // Gravou na chave canónica
    const canonicalRaw = mockStorage.getItem(WORKSPACE_STORAGE_KEY);
    expect(canonicalRaw).not.toBeNull();
    const canonical = JSON.parse(canonicalRaw!);
    expect(canonical.id).toBe("ws-test-123");

    // Limpou a chave legada
    expect(mockStorage.getItem(LEGACY_WORKSPACE_STORAGE_KEY)).toBeNull();
  });

  it("saveStoredWorkspace grava em ghost.workspace e limpa ghost_current_workspace", () => {
    mockStorage.setItem(LEGACY_WORKSPACE_STORAGE_KEY, "legacy-data");

    saveStoredWorkspace(dummyWorkspace);

    expect(mockStorage.getItem(WORKSPACE_STORAGE_KEY)).not.toBeNull();
    expect(mockStorage.getItem(LEGACY_WORKSPACE_STORAGE_KEY)).toBeNull();
  });

  it("saveStoredWorkspace com null remove ghost.workspace e limpa ghost_current_workspace", () => {
    mockStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(dummyWorkspace));
    mockStorage.setItem(LEGACY_WORKSPACE_STORAGE_KEY, "legacy-data");

    saveStoredWorkspace(null);

    expect(mockStorage.getItem(WORKSPACE_STORAGE_KEY)).toBeNull();
    expect(mockStorage.getItem(LEGACY_WORKSPACE_STORAGE_KEY)).toBeNull();
  });

  it("retorna null se não houver workspace guardado nem chave legada", () => {
    expect(getStoredWorkspace()).toBeNull();
  });
});
