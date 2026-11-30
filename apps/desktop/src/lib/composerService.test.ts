// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "./appState";
import * as aiBridge from "./aiBridge";
import * as authService from "./authService";
import {
  adaptPlatformVariant,
  createPublishTargetsForDraft,
  persistContentVariants,
  persistPostMedia,
} from "./composerService";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const ITEM_ID = "22222222-2222-4222-8222-222222222222";
const GATE_ID = "33333333-3333-4333-8333-333333333333";
const CAL_ID = "44444444-4444-4444-8444-444444444444";

describe("composerService", () => {
  beforeEach(() => {
    useAppStore.setState({
      user: { id: "user-1", email: "editor@teste.pt", demo: false, accessToken: "jwt-token" },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe("adaptPlatformVariant", () => {
    it("devolve variante gerada via IA quando aiBridge responde ok", async () => {
      const bridgeSpy = vi.spyOn(aiBridge, "generateWithAiBridge").mockResolvedValue({
        status: "ok",
        text: "Gancho curto para X.\n---\nSegundo ponto concreto.",
        runId: "run-123",
        model: "gemini-2.5-flash",
        promptVersion: "1.2.0",
      });

      const res = await adaptPlatformVariant({
        workspaceId: WS_ID,
        accessToken: "jwt-token",
        sourceBody: "Texto base completo para adaptar.",
        targetPlatform: "x",
        maxChars: 280,
        threadMode: "thread",
      });

      expect(bridgeSpy).toHaveBeenCalledWith({
        workspaceId: WS_ID,
        accessToken: "jwt-token",
        operation: "adapt_platform_variant",
        variables: {
          sourceBody: "Texto base completo para adaptar.",
          targetPlatform: "x",
          maxChars: "280",
          threadMode: "thread",
        },
      });
      expect(res).toEqual({
        text: "Gancho curto para X.\n---\nSegundo ponto concreto.",
        source: "ai",
        model: "gemini-2.5-flash",
        runId: "run-123",
        promptVersion: "1.2.0",
      });
    });

    it("usa fallback determinístico splitTextIntoSegments / flattenThreadBody em offline", async () => {
      vi.spyOn(aiBridge, "generateWithAiBridge").mockResolvedValue({
        status: "offline",
        reason: "no_token",
      });

      const longText = [
        "Primeiro parágrafo detalhado sobre sistemas distribuídos, latência e observabilidade em equipas de engenharia com múltiplas entregas por dia.",
        "Segundo parágrafo com detalhes práticos de revisão assíncrona, redução de incidentes e disciplina arquitetural contínua.",
        "Terceiro parágrafo com pergunta final direta para estimular discussão técnica entre líderes.",
      ].join("\n\n");

      const threadRes = await adaptPlatformVariant({
        workspaceId: WS_ID,
        sourceBody: longText,
        targetPlatform: "x",
        maxChars: 280,
        threadMode: "thread",
      });

      expect(threadRes.source).toBe("fallback");
      expect(threadRes.text).toContain("\n---\n");
      if (threadRes.source === "fallback") {
        expect(threadRes.fallbackReason).toBeTruthy();
      }

      const singleRes = await adaptPlatformVariant({
        workspaceId: WS_ID,
        sourceBody: "Bloco um.\n---\nBloco dois.",
        targetPlatform: "linkedin",
        maxChars: 3000,
        threadMode: "single",
      });

      expect(singleRes.source).toBe("fallback");
      expect(singleRes.text).toBe("Bloco um.\n\nBloco dois.");
    });

    it("usa fallback determinístico em erro recuperável de rede", async () => {
      vi.spyOn(aiBridge, "generateWithAiBridge").mockResolvedValue({
        status: "error",
        code: "network",
        message: "ai-gateway: falha de rede — timeout",
      });

      const res = await adaptPlatformVariant({
        workspaceId: WS_ID,
        accessToken: "jwt-token",
        sourceBody: "Nota curta para Bluesky.",
        targetPlatform: "bluesky",
        maxChars: 300,
        threadMode: "thread",
      });

      expect(res.source).toBe("fallback");
      expect(res.text).toBe("Nota curta para Bluesky.");
      if (res.source === "fallback") {
        expect(res.fallbackReason).toContain("timeout");
        expect(res.errorCode).toBe("error");
      }
    });

    it("propaga aviso claro em unsupported_evidence sem inventar números", async () => {
      vi.spyOn(aiBridge, "generateWithAiBridge").mockResolvedValue({
        status: "error",
        code: "unsupported_evidence",
        message: "Números sem evidência",
        unsupportedNumbers: ["47%", "120k"],
      });

      const res = await adaptPlatformVariant({
        workspaceId: WS_ID,
        accessToken: "jwt-token",
        sourceBody: "Reduzimos incidentes em produção com revisão assíncrona.",
        targetPlatform: "threads",
        maxChars: 500,
        threadMode: "thread",
      });

      expect(res.source).toBe("fallback");
      expect(res.text).toBe("Reduzimos incidentes em produção com revisão assíncrona.");
      expect(res.text).not.toContain("47%");
      expect(res.text).not.toContain("120k");
      if (res.source === "fallback") {
        expect(res.errorCode).toBe("unsupported_evidence");
        expect(res.warning).toContain("47%");
        expect(res.warning).toContain("120k");
      }
    });

    it("propaga aviso claro em quota sem inventar números", async () => {
      vi.spyOn(aiBridge, "generateWithAiBridge").mockResolvedValue({
        status: "error",
        code: "quota",
        message: "quota esgotada",
      });

      const res = await adaptPlatformVariant({
        workspaceId: WS_ID,
        accessToken: "jwt-token",
        sourceBody: "Texto original fiável.",
        targetPlatform: "mastodon",
        maxChars: 500,
        threadMode: "thread",
      });

      expect(res.source).toBe("fallback");
      expect(res.text).toBe("Texto original fiável.");
      if (res.source === "fallback") {
        expect(res.errorCode).toBe("quota");
        expect(res.warning?.toLowerCase()).toContain("quota");
      }
    });
  });

  describe("persistContentVariants", () => {
    it("devolve persisted local quando em modo demo ou sem cliente Supabase", async () => {
      useAppStore.setState({ user: { id: "user-1", email: "e@t.pt", demo: true } });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);

      const res = await persistContentVariants(WS_ID, ITEM_ID, [
        { platform: "linkedin", body: "Texto LinkedIn" },
        { platform: "x", body: "Texto X" },
      ]);

      expect(res).toEqual({ persisted: "local", count: 2 });
    });

    it("faz upsert em public.content_variants com onConflict content_item_id,platform em cloud real", async () => {
      const selectMock = vi.fn().mockResolvedValue({
        data: [
          { id: "var-li", platform: "linkedin" },
          { id: "var-x", platform: "x" },
        ],
        error: null,
      });
      const upsertMock = vi.fn().mockReturnValue({ select: selectMock });
      const fromMock = vi.fn().mockReturnValue({ upsert: upsertMock });

      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        from: fromMock,
      } as unknown as ReturnType<typeof authService.getSupabaseClient>);

      const res = await persistContentVariants(
        WS_ID,
        ITEM_ID,
        [
          { platform: "linkedin", body: "Texto LinkedIn", optionsJson: { adapted: true } },
          { platform: "x", body: "Texto X", optionsJson: { threadMode: "thread" } },
        ],
        GATE_ID,
      );

      expect(fromMock).toHaveBeenCalledWith("content_variants");
      expect(upsertMock).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            workspace_id: WS_ID,
            content_item_id: ITEM_ID,
            platform: "linkedin",
            body: "Texto LinkedIn",
            options_json: { adapted: true },
            gate_result_id: GATE_ID,
          }),
          expect.objectContaining({
            workspace_id: WS_ID,
            content_item_id: ITEM_ID,
            platform: "x",
            body: "Texto X",
            options_json: { threadMode: "thread" },
            gate_result_id: GATE_ID,
          }),
        ],
        { onConflict: "content_item_id,platform" },
      );
      expect(res).toEqual({
        persisted: "cloud",
        count: 2,
        variantIds: { linkedin: "var-li", x: "var-x" },
      });
    });
  });

  describe("createPublishTargetsForDraft", () => {
    it("recusa por guardrail RF-05 quando gatePassed é false", async () => {
      const getClientSpy = vi.spyOn(authService, "getSupabaseClient");

      await expect(
        createPublishTargetsForDraft(WS_ID, {
          contentItemId: ITEM_ID,
          platforms: ["linkedin", "x"],
          gatePassed: false,
        }),
      ).rejects.toThrow(/RF-05/i);

      expect(getClientSpy).not.toHaveBeenCalled();
    });

    it("em modo local/demo devolve contagem local sem tocar em Supabase", async () => {
      useAppStore.setState({ user: { id: "user-1", email: "e@t.pt", demo: true } });
      vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);

      const res = await createPublishTargetsForDraft(WS_ID, {
        contentItemId: ITEM_ID,
        platforms: ["linkedin", "x"],
        gatePassed: true,
        scheduledFor: "2026-12-01T09:30:00.000Z",
      });

      expect(res).toEqual({
        created: 2,
        missingPlatforms: [],
        mode: "local",
      });
    });

    it("em cloud real consulta integration_connections ativas e cria publish_targets reportando plataformas em falta", async () => {
      const connRows = [
        { id: "conn-li", provider: "linkedin", status: "connected" },
      ];
      const inMock = vi.fn().mockResolvedValue({ data: connRows, error: null });
      const eqStatusMock = vi.fn().mockReturnValue({ in: inMock });
      const eqWsMock = vi.fn().mockReturnValue({ eq: eqStatusMock });
      const selectConnMock = vi.fn().mockReturnValue({ eq: eqWsMock });

      const upsertTargetsMock = vi.fn().mockResolvedValue({ error: null });

      const fromMock = vi.fn((table: string) => {
        if (table === "integration_connections") {
          return { select: selectConnMock };
        }
        if (table === "publish_targets") {
          return { upsert: upsertTargetsMock };
        }
        throw new Error(`unexpected table ${table}`);
      });

      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        from: fromMock,
      } as unknown as ReturnType<typeof authService.getSupabaseClient>);

      const res = await createPublishTargetsForDraft(WS_ID, {
        contentItemId: ITEM_ID,
        platforms: ["linkedin", "x"],
        gatePassed: true,
        calendarEntryId: CAL_ID,
        scheduledFor: "2026-12-01T09:30:00.000Z",
        variantIds: { linkedin: "var-li", x: "var-x" },
      });

      expect(fromMock).toHaveBeenCalledWith("integration_connections");
      expect(eqWsMock).toHaveBeenCalledWith("workspace_id", WS_ID);
      expect(eqStatusMock).toHaveBeenCalledWith("status", "connected");
      expect(inMock).toHaveBeenCalledWith("provider", ["linkedin", "x"]);

      expect(fromMock).toHaveBeenCalledWith("publish_targets");
      expect(upsertTargetsMock).toHaveBeenCalledWith([
        {
          workspace_id: WS_ID,
          content_item_id: ITEM_ID,
          calendar_entry_id: CAL_ID,
          connection_id: "conn-li",
          variant_id: "var-li",
          status: "scheduled",
          scheduled_for: "2026-12-01T09:30:00.000Z",
        },
      ]);

      expect(res).toEqual({
        created: 1,
        missingPlatforms: ["x"],
        mode: "cloud",
      });
    });

    it("usa status pending quando não há scheduledFor (publicação imediata)", async () => {
      const inMock = vi.fn().mockResolvedValue({
        data: [{ id: "conn-bsky", provider: "bluesky", status: "connected" }],
        error: null,
      });
      const upsertTargetsMock = vi.fn().mockResolvedValue({ error: null });
      const fromMock = vi.fn((table: string) => {
        if (table === "integration_connections") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({ in: inMock }),
              }),
            }),
          };
        }
        return { upsert: upsertTargetsMock };
      });

      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        from: fromMock,
      } as unknown as ReturnType<typeof authService.getSupabaseClient>);

      const res = await createPublishTargetsForDraft(WS_ID, {
        contentItemId: ITEM_ID,
        platforms: ["bluesky"],
        gatePassed: true,
      });

      expect(upsertTargetsMock).toHaveBeenCalledWith([
        expect.objectContaining({
          connection_id: "conn-bsky",
          status: "pending",
          scheduled_for: null,
          calendar_entry_id: null,
        }),
      ]);
      expect(res).toEqual({ created: 1, missingPlatforms: [], mode: "cloud" });
    });
  });

  describe("persistPostMedia", () => {
    it("devolve persisted local em modo demo ou lista vazia sem tocar no Supabase", async () => {
      const getClientSpy = vi.spyOn(authService, "getSupabaseClient");
      const emptyRes = await persistPostMedia(WS_ID, ITEM_ID, []);
      expect(emptyRes.count).toBe(0);
      expect(getClientSpy).not.toHaveBeenCalled();

      useAppStore.setState({ user: { id: "user-1", email: "e@t.pt", demo: true } });
      const demoRes = await persistPostMedia(WS_ID, ITEM_ID, [
        {
          id: "55555555-5555-4555-8555-555555555555",
          name: "video.mp4",
          mime: "video/mp4",
          size: 1024,
          altText: "Demo",
          kind: "video",
        },
      ]);
      expect(demoRes).toEqual({ persisted: "local", count: 1 });
    });

    it("persiste metadados R2 completos em media_items e post_media em cloud real", async () => {
      const upsertMediaMock = vi.fn().mockResolvedValue({ error: null });
      const eqDeleteMock = vi.fn().mockResolvedValue({ error: null });
      const deletePostMediaMock = vi.fn().mockReturnValue({ eq: eqDeleteMock });
      const upsertPostMediaMock = vi.fn().mockResolvedValue({ error: null });

      const fromMock = vi.fn((table: string) => {
        if (table === "media_items") return { upsert: upsertMediaMock };
        if (table === "post_media") {
          return { delete: deletePostMediaMock, upsert: upsertPostMediaMock };
        }
        throw new Error(`unexpected table ${table}`);
      });

      vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
        from: fromMock,
      } as unknown as ReturnType<typeof authService.getSupabaseClient>);

      const mediaId = "55555555-5555-4555-8555-555555555555";
      const res = await persistPostMedia(WS_ID, ITEM_ID, [
        {
          id: mediaId,
          name: "lancamento.mp4",
          mime: "video/mp4",
          size: 12_500_000,
          altText: "Demonstração do produto",
          kind: "video",
          segmentIndex: 1,
          storageProvider: "r2",
          storageKey: `workspaces/${WS_ID}/media/vid.mp4`,
          coverStorageKey: `workspaces/${WS_ID}/media/cover.jpg`,
          width: 1920,
          height: 1080,
          durationSeconds: 32.4,
          codec: "avc",
          hasAudio: true,
          fastStart: true,
          uploadStatus: "uploaded",
          uploadProgress: 100,
        },
      ]);

      expect(res).toEqual({ persisted: "cloud", count: 1 });
      expect(upsertMediaMock).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            id: mediaId,
            workspace_id: WS_ID,
            kind: "other",
            mime: "video/mp4",
            original_name: "lancamento.mp4",
            size: 12_500_000,
            remote_url: `workspaces/${WS_ID}/media/vid.mp4`,
          }),
        ],
        { onConflict: "id" },
      );
      expect(eqDeleteMock).toHaveBeenCalledWith("post_id", ITEM_ID);
      expect(upsertPostMediaMock).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            workspace_id: WS_ID,
            post_id: ITEM_ID,
            media_id: mediaId,
            position: 0,
            segment_index: 1,
            alt_text: "Demonstração do produto",
            width: 1920,
            height: 1080,
            storage_provider: "r2",
            storage_key: `workspaces/${WS_ID}/media/vid.mp4`,
            cover_storage_key: `workspaces/${WS_ID}/media/cover.jpg`,
            video_meta_json: {
              durationMs: 32400,
              videoCodec: "avc",
              audioCodec: "aac",
              faststart: true,
            },
          }),
        ],
        { onConflict: "post_id,media_id" },
      );
    });
  });
});
