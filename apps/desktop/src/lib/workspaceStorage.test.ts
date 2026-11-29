import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getStoredWorkspace,
  saveStoredWorkspace,
  setStorageAdapter,
  WORKSPACE_STORAGE_KEY,
  LEGACY_WORKSPACE_STORAGE_KEY,
  type WorkspaceWithOptionalOwner,
} from "./workspaceStorage";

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

describe("workspaceStorage (WP-05 / F12 / LEAK-01)", () => {
  let mockStorage: Storage;

  const dummyWorkspace: WorkspaceWithOptionalOwner = {
    id: "ws-test-123",
    name: "Workspace de Teste",
    persona: "P2",
    ownerId: "user-owner-1",
    voice: {
      tone: "direto e confidencial",
      audience: "executivos de banca privada",
      language: "pt-PT",
      volume: "medium",
      preferredHook: "contradiction",
      offLimitsTopics: ["cliente-secreto-lda", "projeto-apollo"],
    },
    profile: {
      niche: "Fintech regulada em Angola",
      audiencePriority: "CFOs de bancos comerciais",
      bannedFramings: ["humble brag"],
      vocabulary: ["disruptivo"],
      evidence: [
        {
          claim: "Redução de latência em liquidação",
          number: "42%",
          source: "Relatório interno Q3",
          date: "2026-08-01",
        },
      ],
    },
    aiQuotaMonthlyTokens: 100_000,
    aiQuotaUsedTokens: 1_250,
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

  it("lê workspace a partir da chave canónica ghost.workspace sem vazar profile nem detalhes sensíveis de voice", () => {
    mockStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(dummyWorkspace));

    const result = getStoredWorkspace();
    expect(result).not.toBeNull();
    expect(result?.id).toBe("ws-test-123");
    expect(result?.name).toBe("Workspace de Teste");
    expect(result?.profile).toBeUndefined();
    expect(result?.voice.offLimitsTopics).toEqual([]);
    expect(result?.voice.audience).toBe("");
  });

  it("saveStoredWorkspace sanitiza o JSON guardado omitindo profile e voice sensível", () => {
    saveStoredWorkspace(dummyWorkspace);

    const raw = mockStorage.getItem(WORKSPACE_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const stored = JSON.parse(raw!) as Record<string, unknown>;

    expect(stored).toEqual({
      id: "ws-test-123",
      name: "Workspace de Teste",
      persona: "P2",
      ownerId: "user-owner-1",
      createdAt: "2026-09-13T10:00:00Z",
      updatedAt: "2026-09-13T10:00:00Z",
      aiQuotaMonthlyTokens: 100_000,
      aiQuotaUsedTokens: 1_250,
    });
    expect(stored.profile).toBeUndefined();
    expect(stored.voice).toBeUndefined();
    expect(raw).not.toContain("Fintech regulada");
    expect(raw).not.toContain("cliente-secreto-lda");
    expect(raw).not.toContain("Relatório interno Q3");
  });

  it("migra-na-leitura de ghost_current_workspace para ghost.workspace de forma sanitizada", () => {
    mockStorage.setItem(LEGACY_WORKSPACE_STORAGE_KEY, JSON.stringify(dummyWorkspace));
    expect(mockStorage.getItem(WORKSPACE_STORAGE_KEY)).toBeNull();

    const result = getStoredWorkspace();
    expect(result).not.toBeNull();
    expect(result?.id).toBe("ws-test-123");

    // Gravou na chave canónica sem profile nem voice sensível
    const canonicalRaw = mockStorage.getItem(WORKSPACE_STORAGE_KEY);
    expect(canonicalRaw).not.toBeNull();
    const canonical = JSON.parse(canonicalRaw!) as Record<string, unknown>;
    expect(canonical.id).toBe("ws-test-123");
    expect(canonical.profile).toBeUndefined();
    expect(canonical.voice).toBeUndefined();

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
