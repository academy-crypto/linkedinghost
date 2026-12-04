// @vitest-environment jsdom
/**
 * A landing é o primeiro ecrã da plataforma para quem não tem sessão.
 * Testa: (1) hierarquia e secções reais, (2) CTAs de início e planos com `selectedTier`,
 * (3) alternância Mensal/Anual e explorador em 3 separadores, (4) menu mobile e FAQ válidos,
 * (5) ausência de jargão interno, travessões U+2014, promessas legadas e métricas fabricadas.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import LandingPage from "./LandingPage";

afterEach(cleanup);

describe("LandingPage", () => {
  it("apresenta o hero e as secções principais da página", () => {
    render(<LandingPage onStart={() => undefined} />);
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /Autoridade no LinkedIn sem soar a IA, sem inventar números e sem expor clientes/,
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: /Por que a IA genérica queima credibilidade sénior no LinkedIn/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: /Três camadas que blindam cada publicação antes da tua revisão/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: /Planos em Kwanzas, pagos localmente sem cartão internacional/ }),
    ).toBeTruthy();
  });

  it("todos os CTAs de início chamam onStart sem conflito de data-testid", () => {
    const onStart = vi.fn();
    render(<LandingPage onStart={onStart} />);
    const allCtas = [
      screen.getByTestId("landing-start-nav"),
      screen.getByTestId("landing-start-mobile"),
      screen.getByTestId("landing-start"),
      screen.getByTestId("landing-start-offer"),
      screen.getByTestId("landing-start-footer"),
    ];
    expect(allCtas).toHaveLength(5);
    fireEvent.click(screen.getByText("Começar agora"));
    expect(onStart).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("landing-start"));
    expect(onStart).toHaveBeenCalledTimes(2);
    allCtas.forEach((cta) => fireEvent.click(cta));
    expect(onStart).toHaveBeenCalledTimes(7);
  });

  it("clicar nos planos passa o tier selecionado para onStart e alterna Mensal/Anual", () => {
    const onStart = vi.fn();
    const { container } = render(<LandingPage onStart={onStart} />);

    expect(container.querySelector('[data-testid="landing-plan-bronze"]')?.textContent).toMatch(/4\D?900\s*Kz/);
    expect(container.querySelector('[data-testid="landing-plan-silver"]')?.textContent).toMatch(/9\D?900\s*Kz/);
    expect(container.querySelector('[data-testid="landing-plan-gold"]')?.textContent).toMatch(/19\D?900\s*Kz/);
    expect(container.querySelector('[data-testid="landing-plan-platinum"]')).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Anual (-20%)" }));
    expect(container.querySelector('[data-testid="landing-plan-bronze"]')?.textContent).toMatch(/3\D?920\s*Kz/);
    expect(container.querySelector('[data-testid="landing-plan-silver"]')?.textContent).toMatch(/7\D?920\s*Kz/);

    fireEvent.click(screen.getByTestId("landing-plan-cta-bronze"));
    fireEvent.click(screen.getByTestId("landing-plan-cta-silver"));
    fireEvent.click(screen.getByTestId("landing-plan-cta-gold"));
    expect(onStart.mock.calls.map((c) => c[0])).toEqual(["bronze", "silver", "gold"]);
  });

  it("mantém registo PT-PT consistente (tu), sem travessões, sem jargão interno nem promessas legadas", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const text = container.textContent ?? "";

    // Registo PT-PT consistente ("tu")
    expect(text).not.toMatch(/\bvocê\b/i);
    expect(text).not.toMatch(/\bconsigo\b/i);
    expect(text).not.toMatch(/\bcontratá-lo\b/i);
    expect(text).toContain("tua revisão");

    // Zero travessões (regra RF-1.1 do próprio Content Gate)
    expect(text).not.toContain("—");
    expect(document.title).not.toContain("—");

    // Zero siglas internas de PRD/engenharia ou legacy sindicate_Linkedin
    expect(text).not.toMatch(/\bRF-05\b/);
    expect(text).not.toMatch(/\bRLS\b/);
    expect(text).not.toContain("zero registos fictícios");
    expect(text).not.toContain("Claude Code");
    expect(text).not.toContain("5 utilizadores");
    expect(text).not.toContain("Webhooks customizados");
    expect(text).not.toContain("SLA 99.9%");
    expect(container.querySelector(".sec-hero")?.textContent).not.toContain("Luanda");
  });

  it("não exibe métricas fabricadas (PRODUCT.md:78) e cobre diferenciais reais", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const text = container.textContent ?? "";
    expect(text).not.toContain("+43%");
    expect(text).not.toContain("+287");
    expect(text).not.toContain("8 recebidos");
    expect(text).not.toContain("38 min");
    expect(text).toContain("Evidence Gate");
    expect(text).toContain("Content Gate");
    expect(text).toContain("Modo Concierge");
    expect(text).toContain("servidor MCP");
  });

  it("assume o título público da landing e restaura-o ao desmontar", () => {
    const prev = document.title;
    const { unmount } = render(<LandingPage onStart={() => undefined} />);
    expect(document.title).toContain("Autoridade executiva no LinkedIn");
    unmount();
    expect(document.title).toBe(prev);
  });

  it("sem IntersectionObserver revela todos os blocos imediatamente", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const reveals = container.querySelectorAll<HTMLElement>(".reveal.visivel");
    expect(reveals.length).toBeGreaterThan(10);
    expect(container.querySelector<HTMLElement>(".gate.visivel")).toBeTruthy();
  });

  it("explorador de fluxo alterna os 3 separadores com atributos ARIA corretos", () => {
    render(<LandingPage onStart={() => undefined} />);
    const tablist = screen.getByRole("tablist", { name: "Etapas do fluxo semanal" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    fireEvent.click(tabs[1]!);
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").textContent).toContain("Modo Concierge para C-level e fundadores");

    fireEvent.keyDown(tabs[1]!, { key: "ArrowRight" });
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").textContent).toContain("CRM com protocolo ético de 14 dias");
  });

  it("links de navegação e rodapé apontam para #planos e páginas públicas", () => {
    const onNavigatePublic = vi.fn();
    const { container } = render(<LandingPage onStart={() => undefined} onNavigatePublic={onNavigatePublic} />);
    expect(container.querySelector('nav[aria-label="Principal"] a[href="#planos"]')).toBeTruthy();
    expect(container.querySelector("section#planos")).toBeTruthy();

    const mailLinks = screen.getAllByRole("link", { name: /comercial@ghostprofile\.app/ });
    expect(mailLinks.length).toBeGreaterThanOrEqual(2);
    mailLinks.forEach((a) => expect(a.getAttribute("href")).toBe("mailto:comercial@ghostprofile.app"));

    fireEvent.click(screen.getByRole("link", { name: "Marcar demonstração" }));
    fireEvent.click(screen.getByRole("link", { name: "Suporte" }));
    fireEvent.click(screen.getByRole("link", { name: "Termos" }));
    fireEvent.click(screen.getByRole("link", { name: "Privacidade" }));
    fireEvent.click(screen.getByRole("link", { name: "Tratamento de dados" }));

    expect(onNavigatePublic.mock.calls.map((c) => c[0])).toEqual([
      "support",
      "support",
      "terms",
      "privacy",
      "data-processing",
    ]);
  });

  it("FAQ usa HTML5 válido (h3 > button[type=button]) e abre/fecha com aria-expanded", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const btn = screen.getByRole("button", { name: /Alguma coisa é publicada no meu LinkedIn/ });
    expect(btn.getAttribute("type")).toBe("button");
    expect(btn.parentElement?.tagName).toBe("H3");
    expect(container.querySelector("button h3")).toBeNull();

    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("q1")?.classList.contains("aberto")).toBe(true);
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
  });

  it("menu mobile é <nav>, inclui Preços e fecha com hambúrguer, Escape ou clique fora", () => {
    render(<LandingPage onStart={() => undefined} />);
    const menu = document.getElementById("menu");
    expect(menu?.tagName).toBe("NAV");
    expect(menu?.querySelector('a[href="#planos"]')).toBeTruthy();

    const hamb = screen.getByRole("button", { name: "Abrir menu" });
    fireEvent.click(hamb);
    expect(menu?.classList.contains("aberto")).toBe(true);
    expect(hamb.getAttribute("aria-expanded")).toBe("true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(menu?.classList.contains("aberto")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    expect(menu?.classList.contains("aberto")).toBe(true);
    fireEvent.mouseDown(document.body);
    expect(menu?.classList.contains("aberto")).toBe(false);
  });

  it("todos os controlos 'Entrar' / 'Entrar agora' chamam onSignIn sem chamar onStart e fazem fallback", () => {
    const onStart = vi.fn();
    const onSignIn = vi.fn();
    render(<LandingPage onStart={onStart} onSignIn={onSignIn} />);

    const signInControls = [
      screen.getByTestId("landing-login-nav"),
      screen.getByTestId("landing-login-bar"),
      screen.getByTestId("landing-login-mobile"),
      screen.getByTestId("landing-login-hero"),
      screen.getByTestId("landing-login-footer"),
    ];
    expect(signInControls).toHaveLength(5);
    signInControls.forEach((btn) => fireEvent.click(btn));
    expect(onSignIn).toHaveBeenCalledTimes(5);
    expect(onStart).not.toHaveBeenCalled();

    cleanup();
    const onStartOnly = vi.fn();
    render(<LandingPage onStart={onStartOnly} />);
    fireEvent.click(screen.getByTestId("landing-login-hero"));
    expect(onStartOnly).toHaveBeenCalledTimes(1);
  });
});
