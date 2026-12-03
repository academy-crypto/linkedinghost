import { afterEach, describe, expect, it, vi } from "vitest";
import { CONCIERGE_MODEL_STORAGE_KEY, generateWithAiBridge } from "./aiBridge";

/**
 * Bridge cliente → Edge Function ai-gateway (R5).
 *
 * O ambiente de teste NÃO tem credenciais de rede: todas as chamadas `fetch`
 * são simuladas com `vi.stubGlobal`. Nada sai para a rede.
 */

const SUPABASE_URL = "https://proj.supabase.co";
const TOKEN = "eyJhbGciOiJIUzI1NiJ9.fake-access-token";
const RUN_ID = "b7c0e6f1-3b5a-4c2e-9d1f-6a8e0f2c4b5a";

const request = {
  accessToken: TOKEN,
  workspaceId: "9f6e7d0a-3b5a-4c2e-9d1f-6a8e0f2c4b5a",
  operation: "generate_content" as const,
  variables: { topic: "Liderança", keywords: "equipa", story: "História", redaction: "—" },
  idempotencyKey: "gen-9f6e7d0a-3b5a-4c2e-9d1f-6a8e0f2c4b5a-Liderança-1700000000000",
};

/** Response fake mínimo compatível com `fetch` + `.ok` + `.json()`. */
function okResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as unknown as Response;
}

function errorResponse(status: number, body: unknown): Response {
  return {
    ok: false,
    status,
    json: async () => body,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("generateWithAiBridge (R5)", () => {
  it("(a) sem VITE_SUPABASE_URL devolve offline fallback sem chamar a rede", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const result = await generateWithAiBridge(request);

    expect(result.status).toBe("offline");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("(a2) sem access token devolve offline fallback sem chamar a rede", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const result = await generateWithAiBridge({ ...request, accessToken: "" });

    expect(result.status).toBe("offline");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("(b) com env + token chama o endpoint certo (URL, método, headers, body)", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(
      okResponse({ text: "Rascunho real.", runId: RUN_ID, promptVersion: "1.0.0" }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    await generateWithAiBridge(request);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];

    expect(url).toBe(`${SUPABASE_URL}/functions/v1/ai-gateway`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");

    const sentBody = JSON.parse(init.body as string);
    expect(sentBody).toEqual({
      workspaceId: request.workspaceId,
      operation: request.operation,
      variables: request.variables,
      idempotencyKey: request.idempotencyKey,
    });
  });

  it("(b2) envia preferredModel quando especificado e lê resolvedModel/provider da resposta", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(
      okResponse({
        text: "Rascunho OpenRouter.",
        runId: RUN_ID,
        model: "google/gemma-4-31b-it:free",
        resolvedModel: "google/gemma-4-31b-it:free",
        provider: "openrouter",
        fallbackUsed: false,
        promptVersion: "1.0.0",
      }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const result = await generateWithAiBridge({
      ...request,
      preferredModel: "google/gemma-4-31b-it:free",
    });

    const sentBody = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(sentBody.preferredModel).toBe("google/gemma-4-31b-it:free");
    expect(result).toMatchObject({
      status: "ok",
      resolvedModel: "google/gemma-4-31b-it:free",
      provider: "openrouter",
      fallbackUsed: false,
    });
  });

  it("(c) erro de quota (429) é mapeado para resultado tipado", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(errorResponse(429, { error: "quota esgotada ou não configurada" })),
    );

    const result = await generateWithAiBridge(request);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.code).toBe("quota");
      expect(result.message).toContain("quota");
    }
  });

  it("(c2) erro de autenticação (401) é mapeado para resultado tipado", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(errorResponse(401, { error: "token inválido" })));

    const result = await generateWithAiBridge(request);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.code).toBe("unauthorized");
    }
  });

  it("(d) sucesso devolve o resultado parseado com text/runId/promptVersion", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        okResponse({ text: "Rascunho gerado pela Edge Function.", runId: RUN_ID, promptVersion: "1.0.0" }),
      ),
    );

    const result = await generateWithAiBridge(request);

    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.text).toBe("Rascunho gerado pela Edge Function.");
      expect(result.runId).toBe(RUN_ID);
      expect(result.promptVersion).toBe("1.0.0");
    }
  });

  it("(d2) Fase 2: os avisos de perfil do servidor chegam ao chamador", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        okResponse({
          text: "Rascunho.",
          runId: RUN_ID,
          promptVersion: "1.1.0",
          profileWarnings: ["voice malformada na BD — usada a voz por omissão"],
        }),
      ),
    );

    const result = await generateWithAiBridge(request);

    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.promptVersion).toBe("1.1.0");
      expect(result.profileWarnings).toEqual([
        "voice malformada na BD — usada a voz por omissão",
      ]);
    }
  });

  it("(e) Fase 2: recusa por evidência (422) tem código próprio com os números em falta", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        errorResponse(422, {
          code: "unsupported_evidence",
          error:
            "Números sem evidência registada: 87. Regista cada número no banco de evidências (com fonte) ou tira-o do texto.",
          unsupportedNumbers: ["87"],
          runId: RUN_ID,
        }),
      ),
    );

    const result = await generateWithAiBridge(request);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      // NÃO pode ser `bad_request` nem `network`: o chamador tem de poder
      // distinguir "o servidor recusou o texto por uma razão acionável" de
      // "o servidor está indisponível". Sem esta distinção, o produto diria ao
      // utilizador que está avariado quando o gate está a protegê-lo.
      expect(result.code).toBe("unsupported_evidence");
      expect(result.code).not.toBe("bad_request");
      expect(result.unsupportedNumbers).toEqual(["87"]);
      expect(result.message).toContain("87");
    }
  });

  it("(e2) um 422 sem o contrato do gate continua a ser bad_request genérico", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(errorResponse(422, { error: "operação desconhecida" })),
    );

    const result = await generateWithAiBridge(request);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.code).toBe("bad_request");
      expect(result.unsupportedNumbers).toBeUndefined();
    }
  });

  it("(f) propaga automaticamente a preferência de modelo guardada em localStorage para todos os módulos", async () => {
    const key = `${CONCIERGE_MODEL_STORAGE_KEY}_${request.workspaceId}`;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (k === key ? "deepseek-v4.1-flash:free" : null),
    });
    vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
    const fetchSpy = vi.fn().mockResolvedValue(
      okResponse({ text: "Headline gerada.", runId: RUN_ID, promptVersion: "1.0.0" }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    await generateWithAiBridge({
      accessToken: TOKEN,
      workspaceId: request.workspaceId,
      operation: "generate_headline",
      variables: { niche: "Engenharia", keywords: "arquitetura", problem: "escala", result: "rapidez" },
    });

    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(sentBody.preferredModel).toBe("deepseek-v4.1-flash:free");
  });
});
