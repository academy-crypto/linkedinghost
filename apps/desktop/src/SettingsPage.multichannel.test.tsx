// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@ghost/domain";
import SettingsPage from "./SettingsPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { resetMultichannelMemoryStore } from "./lib/multichannelService";
import { MemoryStore } from "./lib/store";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const WORKER_URL = "https://delivery.example.workers.dev";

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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderSettings() {
  return render(
    <ToastProvider>
      <SettingsPage />
    </ToastProvider>,
  );
}

describe("SettingsPage — Multi-Canal & Workspace API Keys", () => {
  let store: MemoryStore;

  beforeEach(() => {
    localStorage.clear();
    resetMultichannelMemoryStore();
    vi.unstubAllEnvs();
    window.history.replaceState({}, "", "/settings");
    store = new MemoryStore();
    store.hydrateWorkspace(BASE_WORKSPACE);
    useAppStore.setState({
      store,
      workspace: BASE_WORKSPACE,
      user: { id: USER_ID, email: "owner@teste.pt", name: "Ana Silva", demo: true },
      currentUserRole: "owner",
      isPlatformAdmin: false,
      page: "settings",
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("liga e desliga um canal multi-canal com confirmação explícita em modo manual/demo", async () => {
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: /Canais de Publicação/i }));

    const xRow = await screen.findByTestId("channel-row-x");
    expect(within(xRow).getByText("Desligado")).toBeTruthy();
    expect(screen.queryByTestId("zernio-hub-panel")).toBeNull();

    fireEvent.click(within(xRow).getByRole("button", { name: /Ligar X/i }));

    const transportSelect = screen.getByLabelText("Método de ligação") as HTMLSelectElement;
    fireEvent.change(transportSelect, { target: { value: "direct" } });
    fireEvent.change(screen.getByLabelText("Identificador / @utilizador"), {
      target: { value: "@ana_exec" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Guardar ligação" }));

    await waitFor(() => {
      expect(within(xRow).getByText("Ligado")).toBeTruthy();
      expect(within(xRow).getByText("@ana_exec")).toBeTruthy();
      expect(within(xRow).getByText("Ligação direta")).toBeTruthy();
    });

    fireEvent.click(within(xRow).getByRole("button", { name: /Desligar X/i }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Desligar X");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sim, desligar" }));

    await waitFor(() => {
      expect(within(xRow).getByText("Desligado")).toBeTruthy();
    });
  });

  it("restringe visualmente a gestão de chaves API quando o papel é member", async () => {
    useAppStore.setState({ currentUserRole: "member" });
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: /Avançado/i }));

    const restricted = await screen.findByTestId("api-keys-role-restricted");
    expect(restricted.textContent).toContain("proprietários e administradores");
    expect(screen.queryByLabelText("Nome da chave")).toBeNull();
  });

  it("cria chave API com aviso de controlo humano, exibe rawKey uma vez, atualiza JSON MCP e revoga com confirmação", async () => {
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: /Avançado/i }));

    const nameInput = await screen.findByLabelText("Nome da chave");
    fireEvent.change(nameInput, { target: { value: "Claude Desktop" } });

    const publishScopeCheckbox = screen.getByRole("checkbox", { name: /publish:approved/i });
    fireEvent.click(publishScopeCheckbox);

    const rf05Warning = screen.getByTestId("rf05-publish-approved-warning");
    expect(rf05Warning.textContent).toContain("Controlo humano obrigatório");

    fireEvent.click(screen.getByRole("button", { name: /Gerar chave API/i }));

    const revealedBox = await screen.findByTestId("revealed-api-key-box");
    expect(revealedBox.textContent).toMatch(/gp_live_[0-9a-f]{32}/);

    const mcpPre = screen.getByTestId("mcp-config-json");
    expect(mcpPre.textContent).toContain("/mcp");
    expect(mcpPre.textContent).toContain("gp_live_");

    fireEvent.click(screen.getByRole("button", { name: "Já guardei" }));
    expect(screen.queryByTestId("revealed-api-key-box")).toBeNull();

    const revokeBtn = await screen.findByRole("button", { name: /Revogar chave Claude Desktop/i });
    fireEvent.click(revokeBtn);

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sim, revogar" }));

    await waitFor(() => {
      expect(screen.getByText("Revogada")).toBeTruthy();
    });
  });

  describe("Live OAuth & Zernio Hub (VITE_DELIVERY_WORKER_URL + sessão autenticada)", () => {
    beforeEach(() => {
      vi.stubEnv("VITE_DELIVERY_WORKER_URL", WORKER_URL);
      useAppStore.setState({
        user: {
          id: USER_ID,
          email: "owner@teste.pt",
          name: "Ana Silva",
          demo: false,
          accessToken: "jwt-live-token",
        },
      });
    });

    it("liga Bluesky com App Password, inicia OAuth X e Mastodon, e importa contas Zernio", async () => {
      const assignSpy = vi.fn();
      vi.stubGlobal("location", {
        ...window.location,
        assign: assignSpy,
      });

      const connectionsState: Array<Record<string, unknown>> = [];
      let hasZernioKey = false;
      const zernioAccountsState = [
        {
          accountId: "zn-acc-1",
          channel: "threads",
          handle: "@ana.threads",
          displayName: "Ana Threads",
          alreadyImported: false,
        },
      ];

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        const method = init?.method ?? "GET";

        if (url.pathname === "/api/connections" && method === "GET") {
          return jsonResponse({ connections: connectionsState });
        }
        if (url.pathname === "/api/connections/x/start" && method === "GET") {
          return jsonResponse({ authorizeUrl: "https://twitter.com/i/oauth2/authorize?state=x1" });
        }
        if (url.pathname === "/api/connections/bluesky" && method === "POST") {
          const body = JSON.parse(String(init?.body ?? "{}"));
          const conn = {
            id: "conn-bsky-1",
            workspaceId: WS_ID,
            provider: "bluesky",
            status: "connected",
            transport: "direct",
            handle: body.handle,
            displayName: "Ana Bsky",
          };
          connectionsState.push(conn);
          return jsonResponse({ connection: conn });
        }
        if (url.pathname === "/api/connections/mastodon/start" && method === "POST") {
          return jsonResponse({
            authorizeUrl: "https://mastodon.social/oauth/authorize?client_id=m1",
          });
        }
        if (url.pathname === "/api/connections/zernio/accounts" && method === "GET") {
          return jsonResponse({
            hasKey: hasZernioKey,
            accounts: hasZernioKey ? zernioAccountsState : [],
          });
        }
        if (url.pathname === "/api/connections/zernio/key" && method === "POST") {
          hasZernioKey = true;
          return jsonResponse({ ok: true });
        }
        if (url.pathname === "/api/connections/zernio/import" && method === "POST") {
          const conn = {
            id: "conn-threads-z1",
            workspaceId: WS_ID,
            provider: "threads",
            status: "connected",
            transport: "zernio",
            handle: "@ana.threads",
            displayName: "Ana Threads",
          };
          connectionsState.push(conn);
          zernioAccountsState[0] = { ...zernioAccountsState[0]!, alreadyImported: true };
          return jsonResponse({ importedCount: 1, connections: [conn] });
        }
        if (url.pathname === "/api/connections/conn-bsky-1" && method === "DELETE") {
          const idx = connectionsState.findIndex((c) => c.id === "conn-bsky-1");
          if (idx >= 0) connectionsState.splice(idx, 1);
          return jsonResponse({ ok: true });
        }
        return jsonResponse({ error: `Unhandled ${method} ${url.pathname}` }, 404);
      });
      vi.stubGlobal("fetch", fetchMock);

      renderSettings();
      fireEvent.click(screen.getByRole("tab", { name: /Canais de Publicação/i }));

      // 1. X inicia OAuth direto
      const xRow = await screen.findByTestId("channel-row-x");
      fireEvent.click(within(xRow).getByRole("button", { name: /Ligar X/i }));
      await waitFor(() => {
        expect(assignSpy).toHaveBeenCalledWith("https://twitter.com/i/oauth2/authorize?state=x1");
      });

      // 2. Bluesky inline form com type="password"
      const bskyRow = screen.getByTestId("channel-row-bluesky");
      fireEvent.click(within(bskyRow).getByRole("button", { name: /Ligar Bluesky/i }));
      const pwInput = screen.getByLabelText(/Palavra-passe de aplicação/i) as HTMLInputElement;
      expect(pwInput.type).toBe("password");

      fireEvent.change(screen.getByLabelText(/Nome de utilizador Bluesky/i), {
        target: { value: "@ana.bsky.social" },
      });
      fireEvent.change(pwInput, { target: { value: "abcd-efgh-ijkl-mnop" } });
      fireEvent.click(screen.getByRole("button", { name: "Conectar Bluesky" }));

      await waitFor(() => {
        expect(within(bskyRow).getByText("Ligado")).toBeTruthy();
        expect(within(bskyRow).getByText("@ana.bsky.social")).toBeTruthy();
      });

      // 3. Mastodon inline form com default https://mastodon.social
      const mastodonRow = screen.getByTestId("channel-row-mastodon");
      fireEvent.click(within(mastodonRow).getByRole("button", { name: /Ligar Mastodon/i }));
      const instanceInput = screen.getByLabelText("Servidor Mastodon") as HTMLInputElement;
      expect(instanceInput.value).toBe("https://mastodon.social");
      fireEvent.click(screen.getByRole("button", { name: "Autorizar Mastodon" }));
      await waitFor(() => {
        expect(assignSpy).toHaveBeenCalledWith(
          "https://mastodon.social/oauth/authorize?client_id=m1",
        );
      });

      // 4. Hub Zernio: guardar chave API, listar contas e importar selecionadas
      const zernioPanel = screen.getByTestId("zernio-hub-panel");
      fireEvent.change(within(zernioPanel).getByLabelText("Chave de acesso Zernio"), {
        target: { value: "zn_live_test_key" },
      });
      fireEvent.click(within(zernioPanel).getByRole("button", { name: "Guardar chave" }));

      const checkbox = await within(zernioPanel).findByRole("checkbox");
      fireEvent.click(checkbox);
      fireEvent.click(within(zernioPanel).getByRole("button", { name: "Importar selecionadas" }));

      const threadsRow = screen.getByTestId("channel-row-threads");
      await waitFor(() => {
        expect(within(threadsRow).getByText("Ligado")).toBeTruthy();
        expect(within(threadsRow).getByText("@ana.threads")).toBeTruthy();
      });

      // 5. Desligar Bluesky via DELETE /api/connections/:id
      fireEvent.click(within(bskyRow).getByRole("button", { name: /Desligar Bluesky/i }));
      const dialog = screen.getByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: "Sim, desligar" }));

      await waitFor(() => {
        expect(within(bskyRow).getByText("Desligado")).toBeTruthy();
      });
    });

    it("trata ?connected=x e ?oauth_error=... na SettingsPage, atualiza lista e limpa query params", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          connections: [
            {
              id: "conn-x-1",
              workspaceId: WS_ID,
              provider: "x",
              status: "connected",
              transport: "direct",
              handle: "@ana_x",
            },
          ],
        }),
      );
      vi.stubGlobal("fetch", fetchMock);
      const replaceSpy = vi.spyOn(window.history, "replaceState");

      window.history.replaceState({}, "", "/settings?connected=x");
      replaceSpy.mockClear();

      renderSettings();

      const successBanner = await screen.findByTestId("oauth-success-banner");
      expect(successBanner.textContent).toContain("X (Twitter) ligada com sucesso");
      expect(replaceSpy).toHaveBeenCalledWith({}, document.title, "/settings");

      const xRow = await screen.findByTestId("channel-row-x");
      await waitFor(() => {
        expect(within(xRow).getByText("@ana_x")).toBeTruthy();
      });

      cleanup();
      replaceSpy.mockClear();
      window.history.replaceState({}, "", "/settings?oauth_error=access_denied");
      replaceSpy.mockClear();

      renderSettings();

      const errorBanner = await screen.findByTestId("oauth-error-banner");
      expect(errorBanner.textContent).toContain("autorização foi cancelada");
      expect(errorBanner.textContent).not.toContain("access_denied");
      expect(replaceSpy).toHaveBeenCalledWith({}, document.title, "/settings");
    });
  });

  it("alterna workspace null -> ws -> null sem crash de Rules of Hooks (P0-7)", async () => {
    act(() => {
      useAppStore.setState({ workspace: null });
    });

    renderSettings();
    expect(
      screen.getByText(/Completa a configuração inicial para aceder às definições e governação/i),
    ).toBeTruthy();

    act(() => {
      useAppStore.setState({ workspace: BASE_WORKSPACE });
    });

    fireEvent.click(screen.getByRole("tab", { name: /Canais de Publicação/i }));
    expect(await screen.findByTestId("channel-row-x")).toBeTruthy();

    act(() => {
      useAppStore.setState({ workspace: null });
    });

    expect(
      screen.getByText(/Completa a configuração inicial para aceder às definições e governação/i),
    ).toBeTruthy();
  });

  it("particiona definições em 5 separadores e expõe toggle NDA acessível com role=switch", async () => {
    await store.createRedactionRule({
      workspaceId: WS_ID,
      forbiddenTerm: "ACME Corp",
      substituteTerm: "Empresa Parceira",
    });

    renderSettings();

    expect(screen.getByRole("tab", { name: /Perfil & Estúdio/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Canais de Publicação/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Proteção NDA/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Equipa & Governança/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Avançado/i })).toBeTruthy();

    // Ao abrir o Drawer de Voz & Identidade, os campos editáveis têm labels associadas via htmlFor/id
    fireEvent.click(screen.getByTestId("open-voice-drawer-btn"));
    expect((screen.getByLabelText(/Nome do Workspace/i) as HTMLInputElement).value).toBe("Estúdio Editorial");
    fireEvent.click(screen.getByRole("button", { name: /Fechar calibração/i }));

    // Muda para Proteção NDA e valida role="switch" + aria-checked
    fireEvent.click(screen.getByRole("tab", { name: /Proteção NDA/i }));
    const sw = await screen.findByRole("switch", { name: /Regra NDA: ACME Corp/i });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(sw.className).not.toContain("focus:outline-none");

    fireEvent.click(sw);
    await waitFor(() => {
      expect(sw.getAttribute("aria-checked")).toBe("false");
    });
  });

  it("edita e guarda niche e bannedFramings no Drawer de Voz & Identidade sem secção legada de recalibração", async () => {
    renderSettings();

    expect(screen.queryByText(/Recalibrar Onboarding/i)).toBeNull();
    fireEvent.click(screen.getByTestId("open-voice-drawer-btn"));

    const nicheInput = screen.getByLabelText("Área / Tema Principal") as HTMLInputElement;
    const bannedInput = screen.getByLabelText("Expressões a evitar (uma por linha)") as HTMLTextAreaElement;
    expect(nicheInput.value).toBe("");
    expect(bannedInput.value).toBe("");

    fireEvent.change(nicheInput, { target: { value: "FinTech B2B" } });
    fireEvent.change(bannedInput, {
      target: { value: "Tenho o prazer de anunciar\n\nTenho o prazer de anunciar\n5 lições" },
    });

    const discardBtn = screen.getByRole("button", { name: "Descartar" }) as HTMLButtonElement;
    const saveBtn = screen.getByRole("button", { name: "Guardar alterações" }) as HTMLButtonElement;
    expect(discardBtn.disabled).toBe(false);
    expect(saveBtn.disabled).toBe(false);

    fireEvent.click(discardBtn);
    expect(nicheInput.value).toBe("");
    expect(bannedInput.value).toBe("");
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(nicheInput, { target: { value: "Engenharia de Produto" } });
    fireEvent.change(bannedInput, {
      target: { value: "Tenho o prazer de anunciar\nNeste post vou partilhar\nTenho o prazer de anunciar" },
    });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(useAppStore.getState().workspace?.profile?.niche).toBe("Engenharia de Produto");
    });
    expect(useAppStore.getState().workspace?.profile?.bannedFramings).toEqual([
      "Tenho o prazer de anunciar",
      "Neste post vou partilhar",
    ]);
    expect(bannedInput.value).toBe("Tenho o prazer de anunciar\nNeste post vou partilhar");
  });
});
