// @vitest-environment jsdom
/**
 * ProfileEditModal — o modal "Atualizar perfil profissional".
 *
 * Fecha pelo X ou por Escape através de `handleRequestClose()`:
 *  - sem alterações por guardar, fecha imediatamente;
 *  - com alterações por guardar, pede confirmação antes de descartar;
 *  - o fundo (backdrop) continua não-clicável.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ToastProvider } from "./ToastProvider";
import { useAppStore } from "../lib/appState";
import ProfileEditModal from "./ProfileEditModal";

async function seedWorkspace() {
  const store = useAppStore.getState().store;
  const ws = await store.createWorkspace({ name: "Teresa Costa", persona: "P3" });
  act(() => {
    useAppStore.setState({
      workspace: ws,
      user: {
        id: crypto.randomUUID(),
        email: "teresa@teste.pt",
        demo: true,
        name: "Teresa Costa",
      },
    });
  });
  return { store, ws };
}

function renderModal(props: React.ComponentProps<typeof ProfileEditModal>) {
  return render(
    <ToastProvider>
      <ProfileEditModal {...props} />
    </ToastProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe("ProfileEditModal", () => {
  it("fechado não renderiza nada", async () => {
    await seedWorkspace();

    renderModal({ open: false, onClose: () => {} });

    expect(screen.queryByText("Atualizar perfil profissional")).toBeNull();
  });

  it("aberto mostra o título e o formulário (headline/About)", async () => {
    await seedWorkspace();

    renderModal({ open: true, onClose: () => {} });

    expect(await screen.findByText("Atualizar perfil profissional")).toBeTruthy();
    expect(await screen.findByLabelText("Headline")).toBeTruthy();
    expect(screen.getByLabelText("About ou resumo")).toBeTruthy();
  });

  it("o X fecha o modal", async () => {
    await seedWorkspace();
    const onClose = vi.fn();

    renderModal({ open: true, onClose });

    fireEvent.click(await screen.findByRole("button", { name: "Fechar edição do perfil" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Escape fecha quando não há alterações por guardar e pede confirmação quando dirty", async () => {
    await seedWorkspace();
    const onClose = vi.fn();

    renderModal({ open: true, onClose });

    const headlineInput = await screen.findByLabelText("Headline");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    fireEvent.change(headlineInput, { target: { value: "Headline alterada" } });
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(/Tens alterações por guardar/i)).toBeTruthy();
  });

  it("não converte texto pendente em chip ao desfocar para o botão X de fechar modal", async () => {
    await seedWorkspace();
    const onClose = vi.fn();

    renderModal({ open: true, onClose });

    const skillsInput = await screen.findByLabelText("Adicionar competência");
    const closeBtn = screen.getByRole("button", { name: "Fechar edição do perfil" });
    fireEvent.change(skillsInput, { target: { value: "TypeScript" } });
    fireEvent.blur(skillsInput, { relatedTarget: closeBtn });
    fireEvent.click(closeBtn);

    expect(screen.queryByText("TypeScript")).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("clicar no fundo NÃO fecha (o backdrop é presentacional)", async () => {
    await seedWorkspace();
    const onClose = vi.fn();

    renderModal({ open: true, onClose });

    await screen.findByText("Atualizar perfil profissional");
    // O fundo é o primeiro filho presentacional do dialog.
    fireEvent.click(document.querySelector('[aria-hidden="true"]') as Element);

    expect(onClose).not.toHaveBeenCalled();
  });
});
