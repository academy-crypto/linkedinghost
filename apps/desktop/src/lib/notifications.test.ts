import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkEmailServiceHealth,
  notifyPublishCycle,
  sendAdminTestEmail,
  sendNotification,
} from "./notifications";

/**
 * SEC-02 — fronteira server-side.
 *
 * O renderer não guarda nem usa a chave Resend: sem sessão opera em modo demo
 * (console); com sessão chama a Edge Function `notify`. Nenhuma chamada sai
 * para `api.resend.com` a partir do cliente. Ambiente de teste sem rede real:
 * todo o `fetch` é simulado com `vi.stubGlobal`.
 */

const SUPABASE_URL = "https://proj.supabase.co";
const TOKEN = "eyJhbGciOiJIUzI1NiJ9.fake-access-token";

const successEvent = {
  type: "publish_success",
  entryId: "entry-1",
  topic: "Post de teste",
  contentId: "content-1",
} as const;

const failureEvent = {
  type: "publish_failure",
  entryId: "entry-1",
  topic: "Post com erro",
  error: "API error",
} as const;

function okResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}
function errorResponse(status: number, body: unknown): Response {
  return {
    ok: false,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("notifications — fronteira server-side (SEC-02)", () => {
  it("sem token opera em modo demo (console, sent=false) sem tocar na rede", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    const result = await sendNotification(successEvent);

    expect(result).toEqual({ sent: false, channel: "console" });
    expect(infoSpy).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sem VITE_SUPABASE_URL (mesmo com token) opera em modo demo", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.spyOn(console, "info").mockImplementation(() => {});

    const result = await sendNotification(successEvent, TOKEN);

    expect(result.channel).toBe("console");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("falha de publicação loga warning no modo demo", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await sendNotification(failureEvent);

    expect(result.channel).toBe("console");
    expect(warnSpy).toHaveBeenCalled();
  });

  it("com sessão chama a Edge Function `notify` (URL, método, headers, body)", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(okResponse({ sent: true, channel: "email" }));
    vi.stubGlobal("fetch", fetchSpy);

    const result = await sendNotification(successEvent, TOKEN);

    expect(result).toEqual({ sent: true, channel: "email", error: undefined });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SUPABASE_URL}/functions/v1/notify`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body as string)).toEqual({ event: successEvent });
  });

  it("SEC-02: o renderer NUNCA contacta api.resend.com diretamente", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(okResponse({ sent: true, channel: "email" }));
    vi.stubGlobal("fetch", fetchSpy);

    await sendNotification(successEvent, TOKEN);
    await sendNotification(failureEvent, TOKEN);

    for (const call of fetchSpy.mock.calls) {
      expect(String(call[0])).not.toMatch(/resend\.com/i);
    }
  });

  it("erro não-OK da Edge Function é devolvido como channel=none", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(errorResponse(500, { error: "boom" })));

    const result = await sendNotification(successEvent, TOKEN);

    expect(result.sent).toBe(false);
    expect(result.channel).toBe("none");
    expect(result.error).toContain("500");
  });

  it("notifyPublishCycle (sem token) dispara evento a evento em modo demo", () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    notifyPublishCycle({ published: 1, errors: 1 }, [successEvent, failureEvent]);

    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("guarda SEC-02: o módulo do renderer não contém chave/endpoint Resend", () => {
    const src = readFileSync(new URL("./notifications.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/api\.resend\.com/i);
    expect(src).not.toMatch(/RESEND_API_KEY/);
    expect(src).not.toMatch(/setResendApiKey|getResendApiKey|_resendKey/);
  });

  it("checkEmailServiceHealth consulta ação email_health na Edge Function notify", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const mockHealth = {
      brevoConfigured: true,
      brevoValid: true,
      brevoAccountEmail: "ops@ghostprofile.app",
      brevoPlanType: "free",
      brevoError: null,
      brevoFromEmail: "noreply@ghostprofile.app",
      brevoFromName: "Ghost Profile",
      resendConfigured: true,
      resendFrom: null,
      billingWebhookConfigured: true,
      checkedAt: "2026-12-01T21:00:00.000Z",
    };
    const fetchSpy = vi.fn().mockResolvedValue(okResponse(mockHealth));
    vi.stubGlobal("fetch", fetchSpy);

    const health = await checkEmailServiceHealth(TOKEN);
    expect(health).toEqual(mockHealth);
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ action: "email_health" });
  });

  it("sendAdminTestEmail envia evento admin_test_email e devolve provedor real", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(
      okResponse({ sent: true, channel: "email", provider: "brevo" }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const res = await sendAdminTestEmail(TOKEN, "Teste de produção");
    expect(res).toEqual({ sent: true, channel: "email", provider: "brevo" });
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({
      event: { type: "admin_test_email", note: "Teste de produção" },
    });
  });
});
