// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ContentGateResult, ContentItem, Workspace } from "@ghost/domain";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { MemoryStore } from "./lib/store";
import { NAV, canonicalNavKey } from "./components/Sidebar";
import NetworkPipelinePage from "./NetworkPipelinePage";
import PerformancePage from "./PerformancePage";
import EditorialVaultPage from "./EditorialVaultPage";
import { sanitizeHttpUrl } from "./lib/urlSafety";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

const BASE_WS: Workspace = {
  id: WS_ID,
  name: "Conta Executiva",
  persona: "P4",
  voice: {
    tone: "direto",
    audience: "Conselhos de administração",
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

function setupStore(role: "owner" | "admin" | "member" = "owner") {
  const store = new MemoryStore();
  store.hydrateWorkspace(BASE_WS);
  act(() => {
    useAppStore.setState({
      store,
      workspace: BASE_WS,
      user: {
        id: USER_ID,
        email: "exec@empresa.pt",
        name: "Luciano Amós",
        demo: true,
      },
      currentUserRole: role,
    });
  });
  return store;
}

describe("Consolidação de Módulos + Regressões P0/P1", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("Sidebar reduz NAV para 9 itens e mapeia rotas legadas para os 3 hubs", () => {
    const totalItems = NAV.reduce((acc, cat) => acc + cat.items.length, 0);
    expect(totalItems).toBe(9);
    expect(canonicalNavKey("contacts")).toBe("network");
    expect(canonicalNavKey("leads")).toBe("network");
    expect(canonicalNavKey("analytics")).toBe("performance");
    expect(canonicalNavKey("progress")).toBe("performance");
    expect(canonicalNavKey("stories")).toBe("vault");
    expect(canonicalNavKey("media")).toBe("vault");
  });

  it("sanitizeHttpUrl bloqueia javascript: e data: e aceita https://", () => {
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeHttpUrl("data:text/html,xss")).toBeNull();
    expect(sanitizeHttpUrl("https://linkedin.com/in/teste")).toBe(
      "https://linkedin.com/in/teste",
    );
    expect(sanitizeHttpUrl("linkedin.com/in/teste")).toBe("https://linkedin.com/in/teste");
  });

  it("Rede & Pipeline: promove contacto sem duplicar, abre Drawer em Lista, edita lead e vê/reativa perdidos", async () => {
    const store = setupStore("owner");
    const contact = await store.upsertContact({
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      name: "Beatriz Ramos",
      company: "Atlas Tech",
      role: "CTO",
      linkedinUrl: "https://linkedin.com/in/beatriz-ramos",
      tags: [],
      lastInteractionAt: null,
    });

    render(
      <ToastProvider>
        <NetworkPipelinePage initialTab="directory" />
      </ToastProvider>,
    );

    const promoteBtn = await screen.findByRole("button", { name: /Promover a Lead/i });
    fireEvent.click(promoteBtn);

    // Move para a aba Pipeline com o lead criado
    await waitFor(async () => {
      const leads = await store.listLeads(WS_ID);
      expect(leads).toHaveLength(1);
      expect(leads[0]!.contactId).toBe(contact.id);
    });

    // Em modo Lista, o Drawer permanece visível e clicável por botão
    fireEvent.click(await screen.findByRole("button", { name: /^Lista$/i }));
    expect(await screen.findByRole("button", { name: /Editar Beatriz Ramos/i })).toBeDefined();

    // Editar lead sincroniza o nome de volta ao Contact canónico
    fireEvent.click(screen.getByRole("button", { name: /Editar Beatriz Ramos/i }));
    const nameInput = screen.getByTestId("lead-name");
    fireEvent.change(nameInput, { target: { value: "Beatriz Ramos Silva" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar Alterações/i }));

    await waitFor(async () => {
      const contacts = await store.listContacts(WS_ID);
      expect(contacts[0]!.name).toBe("Beatriz Ramos Silva");
    });

    // Marcar Enviada não regride um lead já qualificado
    const [lead] = await store.listLeads(WS_ID);
    await store.updateLead(lead!.id, { status: "qualified" }, WS_ID);
    fireEvent.click(screen.getByRole("button", { name: /Atualizar lista/i }));
    const qualTab = await screen.findByRole("tab", { name: /Qualificados\s+1/i });
    fireEvent.click(qualTab);
    const openRow = await screen.findByRole("button", { name: /Abrir ficha de Beatriz/i });
    fireEvent.click(openRow);
    fireEvent.click(await screen.findByRole("button", { name: /Marcar Enviada/i }));
    await waitFor(async () => {
      const updated = (await store.listLeads(WS_ID))[0]!;
      expect(updated.status).toBe("qualified");
      expect(updated.lastContactAt).not.toBeNull();
    });

    // Lead marcado como lost fica visível na aba Perdidos e pode ser reativado
    await store.updateLead(lead!.id, { status: "lost" }, WS_ID);
    fireEvent.click(screen.getByRole("button", { name: /Atualizar lista/i }));
    const lostTab = await screen.findByRole("tab", { name: /Perdidos\s+1/i });
    fireEvent.click(lostTab);
    const openLostRow = await screen.findByRole("button", { name: /Abrir ficha de Beatriz/i });
    fireEvent.click(openLostRow);
    const reactivateBtn = await screen.findByRole("button", { name: /Reativar/i });
    expect(reactivateBtn).toBeDefined();
  });

  it("RBAC: membro não vê botões de remoção permanente em Contactos, Leads, Histórias ou Media", async () => {
    const store = setupStore("member");
    await store.upsertContact({
      id: crypto.randomUUID(),
      workspaceId: WS_ID,
      name: "Carlos Membro",
      tags: [],
      lastInteractionAt: null,
    });
    await store.createStory({
      workspaceId: WS_ID,
      title: "História protegida",
      context: "Contexto real",
      fact: "Decisão real",
      categories: ["decision"],
    });
    await store.createMediaItem({
      workspaceId: WS_ID,
      kind: "post_image",
      mime: "image/png",
      originalName: "grafico.png",
      size: 2048,
    });

    render(
      <ToastProvider>
        <NetworkPipelinePage initialTab="directory" />
      </ToastProvider>,
    );
    await screen.findByText("Carlos Membro");
    expect(screen.queryByRole("button", { name: /Remover Carlos Membro/i })).toBeNull();

    cleanup();
    render(
      <ToastProvider>
        <EditorialVaultPage initialTab="stories" />
      </ToastProvider>,
    );
    await screen.findAllByText("História protegida");
    expect(screen.queryByRole("button", { name: /Remover história/i })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /Media & Ficheiros/i }));
    await screen.findByText("grafico.png");
    expect(screen.queryByRole("button", { name: /Remover grafico\.png/i })).toBeNull();
  });

  it("Analítica & Progresso: regista métricas inline, evita localStorage SSI e filtra período", async () => {
    const store = setupStore("owner");
    const postId = crypto.randomUUID();
    const gateId = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    const gate: ContentGateResult = {
      id: gateId,
      contentItemId: postId,
      status: "approved",
      checks: [],
      failedReasons: [],
      gateVersion: "1.0",
      createdAt: nowIso,
    };
    const item: ContentItem = {
      id: postId,
      workspaceId: WS_ID,
      type: "post",
      status: "published",
      topic: "Liderança prática",
      body: "Hook claro.\n\nDesenvolvimento com contexto real.\n\nFecho direto?",
      hashtags: [],
      keywordsUsed: [],
      storyBankItemId: null,
      source: "user_written",
      aiRunId: null,
      lastGateResultId: gateId,
      scheduledFor: null,
      publishedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await store.saveDraft({ item, gateResult: gate, correctionIterations: 0 });
    await store.computeMaturity(WS_ID, { selfReportedSSI: 74 });

    render(
      <ToastProvider>
        <PerformancePage initialTab="analytics" />
      </ToastProvider>,
    );

    // Exibe o SSI oficial vindo da store (74) e nunca cria chaves ghost_ssi_* no localStorage
    const ssiMatches = await screen.findAllByText("74");
    expect(ssiMatches.length).toBeGreaterThanOrEqual(1);
    expect(localStorage.getItem(`ghost_ssi_history_${WS_ID}`)).toBeNull();
    expect(localStorage.getItem(`ghost_ssi_pillars_${WS_ID}`)).toBeNull();

    // Sem impressões ainda → estado vazio honesto
    expect(
      screen.getByText(/Sem impressões registadas para desenhar o gráfico neste período/i),
    ).toBeDefined();

    // Regista métricas inline via modal
    fireEvent.click(screen.getByRole("button", { name: /Registar métricas/i }));
    fireEvent.change(screen.getByLabelText(/Impressões/i), { target: { value: "1200" } });
    fireEvent.change(screen.getByLabelText(/Reações/i), { target: { value: "42" } });
    fireEvent.change(screen.getByLabelText(/Guardados/i), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar métricas/i }));

    await waitFor(async () => {
      const list = await store.listEngagements(WS_ID);
      expect(list).toHaveLength(1);
      expect(list[0]!.impressions).toBe(1200);
      expect(list[0]!.saves).toBe(7);
    });
  });

  it("Acervo Editorial: aviso NDA sem regras, suggestLeastUsedStory idempotente e ConfirmDialog na Media", async () => {
    const store = setupStore("owner");
    const story = await store.createStory({
      workspaceId: WS_ID,
      title: "Projeto Secreto Omega",
      context: "Cliente Alpha precisava de migração urgente.",
      fact: "Reduzimos custos em 25%.",
      categories: ["win", "decision"],
      sensitive: true,
    });
    const media = await store.createMediaItem({
      workspaceId: WS_ID,
      kind: "post_image",
      mime: "image/png",
      originalName: "diagrama.png",
      size: 4096,
    });

    // suggestLeastUsedStory devolve a mesma sugestão quando returnExisting=true no mesmo dia
    const firstSug = await store.suggestLeastUsedStory(WS_ID, "2026-12-02", { returnExisting: true });
    const secondSug = await store.suggestLeastUsedStory(WS_ID, "2026-12-02", { returnExisting: true });
    expect(firstSug?.id).toBe(story.id);
    expect(secondSug?.id).toBe(story.id);

    render(
      <ToastProvider>
        <EditorialVaultPage initialTab="stories" />
      </ToastProvider>,
    );

    // Mostra aviso real quando há história NDA sem regras de redação configuradas
    expect(
      await screen.findByText(/ainda não definiste termos proibidos de anonimização/i),
    ).toBeDefined();

    // Editar preserva múltiplas categorias
    fireEvent.click(screen.getByRole("button", { name: /Editar história Projeto Secreto Omega/i }));
    fireEvent.click(screen.getByRole("button", { name: /Guardar Alterações/i }));
    await waitFor(async () => {
      const updated = (await store.listStories(WS_ID))[0]!;
      expect(updated.categories).toEqual(["win", "decision"]);
    });

    // Media usa ConfirmDialog acessível em vez de timeout 6s
    fireEvent.click(screen.getByRole("tab", { name: /Media & Ficheiros/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Remover diagrama\.png/i }));
    expect(await screen.findByRole("dialog")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Sim, remover/i }));
    await waitFor(async () => {
      const items = await store.listMediaItems(WS_ID);
      expect(items.some((m) => m.id === media.id)).toBe(false);
    });
  });
});
