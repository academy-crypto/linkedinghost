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
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PublishDialog } from "./PublishDialog";
import type { ContentItem } from "@ghost/domain";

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
