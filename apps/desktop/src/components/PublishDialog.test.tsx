// @vitest-environment jsdom
/**
 * PublishDialog — guarda de regressão da Fase 0.1.
 *
 * O bug (auditoria 2026-09-16): em modo demo o diálogo chamava
 * `onPublished(item.id)`, e o consumidor usava esse callback para
 * `updateContentStatus(id, "published")`. Resultado: um conteúdo aparecia como
 * publicado no Dashboard/Calendário e — via outbox — na cloud, sem nada ter
 * saído para o LinkedIn.
 *
 * A regra agora é: só a resposta confirmada de `linkedin-publish` (com ID real)
 * pode marcar publicado. Este teste falha se alguém reintroduzir o atalho.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PublishDialog } from "./PublishDialog";
import type { ContentItem } from "@ghost/domain";
import type * as PublishServiceModule from "../lib/publishService";

// Fase 1: o diálogo tem de ser testado também no caminho em que a publicação é
// REAL, para se poder exercitar o estado ambíguo. `publishService` é substituído
// por um duplo controlado em cada teste; o resto do módulo mantém-se.
vi.mock("../lib/publishService", async (importOriginal) => {
  const real = await importOriginal<typeof PublishServiceModule>();
  return { ...real, publishToLinkedIn: vi.fn() };
});

import { publishToLinkedIn } from "../lib/publishService";

const publishMock = vi.mocked(publishToLinkedIn);

const item: ContentItem = {
  id: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  type: "post",
  status: "ready",
  topic: "Liderança",
  body: "Corpo do post para teste.",
  hashtags: [],
  keywordsUsed: [],
  source: "user_written",
  aiRunId: null,
  storyBankItemId: null,
  lastGateResultId: null,
  scheduledFor: null,
  publishedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

// Comportamento por omissão do duplo: modo demo. É o que os testes do bloco
// "sem sessão" exercitam — e não é um atalho, é a mesma resposta que
// `publishToLinkedIn` real dá quando não há `VITE_SUPABASE_URL` nem token:
// sucesso simulado, sem nada enviado e sem ID real.
beforeEach(() => {
  publishMock.mockReset();
  publishMock.mockResolvedValue({
    success: true,
    demo: true,
    id: `demo-${item.id}`,
    preview: item.body,
    error: "Simulado em modo de demonstração (nada enviado à API).",
  });
});

function renderDialog(props: Partial<Parameters<typeof PublishDialog>[0]> = {}) {
  const onPublishedReal = vi.fn();
  const onClose = vi.fn();
  render(
    <PublishDialog
      item={item}
      onClose={onClose}
      onPublishedReal={onPublishedReal}
      {...props}
    />,
  );
  return { onPublishedReal, onClose };
}

/** Confirma o checkbox (RF-05) e clica no botão de ação. */
function confirmAndSubmit() {
  fireEvent.click(screen.getByLabelText(/Confirmo que quero publicar/i));
  fireEvent.click(screen.getByRole("button", { name: /Simular|Publicar/i }));
}

/** Renderiza o diálogo com sessão (caminho real, não demo). */
function renderRealDialog(props: Partial<Parameters<typeof PublishDialog>[0]> = {}) {
  const onPublishedReal = vi.fn();
  const onConfirmedManual = vi.fn();
  const onClose = vi.fn();
  render(
    <PublishDialog
      item={item}
      accessToken="fake-session-jwt"
      onClose={onClose}
      onPublishedReal={onPublishedReal}
      onConfirmedManual={onConfirmedManual}
      {...props}
    />,
  );
  return { onPublishedReal, onConfirmedManual, onClose };
}

describe("PublishDialog — modo demo (sem sessão)", () => {
  it("NÃO chama onPublishedReal: nada saiu para o LinkedIn, logo nada pode ficar 'published'", async () => {
    const { onPublishedReal } = renderDialog();

    confirmAndSubmit();

    await waitFor(() => {
      expect(screen.getByRole("status")).toBeTruthy();
    });

    expect(onPublishedReal).not.toHaveBeenCalled();
  });

  it("diz explicitamente ao utilizador que o conteúdo NÃO foi marcado como publicado", async () => {
    renderDialog();

    confirmAndSubmit();

    await waitFor(() => {
      expect(screen.getByText(/NÃO foi marcado como publicado/i)).toBeTruthy();
    });
  });

  it("o botão de demo não promete publicação real", () => {
    renderDialog();

    expect(screen.getByRole("button", { name: /Simular publicação em modo de demonstração/i })).toBeTruthy();
  });
});

