// @vitest-environment jsdom
/**
 * Fase 1 — feedback loop reprodutível (red-capable) para o sintoma reportado:
 * "a aplicação atualiza/recarrega sozinha e regressa ao dashboard, mesmo
 * durante o preenchimento de um formulário".
 *
 * Seam: o componente público `App` (AppShell) com `@supabase/supabase-js`
 * mockado — os eventos de auth são os que o supabase-js emite na vida real
 * (INITIAL_SESSION / SIGNED_IN / TOKEN_REFRESHED / SIGNED_OUT).
 * Nenhum pedido de rede sai daqui: VITE_SUPABASE_URL aponta para
 * `example.invalid` (resolução DNS falha, todos os caminhos de erro são
 * apanhados pelo código de boot). O projeto real NUNCA é contactado.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createFakeSupabaseState, fakeSupabaseModule, type FakeSession } from "./testing/fakeSupabase";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";

// Fake partilhado com App.preAuth.test.tsx (testing/fakeSupabase): cliente
// 100 % local, sobrevive a vi.resetModules porque o `state` vive no módulo do
// teste. Nenhum pedido de rede sai daqui: VITE_SUPABASE_URL aponta para
// `example.invalid` (resolução DNS falha, todos os caminhos de erro são
// apanhados pelo código de boot). O projeto real NUNCA é contactado.
const state = createFakeSupabaseState();

function emitAuth(event: string, session: FakeSession | null) {
  state.emit(event, session);
}

/** Linhas que o fake devolve nos selects do arranque (membro + workspace + platform_admins). */
function seedCloudWorkspace(opts?: { isPlatformAdmin?: boolean }) {
  state.rowsFor = (table: string) => {
    if (table === "workspace_members") return [{ workspace_id: WS_ID, role: "owner", welcomed_at: "2026-09-01T00:00:00.000Z" }];
    if (table === "platform_admins") {
      return opts?.isPlatformAdmin ? [{ user_id: USER_ID }] : [];
    }
    if (table === "workspaces") {
      return [
        {
          id: WS_ID,
          name: "Workspace de Teste",
          persona: "P2",
          created_at: "2026-09-01T00:00:00.000Z",
          updated_at: "2026-09-01T00:00:00.000Z",
          ai_quota_monthly_tokens: 100000,
          ai_quota_used_tokens: 123,
        },
      ];
    }
    return []; // todas as outras tabelas de hidratação → vazias
  };
}

vi.mock("@supabase/supabase-js", () => fakeSupabaseModule(state));

function seedPersistedSession() {
  localStorage.setItem(
    "ghost.session",
    JSON.stringify({ id: USER_ID, email: "tester@example.test", demo: false, name: "Tester Example" }),
  );
  localStorage.setItem(
    "ghost.workspace",
    JSON.stringify({
      id: WS_ID,
      name: "Workspace de Teste",
      persona: "P2",
      voice: {
        tone: "direto",
        audience: "CTOs",
        language: "pt-PT",
        volume: "medium",
        preferredHook: null,
        offLimitsTopics: [],
      },
      aiQuotaMonthlyTokens: 100000,
      aiQuotaUsedTokens: 0,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
    }),
  );
}

async function bootFreshApp() {
  // Simula um boot novo (F5): módulos recriados, localStorage preservado.
  vi.resetModules();
  const { useAppStore } = await import("./lib/appState");
  const App = (await import("./App")).default;
  const utils = render(<App />);
  return { utils, useAppStore };
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  state.listeners = [];
  state.session = {
    access_token: "jwt-initial",
    user: {
      id: USER_ID,
      email: "tester@example.test",
      user_metadata: { full_name: "Tester Example" },
      app_metadata: { provider: "email" },
    },
  };
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "fake-anon-key");
  vi.stubEnv("VITE_DEMO_MODE", "false");
  seedCloudWorkspace();
  seedPersistedSession();
});

