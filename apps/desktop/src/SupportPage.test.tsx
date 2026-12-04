// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DEFAULT_VOICE_CONFIG, type Workspace } from "@ghost/domain";
import SupportPage from "./SupportPage";
import { useAppStore } from "./lib/appState";
import { MemoryStore } from "./lib/store";

const fakeState = vi.hoisted(() => ({
  session: null as unknown,
  listeners: [] as Array<(event: string, session: unknown) => void>,
  createClientCalls: 0,
  emit(event: string, session: unknown) {
    for (const cb of this.listeners) cb(event, session);
  },
}));
vi.mock("@supabase/supabase-js", async () => {
  const { fakeSupabaseModule } = await import("./testing/fakeSupabase");
  return fakeSupabaseModule(fakeState as never);
});

const BASE_WS: Workspace = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Executivo Luanda",
  persona: "P2",
  voice: { ...DEFAULT_VOICE_CONFIG },
  aiQuotaMonthlyTokens: 100_000,
  aiQuotaUsedTokens: 0,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
};

describe("SupportPage", () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
    fakeState.session = null;
    useAppStore.setState({
      store: new MemoryStore(),
      user: null,
      workspace: null,
      supportTargetContext: null,
    });
  });

  it("sem sessão abre em demonstração, valida espaços vazios e mostra ecrã mailto com cópia de texto", async () => {
    const clipboardSpy = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: clipboardSpy } });

    render(<SupportPage />);

    const select = screen.getByLabelText(/Categoria do pedido/i) as HTMLSelectElement;
    expect(select.value).toBe("demo");

    // Espaços em branco devem disparar erro legível e nunca abrir mailto
    fireEvent.change(screen.getByLabelText(/Nome completo/i), { target: { value: "   " } });
    fireEvent.change(screen.getByLabelText(/E-mail para resposta/i), {
      target: { value: "ana@empresa.ao" },
    });
    fireEvent.change(screen.getByLabelText(/Mensagem/i), { target: { value: "Preciso de ajuda." } });
    fireEvent.submit(select.closest("form")!);

    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("nome");

    // Preenchimento válido compõe mailto e oferece "Copiar texto do pedido"
    fireEvent.change(screen.getByLabelText(/Nome completo/i), { target: { value: "Ana Mateus" } });
    fireEvent.submit(select.closest("form")!);

    await waitFor(() => {
      expect(screen.getByText(/Falta só enviar o e-mail/i)).not.toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: /Copiar texto do pedido/i }));
    await waitFor(() => expect(clipboardSpy).toHaveBeenCalledTimes(1));
    expect(clipboardSpy.mock.calls[0]?.[0]).toContain("Nome: Ana Mateus");
  });

  it("autenticado predefine 'suporte', consome supportTargetContext e mostra referência + histórico em modo demo", async () => {
    const store = new MemoryStore();
    store.hydrateWorkspace(BASE_WS);

    useAppStore.setState({
      store,
      workspace: BASE_WS,
      user: {
        id: "user-demo-1",
        email: "luciano@empresa.ao",
        name: "Luciano",
        demo: true,
      },
      supportTargetContext: {
        type: "faturacao",
        paymentRef: "GP-ABCD-1234",
        prefillMessage: "Comprovativo GP-ABCD-1234 rejeitado.",
      },
    });

    render(<SupportPage />);

    const select = screen.getByLabelText(/Categoria do pedido/i) as HTMLSelectElement;
    const msgInput = screen.getByLabelText(/Mensagem/i) as HTMLTextAreaElement;
    expect(select.value).toBe("faturacao");
    expect(msgInput.value).toBe("Comprovativo GP-ABCD-1234 rejeitado.");

    fireEvent.click(screen.getByRole("button", { name: /Enviar pedido/i }));

    const refBadge = await screen.findByTestId("support-request-ref");
    expect(refBadge.textContent?.startsWith("#")).toBe(true);
    expect(screen.getByRole("button", { name: /Voltar ao Centro de Ações/i })).not.toBeNull();

    // Volta ao formulário e valida histórico "Os teus pedidos recentes"
    fireEvent.click(screen.getByRole("button", { name: /Novo pedido/i }));
    expect(await screen.findByText(/Os teus pedidos recentes/i)).not.toBeNull();
    expect(screen.getByText(/Comprovativo GP-ABCD-1234 rejeitado\./i)).not.toBeNull();
  });

  it("persiste rascunho em sessionStorage por userId:workspaceId ao navegar e limpa após envio", async () => {
    const store = new MemoryStore();
    store.hydrateWorkspace(BASE_WS);
    useAppStore.setState({
      store,
      workspace: BASE_WS,
      user: {
        id: "user-draft-1",
        email: "luciano@empresa.ao",
        name: "Luciano",
        demo: true,
      },
    });

    const first = render(<SupportPage initialType="suporte" />);
    fireEvent.change(screen.getByLabelText(/Categoria do pedido/i), {
      target: { value: "privacidade" },
    });
    fireEvent.change(screen.getByLabelText(/Mensagem/i), {
      target: { value: "Rascunho de pedido RGPD." },
    });
    first.unmount();

    // Remonta com o mesmo utilizador+workspace: rascunho restaurado
    const second = render(<SupportPage initialType="suporte" />);
    expect((screen.getByLabelText(/Categoria do pedido/i) as HTMLSelectElement).value).toBe(
      "privacidade",
    );
    expect((screen.getByLabelText(/Mensagem/i) as HTMLTextAreaElement).value).toBe(
      "Rascunho de pedido RGPD.",
    );

    fireEvent.click(screen.getByRole("button", { name: /Enviar pedido/i }));
    await screen.findByTestId("support-request-ref");
    expect(sessionStorage.getItem(`ghost.supportDraft.user-draft-1:${BASE_WS.id}`)).toBeNull();
    second.unmount();
  });

  it("autenticado abre por omissão o Manual por Módulo, filtra por pesquisa, navega para módulo e pré-preenche suporte", () => {
    const store = new MemoryStore();
    store.hydrateWorkspace(BASE_WS);

    useAppStore.setState({
      store,
      workspace: BASE_WS,
      page: "suporte",
      user: {
        id: "user-manual-1",
        email: "luciano@empresa.ao",
        name: "Luciano",
        demo: true,
      },
      supportTargetContext: {
        tab: "manual",
        moduleId: "architect",
      },
    });

    render(<SupportPage />);

    // Deep-link abre diretamente o módulo Arquiteto Editorial
    expect(screen.getByRole("heading", { name: "Arquiteto Editorial", level: 2 })).not.toBeNull();
    expect(screen.getByRole("button", { name: /Abrir Arquiteto Editorial/i })).not.toBeNull();

    // Pesquisa filtra os módulos
    const search = screen.getByLabelText(/Pesquisar no manual/i);
    fireEvent.change(search, { target: { value: "NDA" } });
    expect(screen.getByText(/Definições, NDA, Workspaces, Faturação & RGPD/i)).not.toBeNull();

    // Limpa pesquisa e seleciona Compositor Multi-Canal
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Compositor Multi-Canal/i }));
    expect(screen.getByRole("heading", { name: "Compositor Multi-Canal", level: 2 })).not.toBeNull();

    // "Abrir pedido de suporte" muda para o separador de contacto e pré-preenche o módulo
    fireEvent.click(screen.getByRole("button", { name: /Abrir pedido de suporte/i }));
    const msgInput = screen.getByLabelText(/Mensagem/i) as HTMLTextAreaElement;
    expect(msgInput.value).toContain("[Módulo: Compositor Multi-Canal]");
  });
});