describe("PublishDialog — estado ambíguo (Fase 1)", () => {
  it("oferece as duas ações de confirmação manual e nenhuma repetição automática", async () => {
    publishMock.mockResolvedValue({
      success: false,
      ambiguous: true,
      error: "não foi possível confirmar se o post saiu",
    });

    renderRealDialog();
    confirmAndSubmit();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Confirmo que saiu/i })).toBeTruthy();
    });

    expect(screen.getByRole("button", { name: /Não saiu, tentar de novo/i })).toBeTruthy();
    // Só UMA chamada: o diálogo não repete por sua iniciativa.
    expect(publishMock).toHaveBeenCalledTimes(1);
  });

  it("'confirmo que saiu' marca o conteúdo publicado por confirmação humana", async () => {
    publishMock.mockResolvedValue({ success: false, ambiguous: true, error: "incerto" });

    const { onConfirmedManual, onPublishedReal } = renderRealDialog();
    confirmAndSubmit();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Confirmo que saiu/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirmo que saiu/i }));

    expect(onConfirmedManual).toHaveBeenCalledWith(item.id);
    // A confirmação manual NÃO passa pelo caminho "a API confirmou".
    expect(onPublishedReal).not.toHaveBeenCalled();
  });

  it("'não saiu, tentar de novo' republica com uma chave de idempotência NOVA", async () => {
    publishMock.mockResolvedValue({ success: false, ambiguous: true, error: "incerto" });

    renderRealDialog();
    confirmAndSubmit();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Não saiu, tentar de novo/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Não saiu, tentar de novo/i }));

    await waitFor(() => {
      expect(publishMock).toHaveBeenCalledTimes(2);
    });

    // Primeira tentativa: `attempt` ausente/0. Segunda: 1.
    // Sem esta mudança, a segunda chamada reutilizaria a chave da tentativa
    // ambígua e o servidor recusaria (bem) — o utilizador ficava sem saída.
    const chamadas = publishMock.mock.calls as unknown as Array<
      [unknown, unknown, unknown, { attempt?: number } | undefined]
    >;
    expect(chamadas[0]?.[3]?.attempt ?? 0).toBe(0);
    expect(chamadas[1]?.[3]?.attempt).toBe(1);
  });

  it("uma tentativa nova bem-sucedida marca publicado pelo caminho confirmado", async () => {
    publishMock
      .mockResolvedValueOnce({ success: false, ambiguous: true, error: "incerto" })
      .mockResolvedValueOnce({ success: true, id: "urn:li:share:123" });

    const { onPublishedReal } = renderRealDialog();
    confirmAndSubmit();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Não saiu, tentar de novo/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Não saiu, tentar de novo/i }));

    await waitFor(() => {
      expect(onPublishedReal).toHaveBeenCalledWith("urn:li:share:123");
    });
  });

  it("P2-8: fecha ao premir Escape a nível de document quando não está a publicar", () => {
    const { onClose } = renderRealDialog();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("P2-8: ignora Escape enquanto a publicação está em curso", async () => {
    let resolvePublish: ((value: Awaited<ReturnType<typeof publishToLinkedIn>>) => void) | null = null;
    publishMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );

    const { onClose } = renderRealDialog();
    confirmAndSubmit();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    resolvePublish!({ success: true, id: "urn:li:share:999" });
    await waitFor(() => {
      expect(screen.getByText(/Publicado no LinkedIn com sucesso/i)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Concluir" })).toBeTruthy();
    });
  });

  it("mantém focus trap (Tab/Shift+Tab), fecha por botão X ou backdrop só quando não publica e repõe foco ao desmontar", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Abrir diálogo";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const onClose = vi.fn();
    const { unmount } = render(
      <PublishDialog
        item={item}
        accessToken="fake-session-jwt"
        onClose={onClose}
        onPublishedReal={vi.fn()}
      />,
    );

    const closeX = screen.getByRole("button", { name: "Fechar janela" });
    await waitFor(() => {
      expect(document.activeElement).toBe(closeX);
    });

    // Shift+Tab no primeiro elemento focável volta ao último elemento focável dentro do diálogo
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    const footerClose = screen.getByRole("button", { name: "Fechar" });
    expect(document.activeElement).toBe(footerClose);

    // Tab no último elemento focável volta ao primeiro elemento focável dentro do diálogo
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(closeX);

    // Backdrop fecha quando não está a publicar
    fireEvent.click(screen.getByTestId("publish-dialog-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Botão X também fecha quando não está a publicar
    fireEvent.click(closeX);
    expect(onClose).toHaveBeenCalledTimes(2);

    unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("bloqueia backdrop e botão X enquanto a publicação está em curso", async () => {
    let resolvePublish: ((value: Awaited<ReturnType<typeof publishToLinkedIn>>) => void) | null = null;
    publishMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );

    const { onClose } = renderRealDialog();
    confirmAndSubmit();

    fireEvent.click(screen.getByTestId("publish-dialog-backdrop"));
    const closeX = screen.getByRole("button", { name: "Fechar janela" }) as HTMLButtonElement;
    expect(closeX.disabled).toBe(true);
    fireEvent.click(closeX);
    expect(onClose).not.toHaveBeenCalled();

    resolvePublish!({ success: true, id: "urn:li:share:999" });
    await waitFor(() => {
      expect(screen.getByText(/Publicado no LinkedIn com sucesso/i)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Concluir" })).toBeTruthy();
    });
  });

  it("P0 multi-tenant: exibe identidade do workspace, destino e estado NDA sem hardcodar 'no meu perfil LinkedIn'", () => {
    renderDialog({
      workspaceName: "Executivo Cliente X",
      targetAccountLabel: "LinkedIn (conta ligada)",
      activeNdaRulesCount: 2,
    });

    const identity = screen.getByTestId("publish-dialog-identity");
    expect(identity.textContent).toContain("Workspace: Executivo Cliente X");
    expect(identity.textContent).toContain("Destino: LinkedIn (conta ligada)");
    expect(identity.textContent).toContain("Escudo NDA ativo (2)");
    expect(screen.getByText(/publicar este conteúdo no LinkedIn \(Executivo Cliente X\)/i)).toBeTruthy();
    expect(screen.queryByText(/no meu perfil LinkedIn/i)).toBeNull();
  });
});
