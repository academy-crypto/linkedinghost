// @vitest-environment jsdom
/**
 * A landing é o primeiro ecrã da plataforma para quem não tem sessão.
 * Seam testável: (1) conteúdo editorial visível, (2) os CTAs de início
 * chamam `onStart` (o App troca então para o LoginPage), (3) FAQ/menu,
 * (4) fallback sem IntersectionObserver (jsdom) revela tudo e fixa os
 * contadores — o mesmo caminho do `prefers-reduced-motion` no browser.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import LandingPage from "./LandingPage";

afterEach(cleanup);

describe("LandingPage", () => {
  it("apresenta o hero e as secções principais da página", () => {
    render(<LandingPage onStart={() => undefined} />);
    expect(
      screen.getByRole("heading", { level: 1, name: /Escreva no LinkedIn como o profissional que já é/ }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Catorze módulos, um fluxo só/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /O seu perfil está a contar uma versão antiga de si/ })).toBeTruthy();
  });

  it("todos os CTAs de início chamam onStart (redireciona para o login) sem conflito de data-testid", () => {
    const onStart = vi.fn();
    render(<LandingPage onStart={onStart} />);
    // O CTA principal do hero detém o data-testid canónico único (`landing-start`),
    // enquanto os restantes 4 CTAs têm identificadores próprios (nav, mobile, oferta, rodapé).
    const heroCta = screen.getByTestId("landing-start");
    const allCtas = [
      screen.getByTestId("landing-start-nav"),
      screen.getByTestId("landing-start-mobile"),
      heroCta,
      screen.getByTestId("landing-start-offer"),
      screen.getByTestId("landing-start-footer"),
    ];
    expect(allCtas).toHaveLength(5);
    fireEvent.click(screen.getByText("Começar agora"));
    expect(onStart).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Testar gratuitamente — até 10 posts"));
    expect(onStart).toHaveBeenCalledTimes(2);
    allCtas.forEach((cta) => fireEvent.click(cta));
    expect(onStart).toHaveBeenCalledTimes(7);
  });

  it("mantém registo formal consistente (3.ª pessoa / você) em toda a landing", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\babrirás\b/i);
    expect(text).not.toMatch(/\bescreves\b/i);
    expect(text).not.toMatch(/\bpagas\b/i);
    expect(text).not.toMatch(/\busas\b/i);
    expect(text).toContain("Do que nunca abrirá mão — e nós também não.");
  });

  it("assume o título público da landing e restaura-o ao desmontar", () => {
    const prev = document.title;
    const { unmount } = render(<LandingPage onStart={() => undefined} />);
    expect(document.title).toContain("autoridade executiva no LinkedIn");
    unmount();
    expect(document.title).toBe(prev);
  });

  it("sem IntersectionObserver revela tudo e resolve os contadores", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const reveals = container.querySelectorAll<HTMLElement>(".reveal.visivel");
    expect(reveals.length).toBeGreaterThan(10);
    expect(container.querySelector<HTMLElement>(".gate.visivel")).toBeTruthy();
    // Caminho sem animação (jsdom/reduced-motion): os `.conta` visíveis também
    // ficam no valor final, além do `.sr-only` estático.
    expect(Array.from(container.querySelectorAll<HTMLElement>(".conta")).map((el) => el.textContent)).toEqual([
      "3",
      "0",
      "100%",
      "1/1",
    ]);
  });

  it("não exibe métricas fabricadas na consola nem nos indicadores (PRODUCT.md:78)", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const text = container.textContent ?? "";
    expect(text).not.toContain("+43%");
    expect(text).not.toContain("+287");
    expect(text).not.toContain("8 recebidos");
    expect(text).not.toContain("38 min");
    expect(text).toContain("evidence gate");
    expect(text).toContain("content gate");
  });

  it("links do rodapé têm mailto válido e encaminham para páginas públicas", () => {
    const onNavigatePublic = vi.fn();
    render(<LandingPage onStart={() => undefined} onNavigatePublic={onNavigatePublic} />);
    const mail = screen.getByRole("link", { name: "comercial@ghostprofile.app" });
    expect(mail.getAttribute("href")).toBe("mailto:comercial@ghostprofile.app");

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

  it("cada contador expõe o valor final acessível antes de qualquer animação", () => {
    // O `.conta` animado é `aria-hidden`; o leitor de ecrã lê o `.sr-only`
    // estático, que nasce já com o valor final — não depende do
    // IntersectionObserver nem dos 900ms da animação (§2.2). Uma captura
    // apanhava 34/89% a meio da contagem; um leitor de ecrã na mesma janela
    // leria o mesmo valor errado.
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const contas = container.querySelectorAll<HTMLElement>(".metricas .conta");
    expect(contas.length).toBeGreaterThan(0);
    contas.forEach((conta) => {
      expect(conta.getAttribute("aria-hidden")).toBe("true");
      const acessivel = conta.parentElement?.querySelector<HTMLElement>(".sr-only");
      expect(acessivel).toBeTruthy();
      expect(acessivel?.textContent).toBe(`${conta.dataset.to}${conta.dataset.suf}`);
    });
  });

  it("os CTAs comerciais apontam para a secção #planos, que existe e mostra preços em Kz do plano real", () => {
    // Antes, "Falar com equipa comercial" e "Planos para equipas" saltavam para
    // o rodapé onde o visitante já estava, e não havia preços em lado nenhum.
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const hero = screen.getAllByRole("link", { name: "Ver planos e preços" });
    expect(hero.length).toBeGreaterThanOrEqual(2);
    hero.forEach((a) => expect(a.getAttribute("href")).toBe("#planos"));
    const comPlanos = container.querySelectorAll('a[href="#planos"]');
    expect(comPlanos.length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector("section#planos")).toBeTruthy();
    expect(container.querySelector('[data-testid="landing-plan-free"]')?.textContent).toContain("Grátis");
    expect(container.querySelector('[data-testid="landing-plan-bronze"]')?.textContent).toMatch(/4\D?900\s*Kz/);
    expect(container.querySelector('[data-testid="landing-plan-platinum"]')).toBeTruthy();
  });

  it("a oferta gratuita anunciada coincide com o plano Gratuito (sem promessa de agendamento)", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const text = container.textContent ?? "";
    expect(text).toContain("até 10 posts");
    expect(text).not.toMatch(/três posts publicados ou agendados/);
    expect(text).not.toMatch(/Sem cobranças repetidas/);
  });

  it("não afirma tempos nem números sem fonte (PRODUCT.md:71,78)", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/20 e 40 minutos/);
    expect(text).not.toMatch(/menos de 10 minutos/);
    expect(text).not.toMatch(/cerca de 30 minutos/);
  });

  it("cobre as capacidades do produto que faltavam: Evidence Gate, publicação multicanal, MCP e ghostwriters", () => {
    const { container } = render(<LandingPage onStart={() => undefined} />);
    const text = container.textContent ?? "";
    expect(text).toContain("Evidence Gate");
    expect(text).toContain("Publicação resiliente e media");
    expect(text).toContain("API e servidor MCP");
    expect(text).toContain("Ghostwriter ou equipa de comunicação");
  });

  it("FAQ abre e fecha com aria-expanded correto", () => {
    render(<LandingPage onStart={() => undefined} />);
    const btn = screen.getByRole("button", { name: /Quanto tempo preciso de dar a isto por semana/ });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("q1")?.classList.contains("aberto")).toBe(true);
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("q1")?.classList.contains("aberto")).toBe(false);
  });

  it("menu mobile abre e fecha pelo botão hambúrguer", () => {
    render(<LandingPage onStart={() => undefined} />);
    const hamb = screen.getByRole("button", { name: "Abrir menu" });
    fireEvent.click(hamb);
    expect(document.getElementById("menu")?.classList.contains("aberto")).toBe(true);
    expect(hamb.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Fechar menu" }));
    expect(document.getElementById("menu")?.classList.contains("aberto")).toBe(false);
  });

  it("todos os controlos 'Entrar' / 'Entrar agora' chamam onSignIn sem chamar onStart e fazem fallback para onStart", () => {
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
