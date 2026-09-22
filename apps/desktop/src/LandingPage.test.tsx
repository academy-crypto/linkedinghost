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
    expect(screen.getByRole("heading", { name: /Doze módulos, um fluxo só/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /O seu perfil está a contar uma versão antiga de si/ })).toBeTruthy();
  });

  it("todos os CTAs de início chamam onStart (redireciona para o login)", () => {
    const onStart = vi.fn();
    render(<LandingPage onStart={onStart} />);
    // Contagem exacta para não deixar fugir um CTA desligado:
    // nav, menu mobile, hero, oferta ("Começar agora") e rodapé.
    const ctas = screen.getAllByTestId("landing-start");
    expect(ctas).toHaveLength(5);
    fireEvent.click(screen.getByText("Começar agora"));
    expect(onStart).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Testar gratuitamente — até 3 posts"));
    expect(onStart).toHaveBeenCalledTimes(2);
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
      "38",
      "0",
      "100%",
      "1/1",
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

  it("\"Planos para equipas\" do rodapé aponta para #contacto como as outras ocorrências", () => {
    // O rodapé tinha `href="#"` (morto); agora alinha com o CTA do hero e da
    // secção de oferta, que já descem até à secção de contacto (§2.3).
    render(<LandingPage onStart={() => undefined} />);
    const planos = screen.getAllByRole("link", { name: "Planos para equipas" });
    expect(planos).toHaveLength(2);
    planos.forEach((a) => expect(a.getAttribute("href")).toBe("#contacto"));
    expect(screen.getByRole("link", { name: "Falar com equipa comercial" }).getAttribute("href")).toBe("#contacto");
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
});
