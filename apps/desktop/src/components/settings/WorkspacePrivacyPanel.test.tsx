// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DEFAULT_VOICE_CONFIG, type Workspace } from "@ghost/domain";
import WorkspacePrivacyPanel from "./WorkspacePrivacyPanel";
import { useAppStore } from "../../lib/appState";
import { MemoryStore } from "../../lib/store";

const BASE_WS: Workspace = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Consultoria Luanda",
  persona: "P2",
  voice: { ...DEFAULT_VOICE_CONFIG },
  aiQuotaMonthlyTokens: 100_000,
  aiQuotaUsedTokens: 0,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
};

describe("WorkspacePrivacyPanel", () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("exporta JSON v2 incluindo calendarEntries e envia pedido de apagamento na categoria privacidade em modo demo", async () => {
    const store = new MemoryStore();
    store.hydrateWorkspace(BASE_WS);
    await store.upsertCalendarEntry({
      id: "33333333-3333-4333-8333-333333333333",
      workspaceId: BASE_WS.id,
      weekKey: "2026-11-30",
      scheduledFor: "2026-12-03T09:00:00Z",
      topic: "Resumo semanal",
      status: "draft",
      contentItemId: null,
      publishedAt: null,
      publishError: null,
    });

    const calSpy = vi.spyOn(store, "listAllCalendarEntries");
    const billingSpy = vi.spyOn(store, "listBillingRequests");
    const createSupportSpy = vi.spyOn(store, "createSupportRequest");

    // Captura Blob exportado
    const origBlob = globalThis.Blob;
    let capturedJson = "";
    globalThis.Blob = class extends origBlob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        if (Array.isArray(parts) && typeof parts[0] === "string") {
          capturedJson = parts[0];
        }
      }
    } as typeof Blob;
    const origCreateUrl = URL.createObjectURL;
    const origRevokeUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:mock-export");
    URL.revokeObjectURL = vi.fn();

    const user = {
      id: "owner-1",
      email: "owner@consultoria.ao",
      name: "Dono",
      demo: true,
    };

    useAppStore.setState({
      store,
      workspace: BASE_WS,
      user,
      currentUserRole: "owner",
    });

    render(
      <WorkspacePrivacyPanel
        workspace={BASE_WS}
        user={user}
        currentUserRole="owner"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Exportar dados \(JSON\)/i }));

    await waitFor(() => expect(calSpy).toHaveBeenCalledWith(BASE_WS.id));
    expect(billingSpy).toHaveBeenCalledWith(BASE_WS.id);
    const parsed = JSON.parse(capturedJson) as {
      schemaVersion: string;
      calendarEntries: unknown[];
      auditEventsMeta: { limit: number };
    };
    expect(parsed.schemaVersion).toBe("ghost-profile-rgpd-v1");
    expect(parsed.calendarEntries.length).toBe(1);
    expect(parsed.auditEventsMeta.limit).toBe(1000);

    // Submete pedido de apagamento de conta
    fireEvent.change(screen.getByLabelText(/ELIMINAR CONTA/i), {
      target: { value: "ELIMINAR CONTA" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Pedir eliminação da conta/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Sim, enviar pedido/i }));

    await waitFor(() =>
      expect(createSupportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "privacidade",
          workspaceId: BASE_WS.id,
        }),
      ),
    );

    globalThis.Blob = origBlob;
    URL.createObjectURL = origCreateUrl;
    URL.revokeObjectURL = origRevokeUrl;
  });

  it("exporta Acervo Markdown buscando content, keywords, leads, snapshots e workspace.profile", async () => {
    const store = new MemoryStore();
    const wsWithProfile: Workspace = {
      ...BASE_WS,
      profile: {
        niche: "Arquitetura Cloud",
        audiencePriority: "CTOs",
        bannedFramings: ["hype"],
        vocabulary: ["sinergia"],
        evidence: [],
      },
    };
    store.hydrateWorkspace(wsWithProfile);

    const contentSpy = vi.spyOn(store, "listContent");
    const kwSpy = vi.spyOn(store, "getKeywordProfile");
    const leadsSpy = vi.spyOn(store, "listLeads");
    const snapSpy = vi.spyOn(store, "listMaturitySnapshots");

    const origBlob = globalThis.Blob;
    let capturedMd = "";
    globalThis.Blob = class extends origBlob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        if (Array.isArray(parts) && typeof parts[0] === "string") {
          capturedMd = parts[0];
        }
      }
    } as typeof Blob;
    const origCreateUrl = URL.createObjectURL;
    const origRevokeUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:mock-md");
    URL.revokeObjectURL = vi.fn();

    const user = {
      id: "owner-1",
      email: "owner@consultoria.ao",
      name: "Dono",
      demo: true,
    };
    useAppStore.setState({ store, workspace: wsWithProfile, user, currentUserRole: "owner" });

    render(
      <WorkspacePrivacyPanel
        workspace={wsWithProfile}
        user={user}
        currentUserRole="owner"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Exportar Acervo \(Markdown\)/i }));

    await waitFor(() => {
      expect(contentSpy).toHaveBeenCalledWith(wsWithProfile.id);
      expect(kwSpy).toHaveBeenCalledWith(wsWithProfile.id);
      expect(leadsSpy).toHaveBeenCalledWith(wsWithProfile.id);
      expect(snapSpy).toHaveBeenCalledWith(wsWithProfile.id);
    });
    expect(capturedMd).toContain("Arquitetura Cloud");

    globalThis.Blob = origBlob;
    URL.createObjectURL = origCreateUrl;
    URL.revokeObjectURL = origRevokeUrl;
  });
});
