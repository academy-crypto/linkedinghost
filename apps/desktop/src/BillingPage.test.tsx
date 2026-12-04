// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@ghost/domain";
import BillingPage from "./BillingPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { MemoryStore } from "./lib/store";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const WS_ID_B = "22222222-2222-4222-8222-222222222222";

function makeWorkspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: WS_ID,
    name: "Empresa Luanda SA",
    persona: "P4",
    voice: {
      tone: "direto",
      audience: "executivos",
      language: "pt-PT",
      volume: "medium",
      preferredHook: null,
      offLimitsTopics: [],
    },
    aiQuotaMonthlyTokens: 250_000,
    aiQuotaUsedTokens: 50_000,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("BillingPage — Planos & Subscrição Executiva", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    useAppStore.getState().setPage("billing");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("restringe checkout, referências e comprovativos ao Owner; member vê resumo read-only", async () => {
    const store = new MemoryStore();
    const ws = makeWorkspace();
    store.hydrateWorkspace(ws);

    const paidReq = await store.createBillingRequest({
      workspaceId: ws.id,
      requestType: "plan",
      plan: "silver",
      billingCycle: "monthly",
      paymentMethod: "transferencia",
      paymentRef: "GP-SILVER-OK",
      amountKz: 9900,
      receiptUrl: "https://example.com/recibo-silver.pdf",
    });
    await store.updateBillingRequestStatus(paidReq.id, "approved", "admin-1");

    useAppStore.setState({
      store,
      workspace: ws,
      user: { id: "member-1", email: "membro@luanda.ao", demo: false },
      currentUserRole: "member",
    });

    render(
      <ToastProvider>
        <BillingPage />
      </ToastProvider>,
    );

    expect(await screen.findByText(/Plano Silver/i)).not.toBeNull();
    expect(screen.getByText(/Apenas o proprietário \(Owner\) deste workspace/i)).not.toBeNull();
    expect(screen.queryByRole("tab", { name: /Recarga Avulsa/i })).toBeNull();
    expect(screen.queryByText(/GP-SILVER-OK/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Exportar CSV/i })).toBeNull();
  });

  it("exibe 3 planos principais, roteia Platinum para Suporte e isola Recarga Avulsa sem degradar plano ativo", async () => {
    const store = new MemoryStore();
    const ws = makeWorkspace();
    store.hydrateWorkspace(ws);

    const silverReq = await store.createBillingRequest({
      workspaceId: ws.id,
      requestType: "plan",
      plan: "silver",
      billingCycle: "monthly",
      paymentMethod: "transferencia",
      paymentRef: "GP-ACTIVE-1",
      amountKz: 9900,
      receiptUrl: "https://example.com/recibo.pdf",
    });
    await store.updateBillingRequestStatus(silverReq.id, "approved", "admin-1");

    const setPageSpy = vi.fn();
    useAppStore.setState({
      store,
      workspace: ws,
      user: { id: "owner-1", email: "ceo@luanda.ao", demo: false },
      currentUserRole: "owner",
      setPage: setPageSpy,
    });

    render(
      <ToastProvider>
        <BillingPage />
      </ToastProvider>,
    );

    await screen.findByText("Plano Silver");
    // 3 planos principais + link comercial Platinum
    expect(screen.getByRole("button", { name: /Selecionar Bronze/i })).not.toBeNull();
    expect((screen.getByRole("button", { name: /Plano atual ativo/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: /Selecionar Gold/i })).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Falar com a equipa comercial/i }));
    expect(setPageSpy).toHaveBeenCalledWith("suporte");

    // Aba Recarga Avulsa: referência GP-... pré-gerada antes da transferência + upload real + booster-only não faz downgrade
    fireEvent.click(screen.getByRole("tab", { name: /Recarga Avulsa/i }));
    fireEvent.click(screen.getByRole("button", { name: /Comprar Pack Mini/i }));

    const preRef = screen.getByTestId("billing-payment-ref").textContent ?? "";
    expect(preRef).toMatch(/^GP-/);

    // Tenta submeter com URL javascript: XSS — bloqueia com role="alert"
    const urlInput = screen.getByLabelText(/link externo seguro/i);
    fireEvent.change(urlInput, { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: /Submeter Comprovativo para Validação/i }));
    expect(await screen.findByRole("alert")).not.toBeNull();

    // Limpa URL insegura e carrega ficheiro PDF real
    fireEvent.change(urlInput, { target: { value: "" } });
    const fileInput = screen.getByLabelText(/Carregar comprovativo/i) as HTMLInputElement;
    const pdf = new File(["pdf-bytes"], "talao-bic.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [pdf] } });
    fireEvent.click(screen.getByRole("button", { name: /Submeter Comprovativo para Validação/i }));

    await waitFor(async () => {
      const list = await store.listBillingRequests(ws.id);
      const boosterOrder = list.find((r) => r.requestType === "booster");
      expect(boosterOrder).toBeDefined();
      expect(boosterOrder!.boosterId).toBe("mini");
      expect(boosterOrder!.amountKz).toBe(4900);
      expect(boosterOrder!.receiptStoragePath).toContain(`${ws.id}/`);

      // Aprovar o Booster soma +25 créditos e mantém o plano Silver
      await store.updateBillingRequestStatus(boosterOrder!.id, "approved", "admin-1");
      expect(await store.getActivePlan(ws.id)).toBe("silver");
      expect(await store.getCreditBalance(ws.id)).toBe(225);
    });
  });

  it("ordena histórico do mais recente para o antigo, cancela pendente, reenvia rejeitado e resiste a quota zero", async () => {
    const store = new MemoryStore();
    const ws = makeWorkspace({ aiQuotaMonthlyTokens: 0, aiQuotaUsedTokens: 0 });
    const wsB = makeWorkspace({ id: WS_ID_B, name: "Outra Conta" });
    store.hydrateWorkspace(ws);
    store.hydrateWorkspace(wsB);

    const oldReq = await store.createBillingRequest({
      workspaceId: ws.id,
      requestType: "plan",
      plan: "bronze",
      billingCycle: "monthly",
      paymentMethod: "transferencia",
      paymentRef: "GP-REJECT-OLD",
      amountKz: 4900,
      receiptUrl: "https://example.com/old.pdf",
    });
    await store.updateBillingRequestStatus(oldReq.id, "rejected", "admin-1", "Montante insuficiente");

    await new Promise((resolve) => setTimeout(resolve, 15));

    await store.createBillingRequest({
      workspaceId: ws.id,
      requestType: "plan",
      plan: "gold",
      billingCycle: "annual",
      paymentMethod: "multicaixa_express",
      paymentRef: "GP-PENDING-NEW",
      amountKz: 191040,
      receiptUrl: "https://example.com/new.pdf",
    });

    useAppStore.setState({
      store,
      workspace: ws,
      user: { id: "owner-1", email: "ceo@luanda.ao", demo: false },
      currentUserRole: "owner",
    });

    render(
      <ToastProvider>
        <BillingPage />
      </ToastProvider>,
    );

    const progress = await screen.findByRole("progressbar");
    expect(progress.getAttribute("aria-valuenow")).toBe("0");
    expect(screen.queryByText(/NaN%/)).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /Histórico & Faturação/i }));
    // Ordem: GP-PENDING-NEW deve aparecer antes de GP-REJECT-OLD na tabela
    const tableText = screen.getByRole("table").textContent ?? "";
    expect(tableText.indexOf("GP-PENDING-NEW")).toBeLessThan(tableText.indexOf("GP-REJECT-OLD"));

    // Persona traduzida + CSV export em vez de JSON
    expect(screen.getByText(/C-level \/ fundador \/ marca/i)).not.toBeNull();
    expect(screen.getByRole("button", { name: /Exportar CSV/i })).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Exportar JSON/i })).toBeNull();

    // Cancela pedido pendente via ConfirmDialog
    const cancelBtns = screen.getAllByRole("button", { name: /Cancelar pedido GP-PENDING-NEW/i });
    fireEvent.click(cancelBtns[0]!);
    fireEvent.click(await screen.findByRole("button", { name: /Sim, cancelar pedido/i }));
    await waitFor(async () => {
      const updated = (await store.listBillingRequests(ws.id)).find(
        (r) => r.paymentRef === "GP-PENDING-NEW",
      );
      expect(updated?.status).toBe("canceled");
    });

    // Reenviar pedido rejeitado preenche plano Bronze no checkout
    const resubmitBtns = screen.getAllByRole("button", {
      name: /Corrigir e reenviar pedido GP-REJECT-OLD/i,
    });
    fireEvent.click(resubmitBtns[0]!);
    expect(await screen.findByRole("heading", { name: /Finalizar Plano Bronze/i })).not.toBeNull();

    // Troca de workspace limpa seleção/rascunho do checkout anterior
    useAppStore.setState({ workspace: wsB });
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: /Finalizar Plano Bronze/i })).toBeNull();
    });
  });

  it("mostra a faixa do plano ativo real (ex.: Gold) em vez da faixa Plano Gratuito", async () => {
    const store = new MemoryStore();
    const ws = makeWorkspace();
    store.hydrateWorkspace(ws);

    const req = await store.createBillingRequest({
      workspaceId: ws.id,
      requestType: "plan",
      plan: "gold",
      billingCycle: "monthly",
      paymentMethod: "transferencia",
      paymentRef: "GP-GOLD-ACTIVE",
      amountKz: 19900,
      receiptUrl: "https://example.com/gold.pdf",
    });
    await store.updateBillingRequestStatus(req.id, "approved", "admin-1");

    useAppStore.setState({
      store,
      workspace: ws,
      user: { id: "owner-gold", email: "gold@luanda.ao", demo: false },
      currentUserRole: "owner",
    });

    render(
      <ToastProvider>
        <BillingPage />
      </ToastProvider>,
    );

    expect(await screen.findByText("Plano Atual Ativo")).toBeTruthy();
    expect(screen.getByText(/Subscrição em vigor: Gold/)).toBeTruthy();
    expect(screen.queryByText(/^Plano Gratuito$/)).toBeNull();
    expect(screen.queryByText(/^Grátis$/i)).toBeNull();
  });

  it("persiste rascunho de checkout em sessionStorage por userId:workspaceId e limpa ao submeter", async () => {
    const store = new MemoryStore();
    const ws = makeWorkspace();
    store.hydrateWorkspace(ws);

    useAppStore.setState({
      store,
      workspace: ws,
      user: { id: "owner-draft", email: "draft@luanda.ao", demo: true },
      currentUserRole: "owner",
    });

    const first = render(
      <ToastProvider>
        <BillingPage />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Selecionar Bronze/i }));
    const savedRef = screen.getByTestId("billing-payment-ref").textContent ?? "";
    fireEvent.change(screen.getByLabelText(/Meio de pagamento em Angola/i), {
      target: { value: "multicaixa_express" },
    });
    fireEvent.change(screen.getByLabelText(/link externo seguro/i), {
      target: { value: "https://example.com/comprovativo.pdf" },
    });
    fireEvent.change(screen.getByLabelText(/Observações do pedido/i), {
      target: { value: "NIF para fatura" },
    });
    first.unmount();

    const second = render(
      <ToastProvider>
        <BillingPage />
      </ToastProvider>,
    );

    expect(await screen.findByRole("heading", { name: /Finalizar Plano Bronze/i })).toBeTruthy();
    expect(screen.getByTestId("billing-payment-ref").textContent).toBe(savedRef);
    expect((screen.getByLabelText(/Meio de pagamento em Angola/i) as HTMLSelectElement).value).toBe(
      "multicaixa_express",
    );
    expect((screen.getByLabelText(/link externo seguro/i) as HTMLInputElement).value).toBe(
      "https://example.com/comprovativo.pdf",
    );
    expect((screen.getByLabelText(/Observações do pedido/i) as HTMLTextAreaElement).value).toBe(
      "NIF para fatura",
    );

    fireEvent.click(screen.getByRole("button", { name: /Submeter Comprovativo para Validação/i }));
    await waitFor(() => {
      expect(sessionStorage.getItem(`ghost.billingDraft.owner-draft:${ws.id}`)).toBeNull();
    });
    second.unmount();
  });
});
