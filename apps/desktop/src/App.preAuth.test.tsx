// @vitest-environment jsdom
/**
 * Gate pré-login do AppShell: sem sessão, o primeiro ecrã é a landing
 * pública; o CTA "Começar agora" leva ao LoginPage e o "Voltar ao site"
 * devolve à landing. Nenhum dado de tenant existe nestes ecrãs (RF-01).
 * Seam: `App` com o fake partilhado de supabase-js (mesma técnica de
 * App.authEvents.test.tsx) a devolver sessão vazia.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { createFakeSupabaseState, fakeSupabaseModule } from "./testing/fakeSupabase";

const state = createFakeSupabaseState();

vi.mock("@supabase/supabase-js", () => fakeSupabaseModule(state));

beforeEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  state.listeners = [];
  state.session = null;
  state.createClientCalls = 0;
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "fake-anon-key");
  vi.stubEnv("VITE_DEMO_MODE", "false");
});

async function bootFreshApp() {
  vi.resetModules();
  const App = (await import("./App")).default;
  const utils = render(<App />);
  return { container: utils.container, getByText: utils.getByText, unmount: utils.unmount };
}

const landingVisivel = (container: HTMLElement) =>
  Boolean(container.querySelector("h1")?.textContent?.includes("Autoridade no LinkedIn"));

async function abrirLogin(container: HTMLElement, getByText: (name: string) => HTMLElement) {
  await waitFor(() => expect(landingVisivel(container)).toBe(true));
  fireEvent.click(getByText("Começar agora"));
  await waitFor(() => expect(container.querySelector('[data-testid="login-email"]')).toBeTruthy());
}

describe("AppShell: landing → login → landing sem sessão", () => {
  it("boot sem sessão mostra a landing como primeiro ecrã", async () => {
    const { container, unmount } = await bootFreshApp();
    await waitFor(() => expect(landingVisivel(container)).toBe(true));
    // Nada do shell autenticado nem do ecrã de login:
    expect(container.querySelector('[data-testid="login-email"]')).toBeNull();
    unmount();
  });

  it("CTA de início redireciona para o ecrã de login", async () => {
    const { container, getByText, unmount } = await bootFreshApp();
    await abrirLogin(container, getByText);
    expect(landingVisivel(container)).toBe(false); // landing fora do DOM
    unmount();
  });

  it("'Voltar ao site' devolve à landing sem perder a página", async () => {
    const { container, getByText, unmount } = await bootFreshApp();
    await abrirLogin(container, getByText);
    fireEvent.click(getByText("Voltar ao site"));
    await waitFor(() => expect(landingVisivel(container)).toBe(true));
    unmount();
  });

  it("SIGNED_OUT não atira o visitante de volta à landing a meio do login", async () => {
    // Comportamento intencional e documentado no AppShell: a landing é a
    // porta de entrada num boot novo; quem já pediu o login nesta visita
    // fica no login (eventos de sessão não re-montam o marketing).
    const { container, getByText, unmount } = await bootFreshApp();
    await abrirLogin(container, getByText);
    await act(async () => {
      state.emit("SIGNED_OUT", null);
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(container.querySelector('[data-testid="login-email"]')).toBeTruthy();
    expect(landingVisivel(container)).toBe(false);
    unmount();
  });

  it("permite navegação pré-login da landing para páginas legais e suporte sem placeholders", async () => {
    const { container, getByText, unmount } = await bootFreshApp();
    await waitFor(() => expect(landingVisivel(container)).toBe(true));

    fireEvent.click(getByText("Privacidade"));
    await waitFor(() => expect(container.textContent).toContain("Política de Privacidade"));
    expect(container.textContent).not.toContain("[DATA]");

    fireEvent.click(getByText("Voltar ao site"));
    await waitFor(() => expect(landingVisivel(container)).toBe(true));

    fireEvent.click(getByText("Termos"));
    await waitFor(() => expect(container.textContent).toContain("Termos de Utilização"));
    expect(container.textContent).not.toContain("e, por a,, renuncia");
    expect(container.textContent).not.toContain("[DATA]");
    expect(window.location.hash).toBe("#legal/termos");

    fireEvent.click(getByText("Voltar ao site"));
    await waitFor(() => expect(landingVisivel(container)).toBe(true));

    fireEvent.click(getByText("Tratamento de dados"));
    await waitFor(() => expect(container.textContent).toContain("Tratamento de Dados"));
    expect(container.textContent).not.toContain("dpo@ghostprofile.example");

    fireEvent.click(getByText("Voltar ao site"));
    await waitFor(() => expect(landingVisivel(container)).toBe(true));

    fireEvent.click(getByText("Suporte"));
    await waitFor(() => expect(container.textContent).toContain("comercial@ghostprofile.app"));
    unmount();
  });

  it("permite navegação pré-login a partir do ecrã de login e voltar ao login", async () => {
    const { container, getByText, unmount } = await bootFreshApp();
    await abrirLogin(container, getByText);

    fireEvent.click(getByText("Privacidade"));
    await waitFor(() => expect(container.textContent).toContain("Política de Privacidade"));

    fireEvent.click(getByText("Voltar ao login"));
    await waitFor(() => expect(container.querySelector('[data-testid="login-email"]')).toBeTruthy());
    unmount();
  });

  it("botão 'Entrar' na landing abre o LoginPage no modo signin", async () => {
    const { container, unmount } = await bootFreshApp();
    await waitFor(() => expect(landingVisivel(container)).toBe(true));

    const loginNav = container.querySelector('[data-testid="landing-login-nav"]') as HTMLElement;
    expect(loginNav).toBeTruthy();
    fireEvent.click(loginNav);

    await waitFor(() => expect(container.querySelector('[data-testid="login-email"]')).toBeTruthy());
    const tabSignIn = container.querySelector('[data-testid="login-tab-signin"]');
    const tabSignUp = container.querySelector('[data-testid="login-tab-signup"]');
    expect(tabSignIn?.getAttribute("aria-pressed")).toBe("true");
    expect(tabSignUp?.getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("Entrar");
    unmount();
  });

  it("o botão Voltar do browser regressa ao ecrã anterior em vez de sair do site", async () => {
    const { container, getByText, unmount } = await bootFreshApp();
    await abrirLogin(container, getByText);
    expect(landingVisivel(container)).toBe(false);

    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 50));
    });
    await waitFor(() => expect(landingVisivel(container)).toBe(true));
    unmount();
  });

  it("CTA 'Começar agora' na landing abre o LoginPage no modo signup quando cloud está configurada", async () => {
    const { container, getByText, unmount } = await bootFreshApp();
    await abrirLogin(container, getByText);

    const tabSignIn = container.querySelector('[data-testid="login-tab-signin"]');
    const tabSignUp = container.querySelector('[data-testid="login-tab-signup"]');
    expect(tabSignIn?.getAttribute("aria-pressed")).toBe("false");
    expect(tabSignUp?.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("Criar a minha conta");
    unmount();
  });

  it("abre diretamente via hash #legal/privacidade após F5/reload", async () => {
    window.history.replaceState(null, "", "/#legal/privacidade");
    const { container, unmount } = await bootFreshApp();
    await waitFor(() => expect(container.textContent).toContain("Centro Legal & Privacidade"));
    expect(container.textContent).toContain("Lei n.º 22/11");
    unmount();
  });

  it("preserva o e-mail preenchido no Login ao consultar Privacidade e voltar ao login", async () => {
    const { container, getByText, unmount } = await bootFreshApp();
    await abrirLogin(container, getByText);

    const emailInput = container.querySelector('[data-testid="login-email"]') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: "ana@empresa.ao" } });

    fireEvent.click(getByText("Privacidade"));
    await waitFor(() => expect(container.textContent).toContain("Centro Legal & Privacidade"));

    fireEvent.click(getByText("Voltar ao login"));
    await waitFor(() => {
      const restored = container.querySelector('[data-testid="login-email"]') as HTMLInputElement | null;
      expect(restored?.value).toBe("ana@empresa.ao");
    });
    unmount();
  });

  it("exige aceitação dos Termos e Privacidade antes de criar conta por e-mail", async () => {
    const { container, getByText, unmount } = await bootFreshApp();
    await abrirLogin(container, getByText);

    const emailInput = container.querySelector('[data-testid="login-email"]') as HTMLInputElement;
    const passInput = container.querySelector('[data-testid="login-password"]') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: "novo@empresa.ao" } });
    fireEvent.change(passInput, { target: { value: "SegredoForte123!" } });

    const submitBtn = container.querySelector('[data-testid="login-signup"]') as HTMLButtonElement;
    const consentCheckbox = container.querySelector('[data-testid="signup-consent"]') as HTMLInputElement;
    expect(consentCheckbox).toBeTruthy();
    expect(consentCheckbox.checked).toBe(false);
    expect(submitBtn.disabled).toBe(true);

    fireEvent.click(consentCheckbox);
    expect(consentCheckbox.checked).toBe(true);
    expect(submitBtn.disabled).toBe(false);
    unmount();
  });
});
