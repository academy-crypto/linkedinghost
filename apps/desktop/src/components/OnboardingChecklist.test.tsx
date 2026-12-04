// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import OnboardingChecklist from "./OnboardingChecklist";

describe("OnboardingChecklist", () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("mostra os 4 itens iniciais com progresso concedido 1/4 e navega para concierge e settings", () => {
    const onNavigate = vi.fn();
    render(
      <OnboardingChecklist
        workspaceId="ws-1"
        hasAnyPost={false}
        linkedinConnected={false}
        hasRedactionRules={false}
        hasProfileAudit={false}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByText("Primeiros passos")).toBeTruthy();
    expect(screen.getByText("1/4 concluídos")).toBeTruthy();
    expect(screen.getByText("Conta e voz configuradas")).toBeTruthy();
    expect(screen.getByText("Escrever o teu primeiro post")).toBeTruthy();
    expect(screen.getByText("Ligar a conta do LinkedIn")).toBeTruthy();
    expect(screen.getByText("Proteger termos NDA ou auditar perfil")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Criar no Concierge" }));
    expect(onNavigate).toHaveBeenCalledWith("concierge");

    fireEvent.click(screen.getByRole("button", { name: "Ligar conta" }));
    expect(onNavigate).toHaveBeenCalledWith("settings");

    fireEvent.click(screen.getByRole("button", { name: "Configurar" }));
    expect(onNavigate).toHaveBeenCalledWith("settings");
  });

  it("atualiza contagem quando hasRedactionRules ou hasProfileAudit está completo e celebra quando 4/4 estão concluídos", () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <OnboardingChecklist
        workspaceId="ws-1"
        hasAnyPost={true}
        linkedinConnected={false}
        hasRedactionRules={true}
        hasProfileAudit={false}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByText("3/4 concluídos")).toBeTruthy();
    expect(screen.getAllByText("Concluído")).toHaveLength(3);

    rerender(
      <OnboardingChecklist
        workspaceId="ws-1"
        hasAnyPost={true}
        linkedinConnected={true}
        hasRedactionRules={true}
        hasProfileAudit={false}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByTestId("onboarding-checklist-completed")).toBeTruthy();
    expect(screen.getByText("Workspace pronto · 4/4 concluídos")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: /Dispensar lista de primeiros passos/i }),
    );
    expect(screen.queryByLabelText("Primeiros passos no workspace")).toBeNull();
  });

  it("persiste dispensa em localStorage por workspaceId", () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <OnboardingChecklist
        workspaceId="ws-alpha"
        hasAnyPost={false}
        linkedinConnected={false}
        hasRedactionRules={false}
        hasProfileAudit={false}
        onNavigate={onNavigate}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Dispensar lista de primeiros passos/i }),
    );
    expect(localStorage.getItem("ghost.checklist.dismissed:ws-alpha")).toBe("1");
    expect(screen.queryByLabelText("Primeiros passos no workspace")).toBeNull();

    // Outro workspace continua visível
    rerender(
      <OnboardingChecklist
        workspaceId="ws-beta"
        hasAnyPost={false}
        linkedinConnected={false}
        hasRedactionRules={false}
        hasProfileAudit={false}
        onNavigate={onNavigate}
      />,
    );
    expect(screen.getByLabelText("Primeiros passos no workspace")).toBeTruthy();
  });

  it("exibe CTA inline para ativar plano pré-selecionado quando gp:selected-plan é pago", () => {
    localStorage.setItem("gp:selected-plan", "silver");
    const onNavigate = vi.fn();
    render(
      <OnboardingChecklist
        workspaceId="ws-1"
        hasAnyPost={false}
        linkedinConnected={false}
        hasRedactionRules={false}
        hasProfileAudit={false}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByText(/pré-selecionado para esta conta/i).textContent).toContain("Silver");
    fireEvent.click(screen.getByRole("button", { name: "Ativar plano selecionado" }));
    expect(onNavigate).toHaveBeenCalledWith("billing");
  });
});
