// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContentItem, ProfileAudit, Workspace } from "@ghost/domain";

function makeWorkspace(id: string, name = "WS"): Workspace {
  return {
    id,
    name,
    persona: "P2",
    voice: {
      tone: "direto",
      audience: "líderes",
      language: "pt-PT",
      volume: "medium",
      preferredHook: null,
      offLimitsTopics: [],
    },
    aiQuotaMonthlyTokens: 10000,
    aiQuotaUsedTokens: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeDraft(workspaceId: string): { item: ContentItem } {
  return {
    item: {
      id: "draft-1",
      workspaceId,
      type: "post",
      status: "draft",
      topic: "Arquitetura",
      body: "Texto do rascunho.",
      hashtags: [],
      keywordsUsed: [],
      storyBankItemId: null,
      source: "user_written",
      aiRunId: null,
      lastGateResultId: null,
      scheduledFor: null,
      publishedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  };
}

function makeAudit(workspaceId: string): ProfileAudit {
  return {
    id: "audit-1",
    workspaceId,
    profileId: "profile-1",
    status: "completed",
    completenessScore: 80,
    strengths: [],
    weaknesses: [],
    opportunities: [],
    recommendations: [],
    aiRunId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("useAppStore — isolamento de estado por workspace e sessão (P0-6 / P1-8)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it("inicializa isPlatformAdmin como false mesmo se ghost.platformAdmin estiver em localStorage (P1-8)", async () => {
    localStorage.setItem("ghost.platformAdmin", "true");
    const { useAppStore } = await import("./appState");

    expect(useAppStore.getState().isPlatformAdmin).toBe(false);

    useAppStore.getState().setIsPlatformAdmin(true);
    expect(useAppStore.getState().isPlatformAdmin).toBe(true);
    expect(localStorage.getItem("ghost.platformAdmin")).toBeNull();
  });

  it("setWorkspace limpa draft, audit, lastSync e needsWelcome apenas quando muda de workspace", async () => {
    const { useAppStore } = await import("./appState");
    const ws1 = makeWorkspace("ws-1", "Workspace 1");
    const ws1Updated = makeWorkspace("ws-1", "Workspace 1 Editado");
    const ws2 = makeWorkspace("ws-2", "Workspace 2");

    useAppStore.getState().setWorkspace(ws1);
    useAppStore.getState().setDraft(makeDraft(ws1.id));
    useAppStore.getState().setAudit(makeAudit(ws1.id));
    useAppStore.getState().setLastSync({ sent: 2, failed: 0 });
    useAppStore.getState().setNeedsWelcome(true);
    useAppStore.getState().setConciergeTargetTab("package");

    // Atualização do MESMO workspace (ws?.id === state.workspace?.id) preserva o estado ativo
    useAppStore.getState().setWorkspace(ws1Updated);
    expect(useAppStore.getState().workspace?.name).toBe("Workspace 1 Editado");
    expect(useAppStore.getState().draft?.item.id).toBe("draft-1");
    expect(useAppStore.getState().audit?.id).toBe("audit-1");
    expect(useAppStore.getState().lastSync).not.toBeNull();
    expect(useAppStore.getState().needsWelcome).toBe(true);
    expect(useAppStore.getState().conciergeTargetTab).toBe("package");

    // Troca para OUTRO workspace (ws?.id !== state.workspace?.id) limpa tudo
    useAppStore.getState().setWorkspace(ws2);
    expect(useAppStore.getState().workspace?.id).toBe("ws-2");
    expect(useAppStore.getState().draft).toBeNull();
    expect(useAppStore.getState().audit).toBeNull();
    expect(useAppStore.getState().lastSync).toBeNull();
    expect(useAppStore.getState().needsWelcome).toBe(false);
    expect(useAppStore.getState().conciergeTargetTab).toBeNull();

    // Volta a popular e testa setWorkspace(null)
    useAppStore.getState().setDraft(makeDraft(ws2.id));
    useAppStore.getState().setAudit(makeAudit(ws2.id));
    useAppStore.getState().setLastSync({ sent: 1, failed: 1, error: "erro" });
    useAppStore.getState().setNeedsWelcome(true);
    useAppStore.getState().setConciergeTargetTab("chat");

    useAppStore.getState().setWorkspace(null);
    expect(useAppStore.getState().workspace).toBeNull();
    expect(useAppStore.getState().draft).toBeNull();
    expect(useAppStore.getState().audit).toBeNull();
    expect(useAppStore.getState().lastSync).toBeNull();
    expect(useAppStore.getState().needsWelcome).toBe(false);
    expect(useAppStore.getState().conciergeTargetTab).toBeNull();
  });

  it("setUser(null) limpa user, role, isPlatformAdmin, draft, audit, lastSync e needsWelcome", async () => {
    const { useAppStore } = await import("./appState");
    const ws1 = makeWorkspace("ws-1");

    expect(useAppStore.getState().conciergeTargetTab).toBeNull();

    useAppStore.getState().setUser({ id: "u-1", email: "u1@teste.pt", demo: true });
    useAppStore.getState().setWorkspace(ws1);
    useAppStore.getState().setCurrentUserRole("owner");
    useAppStore.getState().setIsPlatformAdmin(true);
    useAppStore.getState().setDraft(makeDraft(ws1.id));
    useAppStore.getState().setAudit(makeAudit(ws1.id));
    useAppStore.getState().setLastSync({ sent: 1, failed: 0 });
    useAppStore.getState().setNeedsWelcome(true);
    useAppStore.getState().setConciergeTargetTab("package");

    useAppStore.getState().setUser(null);

    const s = useAppStore.getState();
    expect(s.user).toBeNull();
    expect(s.currentUserRole).toBeNull();
    expect(s.isPlatformAdmin).toBe(false);
    expect(s.draft).toBeNull();
    expect(s.audit).toBeNull();
    expect(s.lastSync).toBeNull();
    expect(s.needsWelcome).toBe(false);
    expect(s.conciergeTargetTab).toBeNull();
    expect(localStorage.getItem("ghost.session")).toBeNull();
    expect(localStorage.getItem("ghost.role")).toBeNull();
    expect(localStorage.getItem("ghost.platformAdmin")).toBeNull();
  });
});
