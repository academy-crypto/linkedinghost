import { describe, expect, it, vi } from "vitest";
import {
  buildEmail,
  sendEmailWithFallback,
  type EmailPayload,
  type EmailProviderConfig,
} from "../../../../supabase/functions/notify/mailer";

describe("notifyMailer — Fallback Brevo primário -> Resend secundário", () => {
  const payload: EmailPayload = {
    to: "test@example.com",
    subject: "Teste de Publicação",
    text: "Conteúdo publicado com sucesso",
    html: "<p>Conteúdo publicado com sucesso</p>",
  };

  const configBoth: EmailProviderConfig = {
    brevoKey: "xkeysib-mock-brevo-key",
    brevoFromEmail: "noreply@ghostprofile.app",
    brevoFromName: "Ghost Profile",
    resendKey: "re_mock_resend_key",
    resendFrom: "Ghost Profile <noreply@ghostprofile.app>",
  };

  it("Cenário Sucesso: Brevo responde com sucesso, Resend NÃO é chamado", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("brevo.com")) {
        return new Response(JSON.stringify({ messageId: "brevo-msg-123" }), { status: 201 });
      }
      return new Response(JSON.stringify({ error: "should not be called" }), { status: 500 });
    });

    const result = await sendEmailWithFallback(payload, configBoth, fetchMock as unknown as typeof fetch);

    expect(result.sent).toBe(true);
    expect(result.provider).toBe("brevo");
    expect(result.channel).toBe("email");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe("https://api.brevo.com/v3/smtp/email");
    expect((calledInit.headers as Record<string, string>)["api-key"]).toBe("xkeysib-mock-brevo-key");
    const sentBody = JSON.parse(calledInit.body as string);
    expect(sentBody.to).toEqual([{ email: "test@example.com" }]);
    expect(sentBody.sender.email).toBe("noreply@ghostprofile.app");
  });

  it("Cenário 1 de Falha: Brevo falha (HTTP 500) -> Fallback para Resend tem sucesso", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("brevo.com")) {
        return new Response(JSON.stringify({ code: "server_error", message: "Brevo down" }), { status: 500 });
      }
      if (url.includes("resend.com")) {
        return new Response(JSON.stringify({ id: "resend-msg-456" }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const result = await sendEmailWithFallback(payload, configBoth, fetchMock as unknown as typeof fetch);

    expect(result.sent).toBe(true);
    expect(result.provider).toBe("resend");
    expect(result.channel).toBe("email");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [resendUrl, resendInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(resendUrl).toBe("https://api.resend.com/emails");
    expect((resendInit.headers as Record<string, string>).Authorization).toBe("Bearer re_mock_resend_key");
    const resendBody = JSON.parse(resendInit.body as string);
    expect(resendBody.to).toEqual(["test@example.com"]);
    expect(resendBody.from).toBe("Ghost Profile <noreply@ghostprofile.app>");
  });

  it("Cenário 2 de Falha: Brevo falha E Resend falha -> Retorna erro limpo com sent=false", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("brevo.com")) {
        return new Response(JSON.stringify({ code: "unauthorized", message: "Invalid Brevo Key" }), { status: 401 });
      }
      if (url.includes("resend.com")) {
        return new Response(JSON.stringify({ message: "Invalid Resend Key" }), { status: 401 });
      }
      return new Response("not found", { status: 404 });
    });

    const result = await sendEmailWithFallback(payload, configBoth, fetchMock as unknown as typeof fetch);

    expect(result.sent).toBe(false);
    expect(result.channel).toBe("none");
    expect(result.error).toBe("falha ao enviar o email em todos os provedores");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("Cenário de Exceção: Brevo lança erro de rede -> Fallback para Resend recupera o envio", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("brevo.com")) {
        throw new TypeError("Failed to fetch (DNS error)");
      }
      if (url.includes("resend.com")) {
        return new Response(JSON.stringify({ id: "resend-msg-789" }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const result = await sendEmailWithFallback(payload, configBoth, fetchMock as unknown as typeof fetch);

    expect(result.sent).toBe(true);
    expect(result.provider).toBe("resend");
    expect(result.channel).toBe("email");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("Cenário sem credenciais: Nenhum provedor configurado retorna erro explícito", async () => {
    const fetchMock = vi.fn();
    const result = await sendEmailWithFallback(payload, {}, fetchMock as unknown as typeof fetch);

    expect(result.sent).toBe(false);
    expect(result.channel).toBe("none");
    expect(result.error).toBe("nenhum provedor de email configurado no servidor");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("buildEmail formata corretamente eventos de publish_success e publish_failure", () => {
    const success = buildEmail({
      type: "publish_success",
      entryId: "e1",
      topic: "Tech Trends <2026>",
      contentId: "urn:li:share:123",
    });
    expect(success.subject).toBe("✅ Publicado: Tech Trends <2026>");
    expect(success.text).toContain("ID: urn:li:share:123");
    expect(success.html).toContain("&lt;2026&gt;");

    const failure = buildEmail({
      type: "publish_failure",
      entryId: "e2",
      topic: "Security Audit",
      error: "Token expirado",
    });
    expect(failure.subject).toBe("❌ Falha na publicação: Security Audit");
    expect(failure.text).toContain("Erro: Token expirado");
    expect(failure.html).toContain("<code>Token expirado</code>");
  });
});
