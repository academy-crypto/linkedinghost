// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@ghost/domain";
import SettingsPage from "./SettingsPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { generateDraftWithAI } from "./lib/generateAi";
import { resetMultichannelMemoryStore } from "./lib/multichannelService";
import { MemoryStore } from "./lib/store";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

const BASE_WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Luciano Amós",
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
  aiQuotaUsedTokens: 15000,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

function renderSettings() {
  return render(
    <ToastProvider>
      <SettingsPage />
    </ToastProvider>,
  );
}

describe("SettingsPage — Correções P0 + P1 (NDA, Voice DNA, LinkedIn, Equipa, A11y)", () => {
  let store: MemoryStore;

  beforeEach(() => {
    localStorage.clear();
    resetMultichannelMemoryStore();
    vi.unstubAllEnvs();
    store = new MemoryStore();
    store.hydrateWorkspace(BASE_WORKSPACE);
    useAppStore.setState({
      store,
      workspace: BASE_WORKSPACE,
      user: { id: USER_ID, email: "owner@teste.pt", name: "Luciano Amós", demo: true },
      currentUserRole: "owner",
      isPlatformAdmin: false,
      page: "settings",
      settingsDirty: false,
      linkedInStatus: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Aba 1: Estúdio abre Drawer de Calibração, impõe maxLength, permite limpar Público-Alvo, guarda Voice DNA, Keywords e Evidências", async () => {
    renderSettings();

    // Estúdio de Perfil visível no palco principal da Aba 1
    expect(await screen.findByTestId("profile-studio-tab")).toBeTruthy();
    expect(screen.getByRole("progressbar")).toBeTruthy();

    // Abrir Drawer de Calibração de Voz & Identidade
    fireEvent.click(screen.getByTestId("open-voice-drawer-btn"));

    // Códigos internos P1-P5 não aparecem no seletor de Perfil Editorial
    const personaSelect = screen.getByLabelText("Perfil Editorial") as HTMLSelectElement;
    expect(personaSelect.textContent).not.toMatch(/\bP2\b/);

    // maxLength alinhado com VoiceConfigSchema
    const toneInput = screen.getByLabelText("Tom de Voz") as HTMLInputElement;
    const audienceInput = screen.getByLabelText("Público-Alvo") as HTMLInputElement;
    expect(toneInput.maxLength).toBe(80);
    expect(audienceInput.maxLength).toBe(200);

    // Limpar Público-Alvo guarda vazio sem reverter silenciosamente
    fireEvent.change(audienceInput, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Idioma das Publicações"), {
      target: { value: "en-US" },
    });
    fireEvent.change(screen.getByLabelText(/Estilo de Abertura Preferido/i), {
      target: { value: "contradiction" },
    });
    fireEvent.change(screen.getByLabelText(/Temas fora de âmbito/i), {
      target: { value: "Política partidária" },
    });
    fireEvent.change(screen.getByLabelText(/Vocabulário proibido/i), {
      target: { value: "sinergia" },
    });

    // Cadência semanal no sub-separador Cadência & Fuso
    fireEvent.click(screen.getByRole("tab", { name: /Cadência & Fuso/i }));
    fireEvent.change(screen.getByLabelText("Cadência Semanal"), {
      target: { value: "high" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Guardar alterações" }));

    await waitFor(() => {
      const ws = useAppStore.getState().workspace!;
      expect(ws.voice.audience).toBe("");
      expect(ws.voice.language).toBe("en-US");
      expect(ws.voice.volume).toBe("high");
      expect(ws.voice.preferredHook).toBe("contradiction");
      expect(ws.voice.offLimitsTopics).toEqual(["Política partidária"]);
      expect(ws.profile?.vocabulary).toEqual(["sinergia"]);
    });

    // Keywords & Referência no sub-separador correspondente
    fireEvent.click(screen.getByRole("tab", { name: /Keywords & Referência/i }));
    expect(screen.getByText(/Biblioteca de Referência Editorial/i)).toBeTruthy();

    const kwInput = screen.getByLabelText(/Palavras-chave prioritárias/i) as HTMLInputElement;
    fireEvent.change(kwInput, { target: { value: "liderança" } });
    expect(screen.getByText(/pelo menos 2 palavras-chave prioritárias/i)).toBeTruthy();
    fireEvent.change(kwInput, { target: { value: "liderança, engenharia, liderança" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar alterações" }));

    await waitFor(async () => {
      const kp = await store.getKeywordProfile(WS_ID);
      expect(kp?.priorityKeywords).toEqual(["liderança", "engenharia"]);
    });

    // Banco de Evidências no sub-separador Factos & Evidências
    fireEvent.click(screen.getByRole("tab", { name: /Factos & Evidências/i }));
    fireEvent.change(screen.getByLabelText("Facto ou resultado"), {
      target: { value: "Redução de incidentes" },
    });
    fireEvent.change(screen.getByLabelText("Número / métrica"), {
      target: { value: "38%" },
    });
    fireEvent.change(screen.getByLabelText("Fonte / relatório"), {
      target: { value: "Auditoria Q4" },
    });
    const drawer = screen.getByTestId("voice-identity-drawer");
    fireEvent.click(within(drawer).getByRole("button", { name: "Adicionar" }));

    expect(await screen.findByText(/Redução de incidentes/i)).toBeTruthy();
  });

  it("Aba 2: recupera avatar partido para iniciais, unifica estado expirado e não duplica LinkedIn", async () => {
    const expiredIso = new Date(Date.now() - 86_400_000).toISOString();
    vi.spyOn(store, "getLinkedInConnection").mockResolvedValue({
      id: "conn-li-1",
      workspaceId: WS_ID,
      provider: "linkedin",
      status: "expired",
      scopes: ["w_member_social", "openid", "profile", "email"],
      tokenRef: null,
      connectedAt: "2026-09-18T04:21:25.000Z",
      expiresAt: expiredIso,
      profileSnapshot: {
        source: "linkedin_oidc_userinfo",
        sub: "sub-1",
        name: "Luciano Amós",
        email: "lucianoamos@gmail.com",
        picture: "https://media.licdn.com/expired.jpg",
        fetchedAt: "2026-09-18T04:21:25.000Z",
      },
      snapshotSyncedAt: "2026-09-18T04:21:25.000Z",
      createdAt: "2026-09-18T04:21:25.000Z",
      updatedAt: "2026-09-18T04:21:25.000Z",
    });

    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: /Canais de Publicação/i }));

    // LinkedIn não aparece duplicado em Outros Canais
    expect(await screen.findByTestId("channel-row-x")).toBeTruthy();
    expect(screen.queryByTestId("channel-row-linkedin")).toBeNull();

    // Banner único de reconexão sem mensagem contraditória
    const banner = await screen.findByTestId("linkedin-reconnect-banner");
    expect(banner.textContent).toContain("A autorização do LinkedIn expirou");
    expect(screen.queryByText(/Sem conta LinkedIn vinculada/i)).toBeNull();

    // Avatar partido dispara onError e faz fallback para iniciais "LA"
    const img = screen.getByAltText("Luciano Amós");
    fireEvent.error(img);
    const fallback = await screen.findByTestId("linkedin-avatar-fallback");
    expect(fallback.textContent).toBe("LA");
  });

  it("Aba 3: mostra singular correto, bloqueia regra auto-referencial e testa proteção no simulador", async () => {
    await store.createRedactionRule({
      workspaceId: WS_ID,
      forbiddenTerm: "XP",
      substituteTerm: "uma corretora",
    });

    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: /Proteção NDA/i }));

    expect(await screen.findByText("1 regra ativa")).toBeTruthy();

    // Bloqueia regra auto-referencial
    fireEvent.change(screen.getByLabelText(/Termo confidencial/i), {
      target: { value: "Banco X" },
    });
    fireEvent.change(screen.getByLabelText(/Substituto seguro/i), {
      target: { value: "Ex-Banco X" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar regra" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("não pode conter o próprio termo proibido");

    // Micro-simulador protege "XP" sem corromper "experiência"
    fireEvent.change(screen.getByLabelText(/Frase original/i), {
      target: { value: "A minha experiência na XP foi decisiva." },
    });
    const output = screen.getByTestId("nda-simulator-output");
    expect(output.textContent).toBe("A minha experiência na uma corretora foi decisiva.");
  });

  it("Aba 4 & 5: seleciona papel no convite, lista/cancela pendentes, bloqueia member e deriva endpoint MCP da env", async () => {
    vi.stubEnv("VITE_DELIVERY_WORKER_URL", "https://worker.meu-dominio.dev");

    await store.createWorkspace({ name: "Aux", persona: "P2" });
    const memberAdded = await store.inviteMember({
      workspaceId: WS_ID,
      email: "colega@empresa.pt",
      role: "member",
    });
    expect(memberAdded.status).toBe("pending");

    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: /Equipa & Governança/i }));

    // Convite pendente visível e revogável
    expect(await screen.findByText("colega@empresa.pt")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Cancelar convite para colega@empresa.pt/i }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sim, cancelar convite" }));
    await waitFor(() => {
      expect(screen.queryByText("colega@empresa.pt")).toBeNull();
    });

    // Painel 2FA e Audit Log presentes para owner
    expect(screen.getByText(/Segurança da Conta/i)).toBeTruthy();
    expect(screen.getByText(/Registo de Atividade do Workspace/i)).toBeTruthy();

    // Aba 5: Endpoint MCP vem de VITE_DELIVERY_WORKER_URL e botão Copiar JSON fica desativado sem chave
    fireEvent.click(screen.getByRole("tab", { name: /Avançado/i }));
    const urlInput = (await screen.findByLabelText(/Endereço do servidor MCP/i)) as HTMLInputElement;
    expect(urlInput.value).toBe("https://worker.meu-dominio.dev/mcp");
    const copyJsonBtn = screen.getByRole("button", { name: "Copiar JSON MCP" }) as HTMLButtonElement;
    expect(copyJsonBtn.disabled).toBe(true);

    // RBAC member bloqueia mutações nas abas
    useAppStore.setState({ currentUserRole: "member" });
    fireEvent.click(screen.getByRole("tab", { name: /Perfil & Estúdio/i }));
    expect(await screen.findByTestId("settings-member-readonly-banner")).toBeTruthy();
  });

  it("Navegação de separadores por teclado segue padrão WAI-ARIA Tabs", () => {
    renderSettings();

    const firstTab = screen.getByRole("tab", { name: /Perfil & Estúdio/i });
    firstTab.focus();
    fireEvent.keyDown(firstTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: /Canais de Publicação/i }).getAttribute("aria-selected")).toBe(
      "true",
    );

    fireEvent.keyDown(screen.getByRole("tab", { name: /Canais de Publicação/i }), { key: "End" });
    expect(screen.getByRole("tab", { name: /Avançado/i }).getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(screen.getByRole("tab", { name: /Avançado/i }), { key: "Home" });
    expect(firstTab.getAttribute("aria-selected")).toBe("true");
  });

  it("generateDraftWithAI sanitiza topic/story e nunca envia forbiddenTerm em claro em variables.redaction", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ text: "Post seguro sobre uma corretora.", runId: "run-1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await generateDraftWithAI(
      store,
      BASE_WORKSPACE,
      {
        workspaceId: WS_ID,
        topic: "Experiência na XP",
        story: {
          title: "Projeto XP",
          context: "Na XP reduzimos custos",
          fact: "Resultado na XP",
          categories: ["learning"],
        },
        keywords: ["liderança", "equipa"],
        voice: BASE_WORKSPACE.voice,
        redactionRules: [
          { forbiddenTerm: "XP", substituteTerm: "uma corretora", isActive: true },
        ],
      },
      undefined,
      "jwt-token",
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? "{}"));
    expect(body.variables.topic).toBe("Experiência na uma corretora");
    expect(body.variables.story).not.toMatch(/\bXP\b/);
    expect(body.variables.redaction).not.toContain("XP");
    expect(body.variables.redaction).toContain("uma corretora");
  });

  it("amplia anyUnsavedChanges para formulários de Evidências, Referência, NDA, Convites e Chave API", async () => {
    renderSettings();
    expect(useAppStore.getState().settingsDirty).toBe(false);

    fireEvent.click(screen.getByTestId("open-voice-drawer-btn"));
    fireEvent.click(screen.getByRole("tab", { name: /Factos & Evidências/i }));

    // Evidência em curso
    fireEvent.change(screen.getByLabelText("Facto ou resultado"), { target: { value: "Novo facto" } });
    expect(useAppStore.getState().settingsDirty).toBe(true);
    fireEvent.change(screen.getByLabelText("Facto ou resultado"), { target: { value: "" } });
    expect(useAppStore.getState().settingsDirty).toBe(false);

    // Documento de referência em curso
    fireEvent.click(screen.getByRole("tab", { name: /Keywords & Referência/i }));
    fireEvent.change(screen.getByLabelText("Título do guia"), { target: { value: "Guia Marca" } });
    expect(useAppStore.getState().settingsDirty).toBe(true);
    fireEvent.change(screen.getByLabelText("Título do guia"), { target: { value: "" } });
    expect(useAppStore.getState().settingsDirty).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: /Fechar calibração/i }));

    // Regra NDA em curso
    fireEvent.click(screen.getByRole("tab", { name: /Proteção NDA/i }));
    fireEvent.change(await screen.findByLabelText(/Termo confidencial/i), { target: { value: "Cliente X" } });
    expect(useAppStore.getState().settingsDirty).toBe(true);
    fireEvent.change(screen.getByLabelText(/Termo confidencial/i), { target: { value: "" } });
    expect(useAppStore.getState().settingsDirty).toBe(false);

    // Convite em curso
    fireEvent.click(screen.getByRole("tab", { name: /Equipa & Governança/i }));
    fireEvent.change(await screen.findByLabelText(/E-mail do novo membro/i), {
      target: { value: "novo@empresa.pt" },
    });
    expect(useAppStore.getState().settingsDirty).toBe(true);
    fireEvent.change(screen.getByLabelText(/E-mail do novo membro/i), { target: { value: "" } });
    expect(useAppStore.getState().settingsDirty).toBe(false);

    // Chave API em curso
    fireEvent.click(screen.getByRole("tab", { name: /Avançado/i }));
    fireEvent.change(await screen.findByLabelText(/Nome da chave/i), {
      target: { value: "Claude Desktop" },
    });
    expect(useAppStore.getState().settingsDirty).toBe(true);
  });

  it("avisa antes do redirect OAuth do LinkedIn quando há alterações por guardar", async () => {
    renderSettings();
    fireEvent.click(screen.getByTestId("open-voice-drawer-btn"));
    fireEvent.click(screen.getByRole("tab", { name: /Factos & Evidências/i }));
    fireEvent.change(screen.getByLabelText("Facto ou resultado"), { target: { value: "Draft" } });
    expect(useAppStore.getState().settingsDirty).toBe(true);

    fireEvent.click(screen.getByRole("tab", { name: /Canais de Publicação/i }));
    fireEvent.click(await screen.findByTestId("connect-linkedin-btn"));

    expect(
      await screen.findByText(/Sair para ligar o LinkedIn sem guardar alterações\?/i),
    ).toBeTruthy();
  });
});
