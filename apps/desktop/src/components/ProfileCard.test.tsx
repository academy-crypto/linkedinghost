// @vitest-environment jsdom
/**
 * ProfileCard — a pré-visualização do perfil ao estilo LinkedIn.
 *
 * O que estes testes procuram:
 *  - todos os campos do `Profile` aparecem (antes não havia NENHUM sítio que
 *    os mostrasse juntos);
 *  - o estado vazio é um convite explícito, não um cartão vazio confuso;
 *  - o modal é acessível: fecha com Escape e o botão "Editar Perfil" chama
 *    a navegação para Definições.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "./ToastProvider";
import { useAppStore } from "../lib/appState";
import ProfileCard from "./ProfileCard";
import type { Profile } from "@ghost/domain";

type Store = ReturnType<typeof useAppStore.getState>["store"];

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

async function seedProfile(store: Store, workspaceId: string, over: Partial<Profile> = {}) {
  const now = new Date().toISOString();
  const profile: Profile = {
    id: crypto.randomUUID(),
    workspaceId,
    fullName: "Teresa Costa",
    headline: "Founder · a escalar B2B SaaS",
    summary: "Resumo executivo da Teresa.",
    industry: "Computer Software",
    location: "Lisbon, Portugal",
    experience: [
      {
        title: "VP of Sales",
        company: "Acme",
        startDate: "2023-01",
        endDate: undefined,
        description: "Liderei o time de vendas.",
        isCurrent: true,
      },
    ],
    skills: ["B2B", "Growth"],
    languages: ["Português", "Inglês"],
    profileDataSource: "csv_import",
    profileImportedAt: "2026-09-01T09:00:00.000Z",
    createdAt: now,
    updatedAt: now,
    ...over,
  };
  await store.saveProfile(profile);
  return profile;
}

function renderCard(props: React.ComponentProps<typeof ProfileCard>) {
  return render(
    <ToastProvider>
      <ProfileCard {...props} />
    </ToastProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe("ProfileCard", () => {
  it("fechado não renderiza nada", async () => {
    await seedWorkspace();

    renderCard({ open: false, onClose: () => {} });

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("estado vazio: sem perfil, mostra um convite e abre a edição", async () => {
    await seedWorkspace();

    renderCard({ open: true, onClose: () => {} });

    expect(await screen.findByText("Ainda não há perfil")).toBeTruthy();
    expect(screen.getByText(/Preenche a tua headline/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Preencher o meu perfil" }));
    expect(await screen.findByText("Atualizar perfil profissional")).toBeTruthy();
  });

  it("mostra todos os campos do perfil: nome, headline, about, badges, experiência, skills e idiomas", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id);

    renderCard({ open: true, onClose: () => {} });

    expect(await screen.findByText("Teresa Costa")).toBeTruthy();
    expect(screen.getByText("Founder · a escalar B2B SaaS")).toBeTruthy();
    expect(screen.getByText("Resumo executivo da Teresa.")).toBeTruthy();
    expect(screen.getByText("Computer Software")).toBeTruthy();
    expect(screen.getByText("Lisbon, Portugal")).toBeTruthy();
    expect(screen.getByText("VP of Sales")).toBeTruthy();
    // A empresa vem na mesma linha, separada por "·".
    expect(screen.getByText(/· Acme/)).toBeTruthy();
    expect(screen.getByText("Liderei o time de vendas.")).toBeTruthy();
    expect(screen.getByText("B2B")).toBeTruthy();
    expect(screen.getByText("Growth")).toBeTruthy();
    expect(screen.getByText("Português")).toBeTruthy();
    expect(screen.getByText("Inglês")).toBeTruthy();
  });

  it("mostra o badge de proveniência do import", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id);

    renderCard({ open: true, onClose: () => {} });

    expect(await screen.findByText("✓ Importado do LinkedIn")).toBeTruthy();
    // Não é o badge de preenchido manualmente.
    expect(screen.queryByText("Preenchido manualmente")).toBeNull();
  });

  it("fecha com Escape", async () => {
    await seedWorkspace();
    const onClose = vi.fn();

    renderCard({ open: true, onClose });

    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("'Editar Perfil' abre o modal 'Atualizar perfil profissional' por cima do cartão", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id);

    renderCard({ open: true, onClose: () => {} });

    fireEvent.click(await screen.findByRole("button", { name: "Editar Perfil" }));
    expect(await screen.findByText("Atualizar perfil profissional")).toBeTruthy();
  });

  it("com a edição aberta, o Escape NÃO fecha o cartão (quem manda é o modal de cima)", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id);
    const onClose = vi.fn();

    renderCard({ open: true, onClose });

    fireEvent.click(await screen.findByRole("button", { name: "Editar Perfil" }));
    await screen.findByText("Atualizar perfil profissional");
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).not.toHaveBeenCalled();
  });

  it("sem foto, mostra as iniciais do nome", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id, { photoUrl: undefined });

    renderCard({ open: true, onClose: () => {} });

    expect(await screen.findByText("TC")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("alterna open false -> true -> false -> true sem crash de Rules of Hooks (P0-7)", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id);
    const onClose = vi.fn();

    const { rerender } = render(
      <ToastProvider>
        <ProfileCard open={false} onClose={onClose} />
      </ToastProvider>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <ToastProvider>
        <ProfileCard open={true} onClose={onClose} />
      </ToastProvider>,
    );
    expect(await screen.findByRole("dialog")).toBeTruthy();

    rerender(
      <ToastProvider>
        <ProfileCard open={false} onClose={onClose} />
      </ToastProvider>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <ToastProvider>
        <ProfileCard open={true} onClose={onClose} />
      </ToastProvider>,
    );
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});
