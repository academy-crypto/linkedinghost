// @vitest-environment jsdom
/**
 * LeadsPage — testes de componente (CRM-10).
 *
 * Cobertura focada nas correções aplicadas nesta passagem:
 *  - CRM-03: "Marcar Enviada" escreve lastContactAt (antes campo fantasma).
 *  - LEADS-01: "Copiar Gancho" num card não selecionado copia a mensagem
 *    DESSE lead (antes copiava a do lead do drawer).
 *  - CRM-08: a timeline já não tem evento hardcoded ("Reagiu e visualizou
 *    publicação...") nem o título "Histórico & Dwell Time".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import LeadsPage from "./LeadsPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";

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

function renderPage() {
  return render(
    <ToastProvider>
      <LeadsPage />
    </ToastProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("LeadsPage (CRM-10)", () => {
  it("cria lead via modal e vê-o no kanban", async () => {
    const { store, ws } = await seedWorkspace();
    renderPage();

    fireEvent.click(await screen.findByTestId("lead-add-btn"));
    fireEvent.change(screen.getByTestId("lead-name"), { target: { value: "Marta Silveira" } });
    fireEvent.click(screen.getByText("Adicionar Lead"));

    await waitFor(async () => {
      const leads = await store.listLeads(ws.id);
      expect(leads.some((l) => l.name === "Marta Silveira")).toBe(true);
    });
    expect((await screen.findAllByText("Marta Silveira")).length).toBeGreaterThan(0);
  });

  it("CRM-03: 'Marcar Enviada' preenche lastContactAt", async () => {
    const { store, ws } = await seedWorkspace();
    const lead = await store.createLead({ workspaceId: ws.id, name: "Ana Silva" });
    expect(lead.lastContactAt).toBe(null);
    renderPage();

    fireEvent.click(await screen.findByText("Marcar Enviada"));

    await waitFor(async () => {
      const leads = await store.listLeads(ws.id);
      const updated = leads.find((l) => l.id === lead.id);
      expect(updated!.lastContactAt).not.toBe(null);
    });
  });

  it("LEADS-01: 'Copiar Gancho' num card não selecionado copia a mensagem desse lead", async () => {
    const { store, ws } = await seedWorkspace();
    // Dois leads em colunas diferentes (ordem do kanban determinística).
    await store.createLead({ workspaceId: ws.id, name: "Ana Silva" });
    const bruno = await store.createLead({ workspaceId: ws.id, name: "Bruno Costa" });
    await store.updateLead(bruno.id, { status: "nurturing" });

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      writable: true,
      configurable: true,
    });

    renderPage();

    // Coluna Descoberta: Ana. Coluna Aquecimento: Bruno.
    const copyButtons = await screen.findAllByText("Copiar Gancho");
    expect(copyButtons).toHaveLength(2);

    // O drawer mostra o lead selecionado; o card a testar é o OUTRO.
    const drawerName = screen.getByText(/Ana Silva|Bruno Costa/, { selector: "h3" }).textContent;
    const buttonToClick = drawerName === "Ana Silva" ? copyButtons[1] : copyButtons[0];
    const expectedName = drawerName === "Ana Silva" ? "Bruno" : "Ana";

    fireEvent.click(buttonToClick!);

    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0]![0]).toContain(`Olá ${expectedName}`);
  });

  it("CRM-08: a timeline não tem evento hardcoded nem título de dwell time", async () => {
    const { store, ws } = await seedWorkspace();
    await store.createLead({ workspaceId: ws.id, name: "Ana Silva" });
    renderPage();

    await screen.findAllByText("Ana Silva");
    expect(screen.queryByText("Reagiu e visualizou publicação sobre autonomia de equipas.")).toBeNull();
    expect(screen.queryByText("Histórico & Dwell Time")).toBeNull();
    expect(screen.getByText("Histórico")).toBeDefined();
  });

  it("CRM-08 + CRM-03: após abordagem, a timeline mostra a última abordagem", async () => {
    const { store, ws } = await seedWorkspace();
    const lead = await store.createLead({ workspaceId: ws.id, name: "Ana Silva" });
    renderPage();

    fireEvent.click(await screen.findByText("Marcar Enviada"));

    await waitFor(() =>
      expect(screen.getByText(/Última abordagem/)).toBeDefined(),
    );
    const leads = await store.listLeads(ws.id);
    expect(leads.find((l) => l.id === lead.id)!.lastContactAt).not.toBe(null);
  });

  it("inputs do modal têm labels associadas via htmlFor/id e o drawer lateral fecha-se corretamente", async () => {
    const { store, ws } = await seedWorkspace();
    await store.createLead({ workspaceId: ws.id, name: "Ana Silva" });
    renderPage();

    const closeDrawerBtn = await screen.findByRole("button", { name: "Fechar painel do lead" });
    fireEvent.click(closeDrawerBtn);
    expect(screen.queryByRole("button", { name: "Fechar painel do lead" })).toBeNull();

    fireEvent.click(screen.getByTestId("lead-add-btn"));
    expect(screen.getByLabelText(/Nome Completo/i)).toBeDefined();
    expect(screen.getByLabelText(/Origem do Lead/i)).toBeDefined();
    expect(screen.getByLabelText(/Prioridade \(Tier\)/i)).toBeDefined();
  });
});
