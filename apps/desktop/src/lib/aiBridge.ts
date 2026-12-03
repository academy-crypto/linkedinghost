import {
  AiGatewayRequestSchema,
  AiGatewayResponseSchema,
  CONCIERGE_FREE_MODELS,
} from "@ghost/ai-gateway";
import type { AiOperation } from "@ghost/domain";

export const CONCIERGE_MODEL_STORAGE_KEY = "ghost_concierge_preferred_model";
const VALID_PREFERRED_MODEL_IDS = new Set(CONCIERGE_FREE_MODELS.map((m) => m.id));

/**
 * Lê a preferência de modelo guardada pelo utilizador no Concierge para a aplicar
 * automaticamente em todos os módulos que chamam `generateWithAiBridge`.
 */
export function readStoredPreferredAiModel(workspaceId?: string | null): string | undefined {
  if (typeof localStorage === "undefined") return undefined;
  try {
    const keys = workspaceId
      ? [`${CONCIERGE_MODEL_STORAGE_KEY}_${workspaceId}`, CONCIERGE_MODEL_STORAGE_KEY]
      : [CONCIERGE_MODEL_STORAGE_KEY];
    for (const key of keys) {
      const candidate = localStorage.getItem(key)?.trim();
      if (candidate && VALID_PREFERRED_MODEL_IDS.has(candidate)) {
        return candidate;
      }
    }
  } catch {
    // Ignora falha de acesso ao localStorage
  }
  return undefined;
}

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
  /** Modelo preferencial opcional dentro da allowlist gratuita OpenRouter. */
  preferredModel?: string;
}

export type AiBridgeErrorCode =
  | "quota"
  | "unauthorized"
  | "forbidden"
  | "bad_request"
  /**
   * Fase 2: o servidor recusou o texto porque afirma números sem evidência
   * registada. Código próprio (e não `bad_request`) porque não é um pedido mal
   * formado: é o gate a funcionar, e o chamador tem de o apresentar como tal.
   */
  | "unsupported_evidence"
  | "server_error"
  | "network";

export type AiResult =
  /** Sem VITE_SUPABASE_URL ou sem token → o chamador usa o caminho offline. */
  | { status: "offline"; reason: "no_env" | "no_token" }
  /** Sucesso: texto gerado pela Edge Function. */
  | {
      status: "ok";
      text: string;
      runId: string;
      model?: string;
      resolvedModel?: string;
      provider?: string;
      fallbackUsed?: boolean;
      promptVersion: string;
      profileWarnings?: string[];
    }
  /**
   * Falha mapeada (quota, auth, rede, servidor...).
   * `unsupportedNumbers` só existe para `code: "unsupported_evidence"` e é o
   * que permite dizer ao utilizador QUAIS números recusar/registar.
   */
  | {
      status: "error";
      code: AiBridgeErrorCode;
      message: string;
      unsupportedNumbers?: string[];
    };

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

  const resolvedPreferredModel =
    input.preferredModel?.trim() || readStoredPreferredAiModel(input.workspaceId);

  const requestPayload = {
    workspaceId: input.workspaceId,
    operation: input.operation,
    variables: input.variables,
    ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
    ...(resolvedPreferredModel ? { preferredModel: resolvedPreferredModel } : {}),
  };

  // Validar com o schema partilhado (mesmo contrato da Edge Function).
  const parsed = AiGatewayRequestSchema.safeParse(requestPayload);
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
    return mapHttpError(resp.status, await readErrorBody(resp));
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
    model: response.data.model,
    ...(response.data.resolvedModel !== undefined
      ? { resolvedModel: response.data.resolvedModel }
      : {}),
    ...(response.data.provider !== undefined ? { provider: response.data.provider } : {}),
    ...(response.data.fallbackUsed !== undefined
      ? { fallbackUsed: response.data.fallbackUsed }
      : {}),
    promptVersion: response.data.promptVersion,
    profileWarnings: response.data.profileWarnings,
  };
}

/** Mapeia o status HTTP da Edge Function para um erro tipado. */
function mapHttpError(
  status: number,
  body: { message: string; unsupportedNumbers?: string[] },
): AiResult {
  if (status === 429) {
    return { status: "error", code: "quota", message: `ai-gateway: quota esgotada — ${body.message}` };
  }
  if (status === 401) {
    return { status: "error", code: "unauthorized", message: `ai-gateway: não autorizado — ${body.message}` };
  }
  if (status === 403) {
    return { status: "error", code: "forbidden", message: `ai-gateway: acesso negado — ${body.message}` };
  }
  // Fase 2: recusa do gate de evidência. Verificado antes do ramo genérico 4xx
  // porque o significado é diferente: não é um pedido inválido, é o servidor a
  // recusar um texto que afirma números sem fonte registada.
  if (status === 422 && body.unsupportedNumbers) {
    return {
      status: "error",
      code: "unsupported_evidence",
      message: body.message,
      unsupportedNumbers: body.unsupportedNumbers,
    };
  }
  if (status >= 400 && status < 500) {
    return { status: "error", code: "bad_request", message: `ai-gateway: pedido inválido (HTTP ${status}) — ${body.message}` };
  }
  return { status: "error", code: "server_error", message: `ai-gateway: erro do servidor (HTTP ${status}) — ${body.message}` };
}

/**
 * Lê o corpo de erro. Para além da mensagem, reconhece a recusa do gate de
 * evidência (`unsupported_evidence`), que traz a lista de números em falta —
 * sem ela, o cliente só podia dizer "recusado", sem dizer porquê.
 */
async function readErrorBody(
  resp: Response,
): Promise<{ message: string; unsupportedNumbers?: string[] }> {
  let body: unknown;
  try {
    body = await resp.json();
  } catch {
    return { message: "" };
  }
  const failure = body as { error?: unknown; code?: unknown; unsupportedNumbers?: unknown };
  const message = typeof failure?.error === "string" ? failure.error : String(failure?.error ?? "");
  if (failure?.code === "unsupported_evidence" && Array.isArray(failure.unsupportedNumbers)) {
    return {
      message,
      unsupportedNumbers: failure.unsupportedNumbers.filter(
        (n): n is string => typeof n === "string",
      ),
    };
  }
  return { message };
}
