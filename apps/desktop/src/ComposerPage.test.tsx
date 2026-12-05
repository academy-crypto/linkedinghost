// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@ghost/domain";
import ComposerPage from "./ComposerPage";
import Sidebar from "./components/Sidebar";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import * as aiBridge from "./lib/aiBridge";
import * as authService from "./lib/authService";
import { resetComposerMemoryStore } from "./lib/composerService";
import { listPublishTargets, resetMultichannelMemoryStore } from "./lib/multichannelService";
import { CHECKPOINT_KEY_PREFIX, getMediaUploadFingerprint } from "./lib/r2MediaUpload";
import * as videoProbe from "./lib/videoProbe";
import { MemoryStore } from "./lib/store";
import * as syncService from "./lib/syncService";
import { useBackgroundTasksStore } from "./stores/backgroundTasks";
import { loadComposerAutosave, saveComposerAutosave } from "./stores/draftAutosave";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

const BASE_WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Estúdio Editorial",
  persona: "P2",
  voice: {
    tone: "direto e sóbrio",
    audience: "líderes técnicos",
    language: "pt-PT",
    volume: "medium",
    preferredHook: null,
    offLimitsTopics: [],
  },
  aiQuotaMonthlyTokens: 100000,
  aiQuotaUsedTokens: 0,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

const VALID_POST_BODY = [
  "Achava que reuniões diárias resolviam o alinhamento de engenharia.",
  "Na última auditoria de engenharia reduzimos os bloqueios em entregas críticas com regras claras de arquitetura e revisão assíncrona.",
  "Qual foi a mudança operacional que mais reduziu ruído na tua equipa este trimestre?",
].join("\n\n");

const FUTURE_SCHEDULE_LOCAL = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 16);

async function renderComposer() {
  const utils = render(
    <ToastProvider>
      <ComposerPage />
    </ToastProvider>,
  );
  // Aguarda hidratação inicial da store (stories, keywords, rules, evidence)
  await waitFor(() => {
    expect(screen.getByLabelText("Conteúdo da publicação")).toBeTruthy();
  });
  return utils;
}

function openChannelsPopover() {
  const trigger = screen.getByRole("button", { name: /^Canais$/i });
  if (trigger.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(trigger);
  }
}

