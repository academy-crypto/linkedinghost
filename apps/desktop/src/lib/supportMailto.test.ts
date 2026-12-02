import { describe, expect, it } from "vitest";
import {
  PRIVACY_CONTACT_EMAIL,
  SUPPORT_CONTACT_EMAIL,
  buildSupportMailto,
  buildSupportPlainText,
} from "./supportMailto";

describe("buildSupportMailto", () => {
  it("monta um mailto para a equipa comercial com assunto, nome, e-mail e mensagem codificados", () => {
    const url = buildSupportMailto({
      name: "  Ana Silva ",
      email: " ana@exemplo.com ",
      type: "demo",
      message: "Quero ver o Modo Concierge & o Content Gate.",
    });
    expect(url.startsWith(`mailto:${SUPPORT_CONTACT_EMAIL}?`)).toBe(true);
    const query = new URLSearchParams(url.split("?")[1]);
    expect(query.get("subject")).toBe("Pedido de demonstração - Ghost Profile");
    const body = query.get("body") ?? "";
    expect(body).toContain("Nome: Ana Silva");
    expect(body).toContain("E-mail para resposta: ana@exemplo.com");
    expect(body).toContain("Tipo: Demonstração ou Plano Platinum");
    expect(body).toContain("Quero ver o Modo Concierge & o Content Gate.");
  });

  it("usa o assunto de suporte e faturação mantendo destinatário comercial", () => {
    const sup = buildSupportMailto({ name: "A", email: "a@b.pt", type: "suporte", message: "Ajuda" });
    expect(sup.startsWith(`mailto:${SUPPORT_CONTACT_EMAIL}?`)).toBe(true);
    expect(new URLSearchParams(sup.split("?")[1]).get("subject")).toBe("Pedido de suporte - Ghost Profile");

    const fat = buildSupportMailto({
      name: "A",
      email: "a@b.pt",
      type: "faturacao",
      message: "Ref GP-123",
      workspaceName: "Executivo AO",
    });
    expect(fat.startsWith(`mailto:${SUPPORT_CONTACT_EMAIL}?`)).toBe(true);
    const params = new URLSearchParams(fat.split("?")[1]);
    expect(params.get("subject")).toBe("Apoio em Faturação & Kwanzas - Ghost Profile");
    expect(params.get("body")).toContain("Workspace: Executivo AO");
  });

  it("encaminha pedidos de privacidade diretamente para privacidade@ghostprofile.app", () => {
    const url = buildSupportMailto({
      name: "Ana Mateus",
      email: "ana@empresa.ao",
      type: "privacidade",
      message: "Solicito cópia DPA.",
    });
    expect(url.startsWith(`mailto:${PRIVACY_CONTACT_EMAIL}?`)).toBe(true);
    expect(new URLSearchParams(url.split("?")[1]).get("subject")).toBe(
      "Pedido de Privacidade & Dados (Lei 22/11 / RGPD) - Ghost Profile",
    );
  });

  it("preserva mensagem longa integral em buildSupportPlainText enquanto protege o limite de mailto", () => {
    const longMsg = "x".repeat(2500);
    const input = {
      name: "Ana",
      email: "ana@empresa.ao",
      type: "suporte" as const,
      message: longMsg,
    };
    expect(buildSupportPlainText(input)).toContain(longMsg);
    const mailto = buildSupportMailto(input);
    const body = new URLSearchParams(mailto.split("?")[1]).get("body") ?? "";
    expect(body.length).toBeLessThan(2000);
    expect(body).toContain("Texto truncado pelo limite do link e-mail");
  });
});
