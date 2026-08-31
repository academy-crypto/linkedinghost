import { AiGatewayRequestSchema, AiGatewayResponseSchema } from "@ghost/ai-gateway";
import type { AiOperation } from "@ghost/domain";

/**
 * Bridge cliente → Edge Function ai-gateway (R5).
 *
 * Chama a Edge Function Supabase `ai-gateway` (POST /functions/v1/ai-gateway)
 * com o JWT da sessão para gerar IA REAL — em vez de MockProvider local.
 *
 * Segurança (PLR §4):
 * - NENHUM segredo vai para o bundle: só se usa o `accessToken` da sessão do
 *   utilizador autenticado (Supabase Auth). A chave do provedor de IA vive
 *   exclusivamente server-side (Vault/env da Edge Function).
 * - Nunca se fabrica um token: sem `VITE_SUPABASE_URL` ou sem access token,
 *   devolve "offline" para o chamador cair no motor determinístico.
 *
 * Resultado tipado (nunca atira): o chamador decide o que fazer (fallback
 * offline para "offline"/"error"; usar o texto para "ok").
 */

export interface AiBridgeInput {
  /** JWT da sessão Supabase (user.accessToken — RF-01). */
  accessToken: string;
  workspaceId: string;
  operation: AiOperation;
  variables: Record<string, string>;
  idempotencyKey?: string;
}

export type AiBridgeErrorCode =
  | "quota"
  | "unauthorized"
  | "forbidden"
  | "bad_request"
  | "server_error"
  | "network";

export type AiResult =
  /** Sem VITE_SUPABASE_URL ou sem token → o chamador usa o caminho offline. */
  | { status: "offline"; reason: "no_env" | "no_token" }
  /** Sucesso: texto gerado pela Edge Function. */
  | { status: "ok"; text: string; runId: string; promptVersion: string }
  /** Falha mapeada (quota, auth, rede, servidor...). */
  | { status: "error"; code: AiBridgeErrorCode; message: string };

function supabaseUrl(): string | undefined {
  return import.meta.env?.VITE_SUPABASE_URL as string | undefined;
}

/**
 * Gera via Edge Function `ai-gateway`.
 * - Sem `VITE_SUPABASE_URL` → `{ status: "offline", reason: "no_env" }`.
 * - Sem access token → `{ status: "offline", reason: "no_token" }`.
 * - HTTP não-OK → erro tipado (quota 429, 401, 403, 4xx, 5xx).
 * - 200 → resultado parseado com o schema partilhado.
 */
export async function generateWithAiBridge(input: AiBridgeInput): Promise<AiResult> {
  const url = supabaseUrl();
  if (!url) return { status: "offline", reason: "no_env" };
  if (!input.accessToken) return { status: "offline", reason: "no_token" };

  // Validar com o schema partilhado (mesmo contrato da Edge Function).
  const parsed = AiGatewayRequestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      code: "bad_request",
      message: `ai-gateway: pedido inválido — ${parsed.error.issues.map((i) => i.message).join("; ")}`,
    };
  }

  let resp: Response;
  try {
    resp = await fetch(`${url.replace(/\/+$/, "")}/functions/v1/ai-gateway`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.accessToken}`,
      },
      body: JSON.stringify(parsed.data),
    });
  } catch (err) {
    return {
      status: "error",
      code: "network",
      message: `ai-gateway: falha de rede — ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!resp.ok) {
    return mapHttpError(resp.status, await readErrorMessage(resp));
  }

  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return { status: "error", code: "server_error", message: "ai-gateway: resposta não-JSON" };
  }

  const response = AiGatewayResponseSchema.safeParse(body);
  if (!response.success) {
    return {
      status: "error",
      code: "server_error",
      message: "ai-gateway: resposta fora do contrato",
    };
  }

  return {
    status: "ok",
    text: response.data.text,
    runId: response.data.runId,
    promptVersion: response.data.promptVersion,
  };
}

/** Mapeia o status HTTP da Edge Function para um erro tipado. */
function mapHttpError(status: number, message: string): AiResult {
  if (status === 429) {
    return { status: "error", code: "quota", message: `ai-gateway: quota esgotada — ${message}` };
  }
  if (status === 401) {
    return { status: "error", code: "unauthorized", message: `ai-gateway: não autorizado — ${message}` };
  }
  if (status === 403) {
    return { status: "error", code: "forbidden", message: `ai-gateway: acesso negado — ${message}` };
  }
  if (status >= 400 && status < 500) {
    return { status: "error", code: "bad_request", message: `ai-gateway: pedido inválido (HTTP ${status}) — ${message}` };
  }
  return { status: "error", code: "server_error", message: `ai-gateway: erro do servidor (HTTP ${status}) — ${message}` };
}

async function readErrorMessage(resp: Response): Promise<string> {
  try {
    const body = (await resp.json()) as { error?: unknown };
    return typeof body?.error === "string" ? body.error : String(body?.error ?? "");
  } catch {
    return "";
  }
}
