// @vitest-environment jsdom
/**
 * ProfileEditModal — o modal "Atualizar perfil profissional".
 *
 * A regra central deste modal, e a que mais facilmente se quebra: ele só fecha
 * pelo X. Sem fundo clicável, sem Escape. Se um dia voltar um backdrop
 * clickable ou um handler de Escape, é aqui que falha — e é aqui que se quer
 * que falhe, antes de um utilizador perder o About que esteve dez minutos a
 * escrever por um toque no touchpad.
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

  it("Escape NÃO fecha — só o X fecha", async () => {
    await seedWorkspace();
    const onClose = vi.fn();

    renderModal({ open: true, onClose });

    await screen.findByText("Atualizar perfil profissional");
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).not.toHaveBeenCalled();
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
