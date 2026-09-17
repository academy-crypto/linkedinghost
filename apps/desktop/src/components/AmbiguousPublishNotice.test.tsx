// @vitest-environment jsdom
/**
 * AmbiguousPublishNotice — Fase 1.
 *
 * O especifica duas acções para o estado incerto: "confirmo que saiu" e "não
 * saiu, tentar de novo". Sem este aviso, uma entrada que o cron deixou em estado
 * ambíguo falhava todas as horas sem que o utilizador soubesse que a decisão era
 * dele — o post pode estar no perfil e ninguém o disse.
 *
 * Este teste existe para as duas acções não desaparecerem numa refactorização de
 * UI sem que nada falhe. É um componente pequeno de propósito: o que interessa
 * provar é que as duas saídas existem, que dizem o que fazem, e que cada botão
 * chama a acção certa (trocar as duas seria o erro mais fácil de cometer e o mais
 * caro — marcaria como publicado um post que não saiu).
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AmbiguousPublishNotice } from "./AmbiguousPublishNotice";

const mensagem = "não foi possível confirmar se o post saiu";

function renderNotice() {
  const onRetry = vi.fn();
  const onConfirmPublished = vi.fn();
  render(
    <AmbiguousPublishNotice
      message={mensagem}
      onRetry={onRetry}
      onConfirmPublished={onConfirmPublished}
    />,
  );
  return { onRetry, onConfirmPublished };
}

describe("AmbiguousPublishNotice — estado incerto (Fase 1)", () => {
  it("diz ao utilizador que o estado é desconhecido e onde confirmar", () => {
    renderNotice();

    expect(screen.getByText(/Estado desconhecido/i)).toBeTruthy();
    expect(screen.getByText(/confirma no teu LinkedIn/i)).toBeTruthy();
  });

  it("mostra o erro registado pela tentativa, não uma mensagem genérica", () => {
    renderNotice();

    expect(screen.getByText(mensagem)).toBeTruthy();
  });

  it("deixa explícito que não republica sozinho", () => {
    renderNotice();

    // A razão de existir deste aviso: a alternativa (republicar) duplica o post.
    expect(screen.getByText(/Não republicamos sozinhos/i)).toBeTruthy();
  });

  it("oferece exactamente as duas acções que a fase exige", () => {
    renderNotice();

    expect(screen.getByRole("button", { name: "Confirmo que saiu" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Não saiu, tentar de novo" })).toBeTruthy();
  });

  it("'Não saiu, tentar de novo' chama a reabertura e NÃO a confirmação", () => {
    const { onRetry, onConfirmPublished } = renderNotice();

    fireEvent.click(screen.getByRole("button", { name: "Não saiu, tentar de novo" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onConfirmPublished).not.toHaveBeenCalled();
  });

  it("'Confirmo que saiu' chama a confirmação e NÃO a reabertura", () => {
    const { onRetry, onConfirmPublished } = renderNotice();

    fireEvent.click(screen.getByRole("button", { name: "Confirmo que saiu" }));

    expect(onConfirmPublished).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
  });
});