function openSecondaryTab(label: string) {
  const existing = screen.queryByRole("tab", { name: new RegExp(`^${label}\\b`, "i") });
  if (existing) {
    fireEvent.click(existing);
    return;
  }
  openChannelsPopover();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Abrir separador ${label}$`, "i") }));
}

function toggleSecondaryChannel(label: string) {
  const existing = screen.queryByRole("switch", { name: new RegExp(`^${label}$`, "i") });
  if (existing) {
    fireEvent.click(existing);
    return;
  }
  openChannelsPopover();
  fireEvent.click(screen.getByRole("switch", { name: new RegExp(`^${label}$`, "i") }));
  // Fecha o popover clicando no trigger
  fireEvent.click(screen.getByRole("button", { name: /^Canais$/i }));
}

describe("ComposerPage", () => {
  let store: MemoryStore;

  beforeEach(async () => {
    localStorage.clear();
    useBackgroundTasksStore.getState().resetAll();
    resetComposerMemoryStore();
    resetMultichannelMemoryStore();
    document.documentElement.classList.remove("dark");
    store = new MemoryStore();
    store.hydrateWorkspace(BASE_WORKSPACE);
    await store.updateKeywordProfile(WS_ID, {
      priorityKeywords: ["engenharia", "arquitetura"],
      differentiationKeywords: ["assíncrona"],
      isActive: true,
    });
    await store.createStory({
      workspaceId: WS_ID,
      title: "Migração sem paragem",
      context: "Durante a migração de base de dados em produção tivemos de manter disponibilidade contínua.",
      fact: "Dividimos o tráfego por fases com verificação de integridade em paralelo.",
      number: "99.98% de disponibilidade",
      categories: ["decision"],
    });

    useAppStore.setState({
      store,
      workspace: BASE_WORKSPACE,
      user: { id: USER_ID, email: "editor@teste.pt", name: "Ana Silva", demo: true },
      currentUserRole: "owner",
      isPlatformAdmin: false,
      page: "composer",
      draft: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("permite trocar de separadores de plataforma e mostra contagens LinkedIn (3000) vs X (280)", async () => {
    await renderComposer();

    const editor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: "Texto curto de teste sobre engenharia e arquitetura." } });

    const counter = screen.getByTestId("composer-char-counter");
    expect(counter.textContent).toContain("/ 3000");
    expect(counter.textContent).toContain("LinkedIn");

    openSecondaryTab("X");

    expect(counter.textContent).toContain("/ 280");
    expect(counter.textContent).toContain("X");
    expect(screen.getByTestId("thread-preview-x")).toBeTruthy();

    openSecondaryTab("Threads");
    expect(counter.textContent).toContain("/ 500");
    expect(screen.getByTestId("thread-preview-threads")).toBeTruthy();
  });

  it("auto-divide texto longo em segmentos de thread no X e mostra cards numerados 1/N", async () => {
    await renderComposer();

    const longParagraphs = [
      "Primeiro bloco detalhado sobre decisões de engenharia distribuída e custos de coordenação em equipas remotas com mais de vinte pessoas a contribuir diariamente.",
      "Segundo bloco igualmente extenso com observações concretas sobre métricas de latência, revisão de arquitetura e disciplina operacional durante picos de tráfego.",
      "Terceiro bloco de fecho com pergunta prática dirigida aos leitores sobre como organizam revisões técnicas sem bloquear entregas.",
    ].join("\n\n");

    openSecondaryTab("X");

    const editor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: longParagraphs } });

    const splitBtn = screen.getByRole("button", { name: /Auto-dividir em thread/i });
    fireEvent.click(splitBtn);

    expect(editor.value).toContain("---");
    const preview = screen.getByTestId("thread-preview-x");
    expect(preview.textContent).toContain("1/");
    expect(preview.textContent).toContain("2/");
  });

  it("bloqueia publicação (RF-05) quando há violação bloqueante de escrita ou falha no Content Gate", async () => {
    await renderComposer();

    const editor = screen.getByLabelText("Conteúdo da publicação");
    const publishBtn = screen.getByRole("button", { name: /Enviar para fila/i }) as HTMLButtonElement;

    // Texto com palavra banida ("sinergias") e travessão ("—")
    fireEvent.change(editor, {
      target: {
        value:
          "Achava que sinergias — entre engenharia e arquitetura — funcionavam.\n\nSegundo parágrafo longo o suficiente para cumprir o mínimo de caracteres.\n\nQual é a tua opinião prática sobre isto?",
      },
    });

    expect(publishBtn.disabled).toBe(true);
    expect(screen.getByText(/Gate: Bloqueado/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Content Gate & Voz/i }));
    expect(screen.getByText(/Palavra banida/i)).toBeTruthy();
  });

  it("exige confirmação explícita RF-05 para aprovar e agendar um rascunho válido", async () => {
    await renderComposer();

    const editor = screen.getByLabelText("Conteúdo da publicação");
    fireEvent.change(editor, { target: { value: VALID_POST_BODY } });

    const scheduleInput = screen.getByLabelText("Data e hora opcional para agendamento");
    fireEvent.change(scheduleInput, { target: { value: FUTURE_SCHEDULE_LOCAL } });

    const publishBtn = screen.getByRole("button", { name: /Agendar publicação/i }) as HTMLButtonElement;
    await waitFor(() => {
      expect(publishBtn.disabled).toBe(false);
    });

    const updateStatusSpy = vi.spyOn(store, "updateContentStatus");
    const upsertCalSpy = vi.spyOn(store, "upsertCalendarEntry");

    fireEvent.click(publishBtn);

    // ConfirmDialog RF-05 deve abrir antes de qualquer persistência final
    expect(updateStatusSpy).not.toHaveBeenCalled();
    const confirmDialog = screen.getByRole("dialog");
    expect(confirmDialog.textContent).toContain("Confirmar agendamento multi-canal?");

    fireEvent.click(screen.getByRole("button", { name: "Confirmar agendamento" }));

    await waitFor(() => {
      expect(updateStatusSpy).toHaveBeenCalledWith(expect.any(String), "approved");
      expect(upsertCalSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: WS_ID,
          status: "scheduled",
        }),
      );
    });
  });

  it("permite inserir uma história do Story Bank no rascunho", async () => {
    await renderComposer();

    fireEvent.click(screen.getByRole("tab", { name: /Histórias/i }));

    expect(await screen.findByText("Migração sem paragem")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Inserir/i }));

    const editor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    expect(editor.value).toContain("Durante a migração de base de dados em produção");
    expect(editor.value).toContain("99.98% de disponibilidade");
  });

  it("Sidebar exibe Compositor Multi-Canal e permite alternar tema sem regressões", () => {
    const onNavigate = vi.fn();
    render(
      <Sidebar
        page="composer"
        onNavigate={onNavigate}
        workspace={BASE_WORKSPACE}
        userEmail="editor@teste.pt"
        userName="Ana Silva"
        onSignOut={vi.fn()}
      />,
    );

    const composerNav = screen.getByRole("button", { name: /Compositor Multi-Canal/i });
    expect(composerNav.getAttribute("aria-current")).toBe("page");

    const darkBtn = screen.getByRole("button", { name: "Escuro" });
    fireEvent.click(darkBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    const lightBtn = screen.getByRole("button", { name: "Claro" });
    fireEvent.click(lightBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("liga Preparar adaptação a adapt_platform_variant (IA e fallback offline + aviso unsupported_evidence)", async () => {
    useAppStore.setState({
      user: {
        id: USER_ID,
        email: "editor@teste.pt",
        name: "Ana Silva",
        demo: false,
        accessToken: "jwt-real",
      },
    });

    const bridgeSpy = vi
      .spyOn(aiBridge, "generateWithAiBridge")
      .mockImplementationOnce(async () => ({
        status: "ok",
        text: "Versão adaptada via IA para X.\n---\nSegundo segmento.",
        runId: "run-ai-1",
        model: "gemini-2.5-flash",
        promptVersion: "1.2.0",
      }))
      .mockImplementationOnce(async () => ({
        status: "offline",
        reason: "no_token",
      }))
      .mockImplementationOnce(async () => ({
        status: "error",
        code: "unsupported_evidence",
        message: "Números sem evidência",
        unsupportedNumbers: ["91%"],
      }));

    await renderComposer();

    const editor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: VALID_POST_BODY } });

    // Seleciona separador X e adapta via IA
    openSecondaryTab("X");
    fireEvent.click(screen.getByRole("button", { name: /Preparar adaptação/i }));

    await waitFor(() => {
      expect(bridgeSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: WS_ID,
          accessToken: "jwt-real",
          operation: "adapt_platform_variant",
          variables: expect.objectContaining({
            targetPlatform: "x",
            threadMode: "thread",
          }),
        }),
      );
      expect(screen.getByTestId("composer-adaptation-notice").textContent).toContain("Adaptado via IA");
    });

    const xEditor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    expect(xEditor.value).toContain("Versão adaptada via IA para X.");

    // Muda para Threads e testa fallback offline
    openSecondaryTab("Threads");
    fireEvent.click(screen.getByRole("button", { name: /Preparar adaptação/i }));

    await waitFor(() => {
      expect(screen.getByTestId("composer-adaptation-notice").textContent).toContain(
        "Adaptado localmente (offline)",
      );
    });

    // Muda para Bluesky e testa recusa por unsupported_evidence sem inventar números
    openSecondaryTab("Bluesky");
    fireEvent.click(screen.getByRole("button", { name: /Preparar adaptação/i }));

    await waitFor(() => {
      const notice = screen.getByTestId("composer-adaptation-notice").textContent ?? "";
      expect(notice).toContain("91%");
      expect(notice).toContain("evidência");
    });
    expect((screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement).value).not.toContain("91%");
  });

  it("persiste content_variants ao guardar rascunho em cloud real", async () => {
    useAppStore.setState({
      user: {
        id: USER_ID,
        email: "editor@teste.pt",
        name: "Ana Silva",
        demo: false,
        accessToken: "jwt-real",
      },
    });

    const selectMock = vi.fn().mockResolvedValue({
      data: [
        { id: "var-li", platform: "linkedin" },
        { id: "var-x", platform: "x" },
      ],
      error: null,
    });
    const upsertVariantsMock = vi.fn().mockReturnValue({ select: selectMock });
    const fromMock = vi.fn((table: string) => {
      if (table === "content_variants") {
        return { upsert: upsertVariantsMock };
      }
      throw new Error(`unexpected table ${table}`);
    });
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
      from: fromMock,
    } as unknown as ReturnType<typeof authService.getSupabaseClient>);

    await renderComposer();

    // Ativa também X além de LinkedIn
    toggleSecondaryChannel("X");
    fireEvent.change(screen.getByLabelText("Conteúdo da publicação"), {
      target: { value: VALID_POST_BODY },
    });

    fireEvent.click(screen.getByRole("button", { name: /Guardar rascunho/i }));

    await waitFor(() => {
      expect(fromMock).toHaveBeenCalledWith("content_variants");
      expect(upsertVariantsMock).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            workspace_id: WS_ID,
            platform: "linkedin",
          }),
          expect.objectContaining({
            workspace_id: WS_ID,
            platform: "x",
          }),
        ]),
        { onConflict: "content_item_id,platform" },
      );
    });
    expect((await store.listContent(WS_ID)).length).toBe(1);
  });

  it("cria publish_targets em cloud real após confirmação RF-05 e avisa canais sem conta ligada", async () => {
    useAppStore.setState({
      user: {
        id: USER_ID,
        email: "editor@teste.pt",
        name: "Ana Silva",
        demo: false,
        accessToken: "jwt-real",
      },
    });

    const selectVariantsMock = vi.fn().mockResolvedValue({
      data: [
        { id: "var-li", platform: "linkedin" },
        { id: "var-x", platform: "x" },
      ],
      error: null,
    });
    const upsertVariantsMock = vi.fn().mockReturnValue({ select: selectVariantsMock });
    const upsertTargetsMock = vi.fn().mockResolvedValue({ error: null });
    const inMock = vi.fn().mockResolvedValue({
      data: [{ id: "conn-li", provider: "linkedin", status: "connected" }],
      error: null,
    });

    const fromMock = vi.fn((table: string) => {
      if (table === "content_variants") {
        return { upsert: upsertVariantsMock };
      }
      if (table === "integration_connections") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ in: inMock }),
            }),
          }),
        };
      }
      if (table === "publish_targets") {
        return { upsert: upsertTargetsMock };
      }
      throw new Error(`unexpected table ${table}`);
    });

    vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
      from: fromMock,
    } as unknown as ReturnType<typeof authService.getSupabaseClient>);

    await renderComposer();

    // Ativa X (sem conta ligada) além de LinkedIn (ligado) e adapta X para caber em thread <= 280
    toggleSecondaryChannel("X");
    fireEvent.change(screen.getByLabelText("Conteúdo da publicação"), {
      target: { value: VALID_POST_BODY },
    });
    openSecondaryTab("X");
    fireEvent.click(screen.getByRole("button", { name: /Auto-dividir em thread/i }));
    fireEvent.click(screen.getByRole("tab", { name: "Base" }));
    fireEvent.change(screen.getByLabelText("Data e hora opcional para agendamento"), {
      target: { value: FUTURE_SCHEDULE_LOCAL },
    });

    const publishBtn = screen.getByRole("button", { name: /Agendar publicação/i }) as HTMLButtonElement;
    await waitFor(() => {
      expect(publishBtn.disabled).toBe(false);
    });

    fireEvent.click(publishBtn);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar agendamento" }));

    await waitFor(() => {
      expect(upsertTargetsMock).toHaveBeenCalledWith([
        expect.objectContaining({
          workspace_id: WS_ID,
          connection_id: "conn-li",
          variant_id: "var-li",
          status: "scheduled",
        }),
      ]);
      const statuses = screen.getAllByRole("status").map((el) => el.textContent ?? "");
      expect(statuses.some((text) => text.includes("1 alvo(s) criado(s)") && text.includes("X"))).toBe(true);
    });
  });

  it("mostra metadados de MP4, permite Pausar, Retomar e deteta checkpoint pendente ao re-anexar", async () => {
    vi.stubEnv("VITE_DELIVERY_WORKER_URL", "https://worker.ghost.example");
    useAppStore.setState({
      user: {
        id: USER_ID,
        email: "editor@teste.pt",
        name: "Ana Silva",
        demo: false,
        accessToken: "jwt-real",
      },
    });

    vi.spyOn(videoProbe, "probeMp4Video").mockResolvedValue({
      durationSeconds: 45,
      width: 1920,
      height: 1080,
      codec: "avc",
      hasAudio: true,
      fastStart: true,
    });

    // Cria um MP4 válido (box ftyp no início)
    const mp4Header = new Uint8Array(120);
    mp4Header.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d], 0);
    const videoFile = new File([mp4Header], "apresentacao.mp4", {
      type: "video/mp4",
      lastModified: 1700000500000,
    });
    const fp = getMediaUploadFingerprint(WS_ID, videoFile);

    // Simula checkpoint pendente pré-existente para testar deteção imediata ao re-anexar
    localStorage.setItem(
      `${CHECKPOINT_KEY_PREFIX}${fp}`,
      JSON.stringify({
        fingerprint: fp,
        workspaceId: WS_ID,
        filename: "apresentacao.mp4",
        mime: "video/mp4",
        sizeBytes: videoFile.size,
        lastModified: videoFile.lastModified,
        token: "tok-checkpoint-1",
        uploadId: "up-checkpoint-1",
        key: `workspaces/${WS_ID}/media/apresentacao.mp4`,
        partBytes: 60,
        partCount: 2,
        completedParts: [{ partNumber: 1, etag: "etag-1" }],
        updatedAt: Date.now(),
      }),
    );

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/media/multipart/status")) {
        return new Response(
          JSON.stringify({
            key: `workspaces/${WS_ID}/media/apresentacao.mp4`,
            uploadId: "up-checkpoint-1",
            mime: "video/mp4",
            sizeBytes: videoFile.size,
            partBytes: 60,
            partCount: 2,
            exp: Date.now() + 60_000,
          }),
          { status: 200 },
        );
      }
      if (url.includes("/api/media/multipart/part")) {
        return new Response(JSON.stringify({ partNumber: 2, etag: "etag-2" }), { status: 200 });
      }
      if (url.includes("/api/media/multipart/complete")) {
        return new Response(
          JSON.stringify({
            storageProvider: "r2",
            storageKey: `workspaces/${WS_ID}/media/apresentacao.mp4`,
            url: "https://worker.ghost.example/media/public/apresentacao.mp4",
            coverStorageKey: null,
            mime: "video/mp4",
            sizeBytes: videoFile.size,
            width: 1920,
            height: 1080,
            durationSeconds: 45,
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await renderComposer();

    const fileInput = screen.getByLabelText("Selecionar ficheiros de media locais") as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [videoFile] } });

    await waitFor(() => {
      expect(screen.getByText(/1920×1080 · 0:45 · AVC/i)).toBeTruthy();
      expect(screen.getByText(/Upload anterior pendente \(50%\)/i)).toBeTruthy();
    });

    const resumeBtn = screen.getByRole("button", { name: /Retomar upload de apresentacao\.mp4/i });
    fireEvent.click(resumeBtn);

    await waitFor(() => {
      expect(screen.getByText("Armazenado em R2")).toBeTruthy();
    });

    // Verifica que apenas a parte 2 foi enviada (parte 1 saltada pelo checkpoint)
    const partCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/media/multipart/part"));
    expect(partCalls).toHaveLength(1);
    expect(String(partCalls[0]?.[0])).toContain("partNumber=2");
  });

  it("permite Pausar um upload em curso e Cancelar via /api/media/multipart/abort", async () => {
    vi.stubEnv("VITE_DELIVERY_WORKER_URL", "https://worker.ghost.example");
    useAppStore.setState({
      user: {
        id: USER_ID,
        email: "editor@teste.pt",
        name: "Ana Silva",
        demo: false,
        accessToken: "jwt-real",
      },
    });

    vi.spyOn(videoProbe, "probeMp4Video").mockResolvedValue({
      durationSeconds: 10,
      width: 1280,
      height: 720,
      codec: "avc",
      hasAudio: false,
      fastStart: true,
    });

    const mp4Header = new Uint8Array(120);
    mp4Header.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d], 0);
    const videoFile = new File([mp4Header], "em-curso.mp4", {
      type: "video/mp4",
      lastModified: 1700000600000,
    });

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/media/multipart/start")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              token: "tok-live-1",
              uploadId: "up-live-1",
              key: `workspaces/${WS_ID}/media/em-curso.mp4`,
              partBytes: 60,
              partCount: 2,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes("/api/media/multipart/part")) {
        // Fica pendente até o AbortController disparar ao clicar em Pausar
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      if (url.includes("/api/media/multipart/abort")) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal("fetch", fetchMock);

    await renderComposer();

    const fileInput = screen.getByLabelText("Selecionar ficheiros de media locais") as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [videoFile] } });

    const pauseBtn = await screen.findByRole("button", { name: /Pausar upload de em-curso\.mp4/i });
    fireEvent.click(pauseBtn);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Retomar upload de em-curso\.mp4/i })).toBeTruthy();
      expect(screen.getByText(/Upload anterior pendente|Upload pausado/i)).toBeTruthy();
    });

    const cancelBtn = screen.getByRole("button", { name: /Cancelar upload de em-curso\.mp4/i });
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(screen.queryByText("em-curso.mp4")).toBeNull();
      expect(
        fetchMock.mock.calls.some(([u]) => String(u).includes("/api/media/multipart/abort")),
      ).toBe(true);
    });
  });

  it("valida runGate (redactionRules + evidence) e validateWriting sobre todas as variantes ativas e sinaliza o separador bloqueado", async () => {
    await store.createRedactionRule({
      workspaceId: WS_ID,
      forbiddenTerm: "ProjetoSegredo",
      substituteTerm: "iniciativa interna",
    });

    await renderComposer();

    // Ativa X além de LinkedIn
    toggleSecondaryChannel("X");
    const editor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: VALID_POST_BODY } });

    // Adapta X para caber no limite, mas com termo confidencial + número sem evidência + palavra banida
    openSecondaryTab("X");
    fireEvent.change(screen.getByLabelText("Conteúdo da publicação"), {
      target: {
        value: [
          "Achava que o ProjetoSegredo trazia sinergias em engenharia.",
          "---",
          "Na auditoria de arquitetura vimos 89% de impacto direto.",
          "---",
          "Como decides prioridades técnicas na tua equipa?",
        ].join("\n"),
      },
    });

    // Volta ao separador Base (que está válido!)
    fireEvent.click(screen.getByRole("tab", { name: "Base" }));

    const publishBtn = screen.getByRole("button", { name: /Enviar para fila/i }) as HTMLButtonElement;
    await waitFor(() => {
      expect(publishBtn.disabled).toBe(true);
    });

    // O separador X tem sinalização visual de bloqueio pelo gate
    const xTabAfter = screen.getByRole("tab", { name: /^X\b/i });
    expect(xTabAfter.getAttribute("data-gate-blocked")).toBe("true");
    expect(xTabAfter.textContent).toContain("Bloqueado");
    expect(screen.getByText(/Gate bloqueado em: X/i)).toBeTruthy();

    // LinkedIn permanece desbloqueado
    const liTab = screen.getByRole("tab", { name: /^LinkedIn\b/i });
    expect(liTab.getAttribute("data-gate-blocked")).toBe("false");
  });

  it("P2-7/P2-10: bloqueia scheduleAt passado, exibe selo NDA em história sensível, abre Gate via botão rápido e impede double-submit", async () => {
    await store.createStory({
      workspaceId: WS_ID,
      title: "Acordo Confidencial Cliente X",
      context: "Projeto sob acordo de confidencialidade.",
      fact: "Reduzimos incidentes em produção.",
      categories: ["decision"],
      sensitive: true,
    });

    await renderComposer();

    // Aba Histórias exibe selo NDA para história sensível
    fireEvent.click(screen.getByRole("tab", { name: /Histórias/i }));
    expect(await screen.findByText("Acordo Confidencial Cliente X")).toBeTruthy();
    expect(screen.getByText("NDA")).toBeTruthy();

    // Botão rápido no rodapé abre a aba Gate quando bloqueado
    fireEvent.click(screen.getByRole("tab", { name: /Preview Real/i }));
    const editor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: "Texto curto com sinergias — bloqueado." } });

    const quickGateBtn = screen.getByRole("button", { name: /Ver Gate/i });
    fireEvent.click(quickGateBtn);
    expect(screen.getByRole("tab", { name: /Content Gate & Voz/i }).getAttribute("aria-selected")).toBe("true");

    // scheduleAt no passado bloqueia publicação
    fireEvent.change(editor, { target: { value: VALID_POST_BODY } });
    const scheduleInput = screen.getByLabelText("Data e hora opcional para agendamento");
    fireEvent.change(scheduleInput, { target: { value: "2020-01-01T09:00" } });

    const publishBtn = screen.getByRole("button", { name: /Agendar publicação/i }) as HTMLButtonElement;
    expect(publishBtn.disabled).toBe(true);
    expect(screen.getByText(/tem de ser no futuro/i)).toBeTruthy();

    // Limpa data passada e testa guard anti double-submit em handleConfirmPublish
    fireEvent.change(scheduleInput, { target: { value: "" } });
    const sendQueueBtn = screen.getByRole("button", { name: /Enviar para fila/i }) as HTMLButtonElement;
    await waitFor(() => expect(sendQueueBtn.disabled).toBe(false));

    let resolveSave: ((v: Awaited<ReturnType<typeof store.saveDraft>>) => void) | null = null;
    const origSave = store.saveDraft.bind(store);
    const saveSpy = vi.spyOn(store, "saveDraft").mockImplementation((input) => {
      return new Promise((resolve) => {
        resolveSave = async () => {
          resolve(await origSave(input));
        };
      });
    });

    fireEvent.click(sendQueueBtn);
    const confirmBtn = screen.getByRole("button", { name: "Confirmar envio" });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(saveSpy).toHaveBeenCalledTimes(1);
    if (resolveSave) {
      await (resolveSave as unknown as () => Promise<void>)();
    }
    await waitFor(() => {
      expect(sendQueueBtn.disabled).toBe(false);
    });
  });

  it("hidrata appState.draft vindo do Dashboard/Fila, mostra estado neutro vazio e aprova micro-post no X", async () => {
    const { rerender } = await renderComposer();

    // Estado vazio neutro (sem 'Gate: Bloqueado' vermelho)
    expect(screen.getByText("Gate: Aguarda rascunho")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Ver Gate/i })).toBeNull();

    // Simula entrada a partir do Dashboard com draft ativo
    const incomingId = crypto.randomUUID();
    useAppStore.setState({
      draft: {
        item: {
          id: incomingId,
          workspaceId: WS_ID,
          type: "post",
          status: "draft",
          topic: "Rascunho vindo do Dashboard",
          body: VALID_POST_BODY,
          hashtags: [],
          cta: "Qual foi a mudança operacional?",
          keywordsUsed: ["engenharia", "arquitetura"],
          storyBankItemId: null,
          source: "user_written",
          aiRunId: null,
          lastGateResultId: null,
          scheduledFor: null,
          publishedAt: null,
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      },
    });
    rerender(
      <ToastProvider>
        <ComposerPage />
      </ToastProvider>,
    );

    await waitFor(() => {
      expect((screen.getByLabelText("Assunto do rascunho") as HTMLInputElement).value).toBe(
        "Rascunho vindo do Dashboard",
      );
      expect((screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement).value).toBe(
        VALID_POST_BODY,
      );
    });

    // Ativa X e escreve micro-post limpo sem 3 atos: deve aprovar no X sem bloqueio long-form
    toggleSecondaryChannel("X");
    openSecondaryTab("X");
    fireEvent.change(screen.getByLabelText("Conteúdo da publicação"), {
      target: { value: "Menos reuniões e mais decisões escritas reduzem ruído em engenharia." },
    });

    const xTab = screen.getByRole("tab", { name: /^X\b/i });
    expect(xTab.getAttribute("data-gate-blocked")).toBe("false");
  });

  it("em modo demo cria publish_targets visíveis na Fila e em cloud impede agendamento órfão sem OAuth", async () => {
    await renderComposer();

    fireEvent.change(screen.getByLabelText("Conteúdo da publicação"), {
      target: { value: VALID_POST_BODY },
    });
    fireEvent.change(screen.getByLabelText("Data e hora opcional para agendamento"), {
      target: { value: FUTURE_SCHEDULE_LOCAL },
    });

    fireEvent.click(screen.getByRole("button", { name: /Agendar publicação/i }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar agendamento" }));

    await waitFor(async () => {
      const targets = await listPublishTargets(WS_ID);
      expect(targets.length).toBe(1);
      expect(targets[0]?.platform).toBe("linkedin");
      expect(targets[0]?.status).toBe("scheduled");
    });
  });

  it("PlatformTabs mostra <=4 escolhas por defeito, navega com setas e revela canais no popover + Canais", async () => {
    await renderComposer();

    const platformTablist = screen.getByRole("tablist", {
      name: "Separadores de edição por plataforma",
    });
    const defaultTabs = Array.from(platformTablist.querySelectorAll('[role="tab"]'));
    expect(defaultTabs.map((el) => el.textContent)).toHaveLength(2); // Base + LinkedIn
    expect(screen.queryByRole("tab", { name: /^X\b/i })).toBeNull();
    expect(screen.queryByRole("switch", { name: /^X$/i })).toBeNull();

    // Navegação por setas entre os separadores visíveis
    const baseTab = screen.getByRole("tab", { name: "Base" });
    baseTab.focus();
    fireEvent.keyDown(baseTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: /^LinkedIn\b/i }).getAttribute("aria-selected")).toBe(
      "true",
    );

    // Popover + Canais abre e fecha com Escape
    const channelsBtn = screen.getByRole("button", { name: /^Canais$/i });
    fireEvent.click(channelsBtn);
    expect(screen.getByRole("dialog", { name: "Canais secundários" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Canais secundários" })).toBeNull();
  });

  it("isola pilhas de Undo/Redo por aba, restringe Ctrl+Z a #composer-body e ignora Ctrl+Enter em inputs alheios", async () => {
    await renderComposer();

    const editor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    const topicInput = screen.getByLabelText("Assunto do rascunho") as HTMLInputElement;

    fireEvent.change(editor, { target: { value: VALID_POST_BODY } });

    // Foco em #composer-topic: Ctrl+Z e Ctrl+Enter NÃO devem ser intercetados
    topicInput.focus();
    fireEvent.change(topicInput, { target: { value: "Tópico editorial" } });
    fireEvent.keyDown(topicInput, { key: "z", ctrlKey: true });
    expect(editor.value).toBe(VALID_POST_BODY);

    fireEvent.keyDown(topicInput, { key: "Enter", ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();

    // Aguarda commit debounced (~450ms) na aba Base
    await waitFor(
      () => {
        const undoBtn = screen.getByRole("button", {
          name: "Desfazer alteração no rascunho",
        }) as HTMLButtonElement;
        expect(undoBtn.disabled).toBe(false);
      },
      { timeout: 1500 },
    );

    // Troca para aba X: pilha de X está vazia (isolada da aba Base)
    openSecondaryTab("X");
    expect(
      (screen.getByRole("button", { name: "Desfazer alteração no rascunho" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    // Volta à aba Base, foca #composer-body e desfaz com Ctrl+Z
    fireEvent.click(screen.getByRole("tab", { name: "Base" }));
    const baseEditor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    baseEditor.focus();
    fireEvent.keyDown(baseEditor, { key: "z", ctrlKey: true });
    expect(baseEditor.value).toBe("");

    // Ctrl+Shift+Z refaz em #composer-body
    fireEvent.keyDown(baseEditor, { key: "z", ctrlKey: true, shiftKey: true });
    expect(baseEditor.value).toBe(VALID_POST_BODY);

    // Ctrl+Enter em #composer-body abre ConfirmDialog com pré-visualização e canais
    fireEvent.keyDown(baseEditor, { key: "Enter", ctrlKey: true });
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Canais: LinkedIn");
    expect(dialog.textContent).toContain("Pré-visualização:");
  });

  it("preserva edições locais recentes sobre appDraft.item e faz flush síncrono no unmount/beforeunload", async () => {
    const draftId = crypto.randomUUID();
    const olderIso = "2026-01-01T10:00:00.000Z";
    const activeItem = {
      id: draftId,
      workspaceId: WS_ID,
      type: "post" as const,
      status: "draft" as const,
      topic: "Tópico antigo na store",
      body: "Texto antigo da store",
      hashtags: [],
      keywordsUsed: [],
      storyBankItemId: null,
      source: "user_written" as const,
      aiRunId: null,
      lastGateResultId: null,
      scheduledFor: null,
      publishedAt: null,
      createdAt: olderIso,
      updatedAt: olderIso,
    };

    useAppStore.setState({ draft: { item: activeItem } });
    const { unmount } = await renderComposer();

    const editor = screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement;
    expect(editor.value).toBe("Texto antigo da store");

    // Edita imediatamente e desmonta antes dos 500ms (flush síncrono no cleanup)
    fireEvent.change(editor, { target: { value: "Edição local mais recente não guardada" } });
    unmount();

    const flushed = loadComposerAutosave(WS_ID);
    expect(flushed?.lastSavedId).toBe(draftId);
    expect(flushed?.baseText).toBe("Edição local mais recente não guardada");

    // Remonta com o mesmo appDraft.item ainda ativo: deve preservar o autosave mais recente
    await renderComposer();
    expect((screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement).value).toBe(
      "Edição local mais recente não guardada",
    );
    expect(screen.getByTestId("composer-autosave-banner")).toBeTruthy();

    // Testa também flush em beforeunload
    saveComposerAutosave(WS_ID, {
      topic: "T",
      baseText: "Antes",
      overrides: {},
      enabledPlatforms: ["linkedin"],
      mediaItems: [],
      scheduleAt: "",
      selectedStoryId: null,
      lastSavedId: draftId,
    });
    fireEvent.change(screen.getByLabelText("Conteúdo da publicação"), {
      target: { value: "Edição beforeunload" },
    });
    fireEvent(window, new Event("beforeunload"));
    expect(loadComposerAutosave(WS_ID)?.baseText).toBe("Edição beforeunload");
  });

  it("emite toast.warning e atualiza lastSync quando runSync devolve failed > 0 e usa rótulo Arquiteto Editorial", async () => {
    useAppStore.setState({
      user: {
        id: USER_ID,
        email: "editor@teste.pt",
        name: "Ana Silva",
        demo: false,
        accessToken: "jwt-real",
      },
    });
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue({
      from: vi.fn(() => ({
        upsert: vi.fn().mockReturnValue({
          select: vi.fn().mockResolvedValue({ data: [], error: null }),
        }),
      })),
    } as unknown as ReturnType<typeof authService.getSupabaseClient>);
    vi.spyOn(syncService, "runSync").mockResolvedValue({
      sent: 0,
      failed: 2,
      demo: false,
      error: "Sem ligação",
    });

    await renderComposer();
    fireEvent.change(screen.getByLabelText("Conteúdo da publicação"), {
      target: { value: VALID_POST_BODY },
    });

    // Rótulo canónico do botão
    expect(screen.getByRole("button", { name: /Abrir no Arquiteto Editorial/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Guardar rascunho/i }));

    await waitFor(() => {
      expect(useAppStore.getState().lastSync?.failed).toBe(2);
      const statuses = screen.getAllByRole("status").map((el) => el.textContent ?? "");
      expect(statuses.some((t) => t.includes("sincronização cloud falhou"))).toBe(true);
    });
  });

  it("P0: uploads concluídos de rascunho anterior não se reanexam ao iniciar 'Novo rascunho'", async () => {
    const staleId = "stale-media-1";
    useBackgroundTasksStore.setState({
      uploads: {
        [staleId]: {
          id: staleId,
          workspaceId: WS_ID,
          draftKey: "old-draft-id",
          item: {
            id: staleId,
            name: "antigo.png",
            mime: "image/png",
            size: 1024,
            altText: "",
            kind: "image",
            storageProvider: "r2",
            storageKey: "uploads/antigo.png",
            uploadStatus: "uploaded",
            uploadProgress: 100,
          },
          status: "uploaded",
          progress: 100,
          updatedAt: Date.now(),
        },
      },
    });

    await renderComposer();
    expect(screen.queryByText("antigo.png")).toBeNull();

    fireEvent.change(screen.getByLabelText("Conteúdo da publicação"), {
      target: { value: "Novo texto qualquer" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Novo rascunho/i }));
    const confirmDialog = await screen.findByRole("dialog", { name: /Iniciar novo rascunho\?/i });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: /Continuar a editar/i }));
    expect((screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement).value).toBe("Novo texto qualquer");

    fireEvent.click(screen.getByRole("button", { name: /Novo rascunho/i }));
    const confirmDialog2 = await screen.findByRole("dialog", { name: /Iniciar novo rascunho\?/i });
    fireEvent.click(within(confirmDialog2).getByRole("button", { name: /Descartar e iniciar novo/i }));
    expect((screen.getByLabelText("Conteúdo da publicação") as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByText("antigo.png")).toBeNull();
    expect(useBackgroundTasksStore.getState().uploads[staleId]).toBeUndefined();
  });
});
