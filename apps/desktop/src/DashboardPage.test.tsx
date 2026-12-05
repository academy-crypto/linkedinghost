// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ContentGateResult, ContentItem, Workspace } from "@ghost/domain";
import DashboardPage from "./DashboardPage";
import ProfileBusinessCard from "./components/ProfileBusinessCard";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { MemoryStore } from "./lib/store";
import * as publishService from "./lib/publishService";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

const BASE_WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Conta Executiva",
  persona: "P4",
  voice: {
    tone: "direto e sóbrio",
    audience: "C-Level",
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

const VALID_BODY = [
  "Achava que reuniões diárias resolviam o alinhamento de engenharia.",
  "Na última auditoria de arquitetura reduzimos os bloqueios em entregas críticas com regras claras e revisão assíncrona.",
  "Qual foi a mudança operacional que mais reduziu ruído na tua equipa este trimestre?",
].join("\n\n");

function makeDraftItem(id: string, body = VALID_BODY): ContentItem {
  return {
    id,
    workspaceId: WS_ID,
    type: "post",
    status: "draft",
    topic: "Alinhamento de engenharia",
    body,
    hashtags: [],
    cta: "Qual foi a mudança operacional que mais reduziu ruído na tua equipa este trimestre?",
    keywordsUsed: ["engenharia", "arquitetura"],
    storyBankItemId: null,
    source: "user_written",
    aiRunId: null,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

function makeGate(contentItemId: string, status: "approved" | "failed"): ContentGateResult {
  return {
    id: crypto.randomUUID(),
    contentItemId,
    status,
    checks: [],
    failedReasons: status === "failed" ? ["Critérios por cumprir"] : [],
    gateVersion: "0.4.0",
    createdAt: "2026-01-01T00:00:00Z",
  };
}

describe("DashboardPage — RF-05, Gate e PublishDialog", () => {
  let store: MemoryStore;

  beforeEach(async () => {
    localStorage.clear();
    store = new MemoryStore();
    store.hydrateWorkspace(BASE_WORKSPACE);
    await store.updateKeywordProfile(WS_ID, {
      priorityKeywords: ["engenharia", "arquitetura"],
      differentiationKeywords: [],
      isActive: true,
    });

    useAppStore.setState({
      store,
      workspace: BASE_WORKSPACE,
      user: {
        id: USER_ID,
        email: "exec@teste.pt",
        name: "Ana Executiva",
        demo: false,
        accessToken: "jwt-real",
      },
      currentUserRole: "owner",
      isPlatformAdmin: false,
      page: "dashboard",
      draft: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("deriva o título exclusivamente de activeGate?.status === 'approved' e bloqueia Publicar sem gate aprovado", async () => {
    const draftId = crypto.randomUUID();
    const item = makeDraftItem(draftId);
    const failedGate = makeGate(draftId, "failed");

    useAppStore.setState({ draft: { item, gate: failedGate } });

    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    expect(await screen.findByRole("heading", { name: "Rascunho por validar pelo Gate" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Último rascunho aprovado" })).toBeNull();

    const publishButtons = screen.getAllByRole("button", { name: /Publicar/i }) as HTMLButtonElement[];
    for (const btn of publishButtons) {
      expect(btn.disabled).toBe(true);
    }

    // Quando o gate passa a approved, título e botão atualizam
    act(() => {
      useAppStore.setState({ draft: { item, gate: makeGate(draftId, "approved") } });
    });

    expect(await screen.findByRole("heading", { name: "Último rascunho aprovado" })).toBeTruthy();
    const updatedPublishBtns = screen.getAllByRole("button", { name: /Publicar/i }) as HTMLButtonElement[];
    expect(updatedPublishBtns[0]!.disabled).toBe(false);
  });

  it("persiste e corre runGate ao editar antes de publicar, bloqueando se a edição violar o gate", async () => {
    const draftId = crypto.randomUUID();
    const item = makeDraftItem(draftId);
    const saveDraftSpy = vi.spyOn(store, "saveDraft");

    useAppStore.setState({ draft: { item, gate: makeGate(draftId, "approved") } });

    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    const editBtns = await screen.findAllByRole("button", { name: "Editar" });
    fireEvent.click(editBtns[0]!);

    const textarea = await screen.findByLabelText("Editar Rascunho Executivo");
    // Introduz texto inválido (curto, sem estrutura/keywords/CTA)
    fireEvent.change(textarea, { target: { value: "Texto curto inválido." } });

    fireEvent.click(screen.getByRole("button", { name: /Concluir Edição/i }));

    await waitFor(() => {
      expect(saveDraftSpy).toHaveBeenCalled();
    });

    const [{ gateResult }] = saveDraftSpy.mock.calls[0]!;
    expect(gateResult.status).toBe("failed");

    // Título volta para "Rascunho por validar pelo Gate" e Publicar fica bloqueado
    expect(await screen.findByRole("heading", { name: "Rascunho por validar pelo Gate" })).toBeTruthy();
    const publishBtns = screen.getAllByRole("button", { name: /Publicar/i }) as HTMLButtonElement[];
    expect(publishBtns[0]!.disabled).toBe(true);
  });

  it("passa onGoToSettings ao PublishDialog quando o gate está aprovado", async () => {
    const draftId = crypto.randomUUID();
    const item = makeDraftItem(draftId);
    await store.saveDraft({ item, gateResult: makeGate(draftId, "approved"), correctionIterations: 0 });
    useAppStore.setState({ draft: { item, gate: makeGate(draftId, "approved") } });

    vi.spyOn(publishService, "publishToLinkedIn").mockResolvedValue({
      success: false,
      error: "Reautenticação necessária",
      failureKind: "reauth",
    });

    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    const publishBtns = await screen.findAllByRole("button", { name: /Publicar/i });
    fireEvent.click(publishBtns[0]!);

    await screen.findByRole("dialog", { name: "Confirmar publicação" });
    fireEvent.click(screen.getByLabelText(/Confirmo que quero publicar/i));
    fireEvent.click(screen.getByRole("button", { name: /Publicar no LinkedIn/i }));

    const settingsBtn = await screen.findByRole("button", { name: "Ir a Definições" });
    act(() => {
      fireEvent.click(settingsBtn);
    });
    expect(useAppStore.getState().page).toBe("settings");
  });

  it("ao clicar 'Revisar com IA' popula draft no appState antes de navegar para architect", async () => {
    const draftId = crypto.randomUUID();
    const item = makeDraftItem(draftId);
    await store.saveDraft({ item, gateResult: makeGate(draftId, "approved"), correctionIterations: 0 });

    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    const reviewBtn = await screen.findByRole("button", { name: /Revisar com IA/i });
    fireEvent.click(reviewBtn);

    expect(useAppStore.getState().draft?.item.id).toBe(draftId);
    expect(useAppStore.getState().page).toBe("architect");
  });

  it("exibe pílula de workspace sem seletor duplicado, sem links mortos de rodapé e inputs de métricas têm labels", async () => {
    const pubId = crypto.randomUUID();
    const item = { ...makeDraftItem(pubId), status: "published" as const, publishedAt: new Date().toISOString() };
    await store.saveDraft({ item, gateResult: makeGate(pubId, "approved"), correctionIterations: 0 });
    await store.updateContentStatus(pubId, "published");

    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    expect(await screen.findByLabelText(/Likes de Alinhamento de engenharia/i)).toBeTruthy();
    expect(screen.getByLabelText(/Comentários de Alinhamento de engenharia/i)).toBeTruthy();
    expect(screen.getByTestId("dashboard-active-workspace-pill").textContent).toContain("Conta Executiva");
    expect(screen.getByTestId("dashboard-p4-concierge-hero")).toBeTruthy();
    expect(screen.getByTestId("dashboard-nda-shield")).toBeTruthy();
    expect(screen.queryByText("Status do Sistema")).toBeNull();
  });

  it("permite cancelar edição inline sem guardar e pede confirmação com Escape quando há alterações", async () => {
    const draftId = crypto.randomUUID();
    const item = makeDraftItem(draftId);
    const saveDraftSpy = vi.spyOn(store, "saveDraft");

    useAppStore.setState({ draft: { item, gate: makeGate(draftId, "approved") } });

    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    const textarea = await screen.findByLabelText("Editar Rascunho Executivo");
    fireEvent.change(textarea, { target: { value: "Alteração temporária descartável" } });

    fireEvent.keyDown(document, { key: "Escape" });
    expect(await screen.findByRole("dialog", { name: "Descartar alterações no rascunho?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Descartar alterações" }));

    expect(saveDraftSpy).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Editar Rascunho Executivo")).toBeNull();
    expect(useAppStore.getState().draft?.item.body).toBe(VALID_BODY);
  });

  it("exibe apenas falhas em destaque e critérios aprovados colapsados no Gate", async () => {
    const draftId = crypto.randomUUID();
    const shortItem = makeDraftItem(draftId, "Texto curto sem estrutura nem pergunta.");
    await store.saveDraft({
      item: shortItem,
      gateResult: makeGate(draftId, "failed"),
      correctionIterations: 0,
    });

    // Sem draft em memória (simula pós-F5): painel deve avaliar runGate automaticamente
    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    expect(await screen.findByText(/critério\(s\) a corrigir antes de publicar/i)).toBeTruthy();
    const toggleBtn = screen.getByRole("button", { name: /critério\(s\) cumprido\(s\)/i });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
  });

  it("filtra itens 'approved' na aba Aprovados e navega para Concierge no hero P4", async () => {
    const approvedId = crypto.randomUUID();
    const item = makeDraftItem(approvedId);
    await store.saveDraft({ item, gateResult: makeGate(approvedId, "approved"), correctionIterations: 0 });
    await store.updateContentStatus(approvedId, "approved");

    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    const approvedTab = await screen.findByRole("tab", { name: /Aprovados \(1\)/i });
    fireEvent.click(approvedTab);
    expect(approvedTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Aprovado · Confirmação humana")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Revisar e aprovar lote/i }));
    expect(useAppStore.getState().page).toBe("concierge");
  });

  it("ProfileBusinessCard faz fallback para user.avatarUrl e mostra iniciais quando imagem falha", async () => {
    await store.saveProfile({
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      fullName: "Luciano Amós",
      headline: "Security Operations Manager",
      summary: "Liderança operacional",
      experience: [],
      skills: ["Segurança"],
      languages: ["Português"],
      photoUrl: "https://broken.invalid/avatar.jpg",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });

    render(
      <ToastProvider>
        <ProfileBusinessCard />
      </ToastProvider>,
    );

    const img = await screen.findByAltText("Luciano Amós");
    fireEvent.error(img);
    expect(await screen.findByText("LA")).toBeTruthy();
  });

  it("renderiza OnboardingChecklist acima dos indicadores, deteta regras NDA e permite dispensar", async () => {
    await store.createRedactionRule({
      workspaceId: WS_ID,
      forbiddenTerm: "Projeto Secreto",
      substituteTerm: "[confidencial]",
    });
    localStorage.setItem("ghost.session", JSON.stringify({ id: USER_ID }));

    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    const checklist = await screen.findByLabelText("Primeiros passos no workspace");
    expect(checklist).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText("2/4 concluídos")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Dispensar lista de primeiros passos/i }));
    expect(screen.queryByLabelText("Primeiros passos no workspace")).toBeNull();
    expect(localStorage.getItem(`ghost.checklist.dismissed.v1:${USER_ID}:${WS_ID}`)).toBe("1");
  });

  it("chama setConciergeTargetTab('package') nos CTAs P4, corrige boas-vindas PT-PT e monta EditorialEquityCard compacto", async () => {
    const oldDate = new Date(Date.now() - 20 * 86_400_000).toISOString();
    store.hydrateLeads([
      {
        id: crypto.randomUUID(),
        workspaceId: WS_ID,
        name: "Lead Antiga",
        status: "nurturing",
        tier: 1,
        source: "post_comment",
        lastContactAt: oldDate,
        createdAt: oldDate,
        updatedAt: oldDate,
      },
    ]);

    render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    expect(await screen.findByTestId("editorial-equity-card")).toBeTruthy();
    const welcome = await screen.findByTestId("dashboard-welcome-back-card");
    expect(welcome.textContent).toContain("Bom ter-te de volta");

    fireEvent.click(screen.getByRole("button", { name: /Revisar e aprovar lote/i }));
    expect(useAppStore.getState().conciergeTargetTab).toBe("package");
    expect(useAppStore.getState().page).toBe("concierge");
  });

  it("exibe 'Escudo NDA por configurar' sem regras, encaminha 'Gerir' para a aba NDA e mantém PublishDialog até 'Concluir'", async () => {
    const draftId = crypto.randomUUID();
    await store.saveDraft({
      item: makeDraftItem(draftId),
      gateResult: makeGate(draftId, "approved"),
      correctionIterations: 0,
    });
    await store.updateContentStatus(draftId, "approved");

    const pubSpy = vi.spyOn(publishService, "publishToLinkedIn").mockResolvedValue({
      success: true,
      id: "urn:li:share:ok",
    });

    useAppStore.setState({
      user: { id: USER_ID, email: "exec@empresa.pt", name: "Executivo", demo: false, accessToken: "tok" },
    });

    const { rerender } = render(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    const ndaCard = await screen.findByTestId("dashboard-nda-shield");
    expect(ndaCard.textContent).toContain("Escudo NDA por configurar");
    expect(ndaCard.textContent).toContain("Sem regras NDA configuradas");

    fireEvent.click(ndaCard.querySelector("button")!);
    expect(useAppStore.getState().settingsTargetTab).toBe("nda");
    expect(useAppStore.getState().page).toBe("settings");

    // Restaura página e publica um post aprovado para garantir que PublishDialog fica aberto após sucesso
    act(() => {
      useAppStore.getState().setPage("dashboard");
    });
    rerender(
      <ToastProvider>
        <DashboardPage />
      </ToastProvider>,
    );

    const approvedTab = await screen.findByRole("tab", { name: /Aprovados \(1\)/i });
    fireEvent.click(approvedTab);
    const pubBtns = await screen.findAllByRole("button", { name: "Publicar" });
    fireEvent.click(pubBtns[0]!);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByLabelText(/Confirmo que quero publicar/i));
    fireEvent.click(within(dialog).getByRole("button", { name: /Publicar/i }));

    await waitFor(() => {
      expect(pubSpy).toHaveBeenCalledTimes(1);
      expect(within(dialog).getByRole("button", { name: "Concluir" })).toBeTruthy();
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Concluir" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Concluir" })).toBeNull();
    });
  });
});
