/**
 * Pedido de demonstração/suporte feito por um visitante SEM sessão.
 *
 * A edge function `submit-support` exige autenticação (SEC-02: o e-mail vem da
 * sessão, nunca do cliente), por isso quem ainda não tem conta não a pode
 * chamar. Em vez de um formulário morto, o visitante compõe o pedido aqui e a
 * app abre o cliente de e-mail com tudo preenchido. É honesto: o envio só
 * acontece quando a pessoa carrega em enviar no seu e-mail.
 */
export const SUPPORT_CONTACT_EMAIL = "comercial@ghostprofile.app";

export interface SupportMailtoInput {
  name: string;
  email: string;
  type: "demo" | "suporte";
  message: string;
}

export function buildSupportMailto(input: SupportMailtoInput): string {
  const subject =
    input.type === "demo"
      ? "Pedido de demonstração - Ghost Profile"
      : "Pedido de suporte - Ghost Profile";
  const body = [
    `Nome: ${input.name.trim()}`,
    `E-mail para resposta: ${input.email.trim()}`,
    `Tipo: ${input.type === "demo" ? "Demonstração" : "Suporte técnico"}`,
    "",
    input.message.trim(),
  ].join("\n");
  return `mailto:${SUPPORT_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
