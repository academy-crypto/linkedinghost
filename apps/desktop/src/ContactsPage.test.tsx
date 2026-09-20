// @vitest-environment jsdom
/**
 * ContactsPage — testes de componente (CRM-10).
 *
 * Cobertura focada nas correções aplicadas nesta passagem:
 *  - CRM-07: criar contacto NÃO conta como interação (lastInteractionAt null).
 *  - CRM-04: botão "Enviei DM" escreve lastDMAt.
 *  - CRM-06: o modal de edição BLOQUEIA a transição para connect_requested
 *    quando o approachGuard a recusa (RF-4.2 é restrição, não sugestão).
 *  - CONTACTS-01: "Promover a Lead" usa o mapeamento explícito de tiers.
 *  - Alerta de inatividade de 7 dias (com a constante, CONTACTS-04).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ContactsPage from "./ContactsPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import type { Contact } from "@ghost/domain";

const now = new Date().toISOString();

function daysAgo(days: number): string {
  return new Date(new Date(now).getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

async function seedWorkspace() {
  const store = useAppStore.getState().store;
  const ws = await store.createWorkspace({ name: "Conta Ana", persona: "P2" });
  act(() => {
    useAppStore.setState({
      workspace: ws,
      user: { id: crypto.randomUUID(), email: "ana@teste.pt", demo: true, name: "Ana Teste" },
    });
  });
  return { store, ws };
}

type ContactInput = Parameters<ReturnType<typeof useAppStore.getState>["store"]["upsertContact"]>[0];

async function addContact(
  store: ReturnType<typeof useAppStore.getState>["store"],
  ws: { id: string },
  over: Partial<ContactInput> = {},
): Promise<Contact> {
  return store.upsertContact({
    id: crypto.randomUUID(),
    workspaceId: ws.id,
    name: "Ana Martins",
    tags: [],
    lastInteractionAt: null,
    ...over,
  });
}

function renderPage() {
  return render(
    <ToastProvider>
      <ContactsPage />
    </ToastProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe("ContactsPage (CRM-10)", () => {
  it("CRM-07: criar contacto por modal não conta como interação", async () => {
    const { store, ws } = await seedWorkspace();
    renderPage();

    fireEvent.click(await screen.findByTestId("contact-add-btn"));
    fireEvent.change(screen.getByTestId("contact-name"), { target: { value: "Novo Contacto" } });
    fireEvent.click(screen.getByText("Guardar Contacto"));

    await waitFor(async () => {
      const list = await store.listContacts(ws.id);
      const created = list.find((c) => c.name === "Novo Contacto");
      expect(created).toBeDefined();
      expect(created!.lastInteractionAt).toBe(null);
    });
  });

  it("alerta de inatividade: 8d sem interação mostra badge, 3d não mostra", async () => {
    const { store, ws } = await seedWorkspace();
    await addContact(store, ws, {
      connectionPhase: "commenting",
      lastInteractionAt: daysAgo(8),
    });
    await addContact(store, ws, {
      id: crypto.randomUUID(),
      name: "Bruno Recent",
      connectionPhase: "commenting",
      lastInteractionAt: daysAgo(3),
    });
    renderPage();

    expect(await screen.findByText("8d sem interação")).toBeDefined();
    expect(screen.queryByText("3d sem interação")).toBeNull();
  });

  it("CRM-04: 'Enviei DM' regista lastDMAt", async () => {
    const { store, ws } = await seedWorkspace();
    const contact = await addContact(store, ws);
    renderPage();

    fireEvent.click(await screen.findByText("Enviei DM"));

    await waitFor(async () => {
      const list = await store.listContacts(ws.id);
      const updated = list.find((c) => c.id === contact.id);
      expect(updated!.lastDMAt).not.toBe(null);
    });
  });

  it("CRM-06: modal bloqueia connect_requested quando o guard recusa (RF-4.2)", async () => {
    const { store, ws } = await seedWorkspace();
    // Tier 1 em commenting SEM atividade de comentário — o guard recusa.
    const contact = await addContact(store, ws, { tier: 1, connectionPhase: "commenting" });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Editar Ana Martins" }));
    fireEvent.change(screen.getByTestId("contact-phase"), { target: { value: "connect_requested" } });
    fireEvent.click(screen.getByText("Atualizar Contacto"));

    // O guard bloqueia: toast de aviso e a fase NÃO avança na store.
    expect(await screen.findByText(/Não é possível pedir conexão/)).toBeDefined();
    const list = await store.listContacts(ws.id);
    expect(list.find((c) => c.id === contact.id)!.connectionPhase).toBe("commenting");
  });

  it("CRM-06: connect_requested permitido (tier 3) grava normalmente", async () => {
    const { store, ws } = await seedWorkspace();
    const contact = await addContact(store, ws, { tier: 3, connectionPhase: "observing" });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Editar Ana Martins" }));
    fireEvent.change(screen.getByTestId("contact-phase"), { target: { value: "connect_requested" } });
    fireEvent.click(screen.getByText("Atualizar Contacto"));

    await waitFor(async () => {
      const list = await store.listContacts(ws.id);
      expect(list.find((c) => c.id === contact.id)!.connectionPhase).toBe("connect_requested");
    });
  });

  it("CONTACTS-01: 'Promover a Lead' usa o mapeamento explícito de tiers", async () => {
    const { store, ws } = await seedWorkspace();
    await addContact(store, ws, { tier: 1 });
    await addContact(store, ws, { id: crypto.randomUUID(), name: "Bruno Suporte", tier: 3 });
    renderPage();

    const promoteButtons = await screen.findAllByText("Promover a Lead");
    fireEvent.click(promoteButtons[0]!); // Ana Martins (tier 1)
    fireEvent.click(promoteButtons[1]!); // Bruno Suporte (tier 3)

    await waitFor(async () => {
      const leads = await store.listLeads(ws.id);
      const ana = leads.find((l) => l.name === "Ana Martins");
      const bruno = leads.find((l) => l.name === "Bruno Suporte");
      expect(ana!.tier).toBe(1);
      expect(bruno!.tier).toBe(3);
    });
  });
});
