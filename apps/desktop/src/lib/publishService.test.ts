import { afterEach, describe, expect, it, vi } from "vitest";
import { deriveIdempotencyKey, publishToLinkedIn } from "./publishService";

/**
 * PUB-01 — fronteira server-side de publicação.
 *
 * O renderer é um cliente fino da Edge Function `linkedin-publish`, autorizada
 * pelo JWT da sessão. O token LinkedIn NUNCA aparece no cliente nem em `fetch`.
 * Ambiente de teste sem rede: todo o `fetch` é simulado com `vi.stubGlobal`.
 */

const SUPABASE_URL = "https://proj.supabase.co";
const SESSION_JWT = "eyJhbGciOiJIUzI1NiJ9.fake-session-token";

const item = {
  id: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  type: "post" as const,
  status: "ready" as const,
  topic: "Liderança",
  body: "Corpo do post para teste.",
  hashtags: [],
  keywordsUsed: [],
  source: "user_written" as const,
  aiRunId: null,
  storyBankItemId: null,
  lastGateResultId: null,
  scheduledFor: null,
  publishedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function okResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
}
function errorResponse(status: number, body: unknown): Response {
  return { ok: false, status, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("publishToLinkedIn — demo (sem sessão)", () => {
  it("sem token de sessão: simula localmente, não fabrica chamada à API e devolve id demo", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const res = await publishToLinkedIn(item, true);
    expect(res.success).toBe(true);
    expect(res.demo).toBe(true);
    expect(res.id).toBe(`demo-${item.id}`);
    expect(res.error).toContain("demonstração");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sem confirmação devolve erro mesmo em demo (RF-05)", async () => {
    const res = await publishToLinkedIn(item, false);
    expect(res.success).toBe(false);
    expect(res.error).toContain("RF-05");
  });
});

describe("publishToLinkedIn — fronteira server-side (PUB-01 / Fase 0.2)", () => {
  it("com sessão chama a Edge Function `linkedin-publish` com contentItemId e Idempotency-Key", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(okResponse({ success: true, id: "li-999" }));
    vi.stubGlobal("fetch", fetchSpy);

    const res = await publishToLinkedIn(item, true, SESSION_JWT);

    expect(res).toEqual({ success: true, id: "li-999", idempotent: undefined });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SUPABASE_URL}/functions/v1/linkedin-publish`);
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${SESSION_JWT}`);
    // Fase 0.2: a chave de idempotência é obrigatória em todas as chamadas.
    expect(headers["Idempotency-Key"]).toBeTruthy();
    // Fase 0.2: o corpo deixou de transportar o texto do post.
    // P1-2: envia `confirmed: true` após confirmação explícita do utilizador (RF-05).
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({
      workspaceId: item.workspaceId,
      contentItemId: item.id,
      calendarEntryId: undefined,
      confirmed: true,
    });
    expect(body.confirmed).toBe(true);
    expect(body.text).toBeUndefined();
  });

  it("P1-2: sem confirmação explícita (confirmed=false) não contacta linkedin-publish nem com sessão", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const res = await publishToLinkedIn(item, false, SESSION_JWT);
    expect(res.success).toBe(false);
    expect(res.error).toContain("RF-05");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("Fase 0.2: a chave derivada é estável — dois retries do mesmo item usam a mesma chave", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(okResponse({ success: true, id: "li-1" }));
    vi.stubGlobal("fetch", fetchSpy);

    await publishToLinkedIn(item, true, SESSION_JWT);
    await publishToLinkedIn(item, true, SESSION_JWT);

    const keys = fetchSpy.mock.calls.map(
      (c) => (c[1] as RequestInit).headers as Record<string, string>,
    ).map((h) => h["Idempotency-Key"]);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).toBe(deriveIdempotencyKey(item));
  });

  it("Fase 0.2: agendamentos diferentes do mesmo conteúdo usam chaves diferentes", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(okResponse({ success: true, id: "li-1" }));
    vi.stubGlobal("fetch", fetchSpy);

    await publishToLinkedIn(item, true, SESSION_JWT, { calendarEntryId: "entry-a" });
    await publishToLinkedIn(item, true, SESSION_JWT, { calendarEntryId: "entry-b" });

    const keys = fetchSpy.mock.calls.map(
      (c) => (c[1] as RequestInit).headers as Record<string, string>,
    ).map((h) => h["Idempotency-Key"]);
    expect(keys[0]).toBe("cal-entry-a");
    expect(keys[1]).toBe("cal-entry-b");
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("Fase 0.2: resposta `ambiguous` é propagada como incerteza, não como falha limpa", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        okResponse({ success: false, ambiguous: true, error: "não foi possível confirmar se o post saiu" }),
      ),
    );

    const res = await publishToLinkedIn(item, true, SESSION_JWT);
    expect(res.success).toBe(false);
    expect(res.ambiguous).toBe(true);
    expect(res.error).toContain("confirmar");
  });

  it("Fase 0.2: resposta `inProgress` é propagada (não duplica publicação concorrente)", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        okResponse({ success: false, inProgress: true, error: "já existe uma publicação em curso" }),
      ),
    );

    const res = await publishToLinkedIn(item, true, SESSION_JWT);
    expect(res.success).toBe(false);
    expect(res.inProgress).toBe(true);
  });

  it("guarda PUB-01: o renderer nunca contacta api.linkedin.com nem envia token LinkedIn", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(okResponse({ success: true, id: "li-1" }));
    vi.stubGlobal("fetch", fetchSpy);

    await publishToLinkedIn(item, true, SESSION_JWT);

    for (const call of fetchSpy.mock.calls) {
      expect(String(call[0])).not.toMatch(/linkedin\.com/i);
    }
    const body = (fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string;
    expect(body).not.toMatch(/access_token|linkedin_token/i);
  });

  it("falha lógica da Edge Function (sem ligação) é devolvida como erro", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okResponse({ success: false, error: "sem ligação LinkedIn ativa" })));

    const res = await publishToLinkedIn(item, true, SESSION_JWT);
    expect(res.success).toBe(false);
    expect(res.error).toContain("sem ligação LinkedIn ativa");
  });

  it("HTTP não-OK da Edge Function é devolvido como erro", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(errorResponse(401, { error: "token inválido" })));

    const res = await publishToLinkedIn(item, true, SESSION_JWT);
    expect(res.success).toBe(false);
    expect(res.error).toContain("401");
    expect(res.error).toContain("token inválido");
  });

  it("HTTP não-OK com JSON propaga failureKind, retryAfterSeconds e ambiguous para publishFailureCopy", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          errorResponse(401, { failureKind: "reauth", error: "Sessão LinkedIn expirada" }),
        )
        .mockResolvedValueOnce(
          errorResponse(403, { failureKind: "scope", error: "Falta permissão de publicação" }),
        )
        .mockResolvedValueOnce(
          errorResponse(429, {
            failureKind: "rate_limit",
            retryAfterSeconds: 3600,
            error: "Limite diário atingido",
          }),
        )
        .mockResolvedValueOnce(
          errorResponse(504, {
            ambiguous: true,
            error: "Timeout após envio ao LinkedIn",
          }),
        ),
    );

    const reauthRes = await publishToLinkedIn(item, true, SESSION_JWT);
    expect(reauthRes.failureKind).toBe("reauth");
    expect(reauthRes.error).toContain("Sessão LinkedIn expirada");

    const scopeRes = await publishToLinkedIn(item, true, SESSION_JWT);
    expect(scopeRes.failureKind).toBe("scope");

    const rateRes = await publishToLinkedIn(item, true, SESSION_JWT);
    expect(rateRes.failureKind).toBe("rate_limit");
    expect(rateRes.retryAfterSeconds).toBe(3600);

    const ambiguousRes = await publishToLinkedIn(item, true, SESSION_JWT);
    expect(ambiguousRes.ambiguous).toBe(true);
    expect(ambiguousRes.error).toContain("Timeout após envio");
  });

  it("HTTP não-OK com corpo não-JSON faz fallback seguro sem quebrar", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        text: async () => "Bad Gateway",
      } as unknown as Response),
    );

    const res = await publishToLinkedIn(item, true, SESSION_JWT);
    expect(res.success).toBe(false);
    expect(res.failureKind).toBeUndefined();
    expect(res.error).toContain("502");
    expect(res.error).toContain("Bad Gateway");
  });

  it("Fase 1: a chave da primeira tentativa é exactamente a de sempre (sem sufixo)", () => {
    // Guarda de compatibilidade: a idempotência histórica em produção foi
    // gravada sem sufixo. Se `attempt` por omissão passasse a 1, todas as chaves
    // mudavam de forma e a idempotência já registada deixava de ser encontrada.
    expect(deriveIdempotencyKey(item)).toBe(`item-${item.id}`);
    expect(deriveIdempotencyKey(item, "entry-a")).toBe("cal-entry-a");
    expect(deriveIdempotencyKey(item, "entry-a", 0)).toBe("cal-entry-a");
  });

  it("Fase 1: uma tentativa nova depois de um estado ambíguo usa uma chave nova", () => {
    // A decisão de repetir é humana, mas a chave tem de mudar: com a mesma chave
    // o servidor recusaria (bem) por já existir uma tentativa ambígua, e o
    // utilizador ficaria preso sem saída nenhuma.
    expect(deriveIdempotencyKey(item, "entry-a", 1)).toBe("cal-entry-a-r1");
    expect(deriveIdempotencyKey(item, "entry-a", 2)).toBe("cal-entry-a-r2");
    expect(deriveIdempotencyKey(item, "entry-a", 1)).not.toBe(deriveIdempotencyKey(item, "entry-a"));
  });

  it("Fase 1: `attempt` chega ao header Idempotency-Key do pedido", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(okResponse({ success: true, id: "li-1" }));
    vi.stubGlobal("fetch", fetchSpy);

    await publishToLinkedIn(item, true, SESSION_JWT, { calendarEntryId: "entry-a", attempt: 1 });

    const headers = (fetchSpy.mock.calls[0] as [string, RequestInit])[1]
      .headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBe("cal-entry-a-r1");
  });
});
