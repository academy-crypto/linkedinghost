import { describe, expect, it } from "vitest";
import { buildSupportMailto, SUPPORT_CONTACT_EMAIL } from "./supportMailto";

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
    expect(body).toContain("Tipo: Demonstração");
    expect(body).toContain("Quero ver o Modo Concierge & o Content Gate.");
  });

  it("usa o assunto de suporte quando o tipo é suporte", () => {
    const url = buildSupportMailto({ name: "A", email: "a@b.pt", type: "suporte", message: "Ajuda" });
    expect(new URLSearchParams(url.split("?")[1]).get("subject")).toBe("Pedido de suporte - Ghost Profile");
  });
});
