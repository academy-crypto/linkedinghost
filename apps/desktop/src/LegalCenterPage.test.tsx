// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import LegalCenterPage from "./LegalCenterPage";

describe("LegalCenterPage", () => {
  beforeEach(() => {
    cleanup();
  });

  it("apresenta Centro Legal & Privacidade com enquadramento Angola Lei 22/11, subprocessadores reais e separadores", () => {
    const onTabChange = vi.fn();
    const onOpenSupport = vi.fn();

    const { container } = render(
      <LegalCenterPage
        initialTab="privacidade"
        onTabChange={onTabChange}
        onOpenSupport={onOpenSupport}
      />,
    );

    expect(container.textContent).toContain("Centro Legal & Privacidade");
    expect(container.textContent).toContain("Lei n.º 22/11");
    expect(container.textContent).toContain("OpenRouter");
    expect(container.textContent).toContain("Cloudflare (Workers & R2)");
    expect(container.textContent).toContain("Brevo & Resend");
    expect(container.textContent).toContain("privacidade@ghostprofile.app");

    // Muda para separador Termos de Utilização
    fireEvent.click(screen.getByRole("tab", { name: /Termos de Utilização/i }));
    expect(onTabChange).toHaveBeenCalledWith("termos");
    expect(container.textContent).toContain("Planos em Kwanzas");

    // Muda para separador DPA
    fireEvent.click(screen.getByRole("tab", { name: /Tratamento de Dados/i }));
    expect(onTabChange).toHaveBeenCalledWith("tratamento");
    expect(container.textContent).toContain("72 horas");

    // CTA para Encarregado de Privacidade
    fireEvent.click(screen.getByRole("button", { name: /Abrir pedido de privacidade/i }));
    expect(onOpenSupport).toHaveBeenCalledWith("privacidade");
  });
});