describe("Sintoma reportado: a app salta sozinha para o dashboard durante edição", () => {
  it(
    "TOKEN_REFRESHED (renovação horária de sessão) NÃO pode mudar a página atual",
    async () => {
    const { utils, useAppStore } = await bootFreshApp();
    // deixa o boot assentar (qualquer que seja a página para onde a app vá hoje)
    await waitFor(() => expect(useAppStore.getState().user).not.toBeNull());

    // O utilizador está a preencher um formulário em Definições:
    act(() => useAppStore.getState().setPage("settings"));
    expect(useAppStore.getState().page).toBe("settings");

    // O supabase-js renova o token (acontece a cada ~h, em fundo, sem o
    // utilizador ter feito nada) e emite TOKEN_REFRESHED:
    const refreshed = state.session
      ? { ...state.session, access_token: "jwt-refreshed" }
      : null;
    // Flush da cadeia assíncrona do handler (o fetch mock resolve em micros-
    // tasks; 300 ms é ordens de magnitude mais que o necessário). Sem este
    // flush a asserção seria um falso verde de timing.
    await act(async () => {
      emitAuth("TOKEN_REFRESHED", refreshed);
      await new Promise((r) => setTimeout(r, 300));
    });

    // A página não pode ter mudado — o formulário vive nesse componente.
    expect(useAppStore.getState().page).toBe("settings");
    // O token novo deve ser apanhado (o sync/Edge Functions precisam dele):
    expect(useAppStore.getState().user?.accessToken).toBe("jwt-refreshed");
    utils.unmount();
  }, 15000);

  it("SIGNED_IN re-emitido para o MESMO utilizador (cross-tab / cliente extra) NÃO pode navegar", async () => {
    const { utils, useAppStore } = await bootFreshApp();
    await waitFor(() => expect(useAppStore.getState().user).not.toBeNull());

    act(() => useAppStore.getState().setPage("stories"));

    const reSigned = state.session ? { ...state.session, access_token: "jwt-2" } : null;
    await act(async () => {
      emitAuth("SIGNED_IN", reSigned);
      await new Promise((r) => setTimeout(r, 300));
    });

    expect(useAppStore.getState().page).toBe("stories");
    utils.unmount();
  });

  it("F5 (boot novo) mantém o ecrã onde o utilizador estava", async () => {
    const first = await bootFreshApp();
    await waitFor(() => expect(first.useAppStore.getState().user).not.toBeNull());
    act(() => first.useAppStore.getState().setPage("contacts"));
    first.utils.unmount();

    // Simula F5: módulos recriados com o mesmo localStorage.
    const second = await bootFreshApp();
    await waitFor(() => expect(second.useAppStore.getState().user).not.toBeNull());
    // O boot pode demorar um tick a hidratar; a página NÃO pode ser alterada
    // por eventos de sessão válidos para o utilizador já persistido:
    await vi.waitFor(() => {
      expect(second.useAppStore.getState().page).toBe("contacts");
    }, { timeout: 1500, interval: 50 });
    second.utils.unmount();
  });

  it("login novo (sem utilizador persistido) com workspace na cloud vai para o dashboard", async () => {
    // Guarda contra sobre-correção: o caminho pós-login/OAuth tem de navegar.
    localStorage.removeItem("ghost.session");
    localStorage.removeItem("ghost.workspace");
    const { utils, useAppStore } = await bootFreshApp();
    await vi.waitFor(() => {
      expect(useAppStore.getState().page).toBe("dashboard");
    }, { timeout: 1500, interval: 50 });
    utils.unmount();
  });

  it("SIGNED_OUT continua a deitar para o ecrã de login", async () => {
    const { utils, useAppStore } = await bootFreshApp();
    await waitFor(() => expect(useAppStore.getState().user).not.toBeNull());

    act(() => {
      state.session = null;
      emitAuth("SIGNED_OUT", null);
    });
    await waitFor(() => expect(useAppStore.getState().user).toBeNull());
    utils.unmount();
  });

  it("H4/CLIENT-01: signIn/signUp reutilizam o cliente singleton — nunca um createClient extra", async () => {
    await bootFreshApp();
    await vi.waitFor(() => expect(state.listeners.length).toBeGreaterThan(0), { timeout: 1000 });
    const callsAtBoot = state.createClientCalls;
    expect(callsAtBoot).toBeGreaterThan(0);

    const { signIn, signUp } = await import("./lib/authService");
    await signIn("tester@example.test", "palavra-passe");
    await signUp("tester@example.test", "palavra-passe");
    await signIn("tester@example.test", "palavra-passe");

    const callsAfter = state.createClientCalls;
    // Clientes extra emitem eventos de auth paralelos (BroadcastChannel) que
    // o AppShell lia como "login" — foi um dos gatilhos do salto p/ dashboard.
    expect(callsAfter).toBe(callsAtBoot);
  });

  it("F5 em page='admin' mantém o platform admin na consola e exibe Administração no menu de perfil (mesmo com INITIAL_SESSION em corrida)", async () => {
    seedCloudWorkspace({ isPlatformAdmin: true });
    localStorage.setItem("ghost.page", "admin");

    const { utils, useAppStore } = await bootFreshApp();
    // Simula a corrida real do supabase-js: INITIAL_SESSION dispara antes de restoreSession() concluir
    await vi.waitFor(() => expect(state.listeners.length).toBeGreaterThan(0), { timeout: 1000 });
    act(() => {
      emitAuth("INITIAL_SESSION", state.session);
    });

    await vi.waitFor(() => {
      expect(useAppStore.getState().isPlatformAdmin).toBe(true);
    }, { timeout: 1500, interval: 25 });

    // O utilizador continua em /admin (não foi expulso para dashboard)
    expect(useAppStore.getState().page).toBe("admin");

    // No menu de perfil da barra lateral, a secção Administração está visível
    const profileBtn = await screen.findByRole("button", { name: /Abrir menu do perfil/i });
    fireEvent.click(profileBtn);
    expect(screen.getByRole("menuitem", { name: "Administração" })).toBeTruthy();

    utils.unmount();
  });

  it("F5 em page='admin' redireciona utilizador não-admin para dashboard e oculta Administração", async () => {
    seedCloudWorkspace({ isPlatformAdmin: false });
    localStorage.setItem("ghost.page", "admin");

    const { utils, useAppStore } = await bootFreshApp();
    await vi.waitFor(() => {
      expect(useAppStore.getState().page).toBe("dashboard");
    }, { timeout: 1500, interval: 25 });

    expect(useAppStore.getState().isPlatformAdmin).toBe(false);
    const profileBtn = await screen.findByRole("button", { name: /Abrir menu do perfil/i });
    fireEvent.click(profileBtn);
    expect(screen.queryByRole("menuitem", { name: "Administração" })).toBeNull();

    utils.unmount();
  });

  it("P2-1: sessão persistida não-demo sem sessão ativa no Supabase é purgada no arranque", async () => {
    state.session = null;
    const { utils, useAppStore } = await bootFreshApp();

    await waitFor(() => {
      expect(useAppStore.getState().user).toBeNull();
      expect(useAppStore.getState().workspace).toBeNull();
    });
    expect(localStorage.getItem("ghost.session")).toBeNull();
    utils.unmount();
  });

  it("exibe faixa Workspace Ativo + Escudo NDA em composer/architect/concierge e sincroniza history.back pós-login com guarda settingsDirty", async () => {
    const { utils, useAppStore } = await bootFreshApp();
    await waitFor(() => expect(useAppStore.getState().workspace).not.toBeNull());

    // Dashboard não mostra a faixa de criação
    expect(screen.queryByTestId("workspace-context-strip")).toBeNull();

    // Composer mostra a faixa com nome do workspace e estado NDA
    act(() => useAppStore.getState().setPage("composer"));
    const strip = await screen.findByTestId("workspace-context-strip");
    expect(strip.textContent).toContain("Workspace de Teste");
    expect(strip.textContent).toMatch(/Escudo NDA ativo|Sem regras NDA/);

    // Navega para settings, marca dirty e tenta Voltar no browser: abre confirmação sem perder settings
    act(() => useAppStore.getState().setPage("settings"));
    await waitFor(() => expect(useAppStore.getState().page).toBe("settings"));
    act(() => useAppStore.getState().setSettingsDirty(true));

    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(await screen.findByText(/Sair sem guardar alterações\?/i)).toBeTruthy();
    expect(useAppStore.getState().page).toBe("settings");

    // Confirma saída e volta para composer
    fireEvent.click(screen.getByRole("button", { name: "Sair e descartar" }));
    await waitFor(() => expect(useAppStore.getState().page).toBe("composer"));

    utils.unmount();
  });

  it("P0: F5 durante o Passo 2 do Onboarding (primeiro_post) mantém page='onboarding' em vez de saltar para o dashboard", async () => {
    seedPersistedSession();
    localStorage.setItem("ghost.page", "onboarding");
    localStorage.setItem(
      `ghost.onboarding.v1:${USER_ID}`,
      JSON.stringify({
        state: {
          step: "primeiro_post",
          name: "Ana",
          persona: "P2",
          archetypeId: null,
          niche: "Tech",
          ideaText: "",
          hideConfidential: false,
          redactionSubstitute: "",
          createdWorkspaceId: WS_ID,
        },
        version: 0,
      }),
    );

    const { utils, useAppStore } = await bootFreshApp();
    await waitFor(() => expect(useAppStore.getState().user).not.toBeNull());
    await new Promise((r) => setTimeout(r, 250));
    expect(useAppStore.getState().page).toBe("onboarding");
    utils.unmount();
  });
});
