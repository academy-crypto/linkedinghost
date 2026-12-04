import type { ContentItem } from "@ghost/domain";

/**
 * Serviço de publicação (T6.4.2 / RF-05) — fronteira server-side (PUB-01).
 *
 * O token LinkedIn NUNCA passa por aqui nem pelo bundle. Este módulo é um
 * cliente fino da Edge Function `linkedin-publish`, autorizada pelo JWT da
 * sessão Supabase (padrão idêntico a `aiBridge`). A função, server-side, lê o
 * token do Vault e contacta a API do LinkedIn.
 *
 * Sem `VITE_SUPABASE_URL` ou sem token de sessão → modo demo (não publica de
 * verdade; devolve `demo:true` para o chamador tratar como não-publicado).
 *
 * Fase 0.2 (plano de correção) — o contrato mudou e é mais estrito:
 *  - o cliente envia `contentItemId`, NÃO o corpo do post. O texto publicado vem
 *    da linha em BD, lida server-side sob RLS. O servidor deixou de aceitar
 *    texto que não conhece;
 *  - `authorUrn` deixou de ser enviado: o autor é resolvido server-side;
 *  - é obrigatório um `Idempotency-Key`. É ele que impede publicar o mesmo post
 *    duas vezes quando uma tentativa é repetida após timeout.
 */

export interface PublishResult {
  success: boolean;
  id?: string;
  error?: string;
  /** Em modo demo, o conteúdo que seria publicado (sem chamada à API). */
  preview?: string;
  /** true quando o modo demo está ativo (sem sessão/cloud). */
  demo?: boolean;
  /**
   * true quando o servidor não conseguiu confirmar se o post saiu (timeout do
   * LinkedIn). Nunca deve ser tratado como falha limpa: exige confirmação humana.
   */
  ambiguous?: boolean;
  /** true quando já há uma publicação em curso para a mesma chave. */
  inProgress?: boolean;
  /** true quando a resposta veio do registo de idempotência, sem nova chamada. */
  idempotent?: boolean;
  /**
   * Natureza da recusa do LinkedIn, quando houve uma.
   *
   * `reauth` — token expirado ou revogado; reconectar resolve.
   * `scope` — a autorização não cobre publicar; reconectar E aceitar a
   *   permissão resolve. Só "reconectar" não resolve, e dizê-lo punha o
   *   utilizador num ciclo.
   * `rate_limit` — limite diário da API; o post NÃO saiu, e esperar resolve.
   * `rejected` — o LinkedIn recusou o pedido. É problema nosso, não dele.
   */
  failureKind?: "reauth" | "scope" | "rate_limit" | "rejected";
  /** Segundos a esperar, quando o LinkedIn envia `Retry-After` num 429. */
  retryAfterSeconds?: number;
}

export interface PublishOptions {
  /**
   * Entrada do calendário que originou a publicação. Determina a chave de
   * idempotência (Fase 0.2) e é o alvo do claim (Fase 0.3).
   */
  calendarEntryId?: string;
  /**
   * Número da tentativa (Fase 1). 0 = primeira, e a chave fica igual à de
   * sempre. >0 acrescenta um sufixo à chave, porque a única razão legítima para
   * repetir é o utilizador ter confirmado no LinkedIn que a tentativa ambígua
   * anterior não saiu — e nesse caso a tentativa nova tem de ser um registo
   * novo, não uma reutilização da chave ambígua.
   */
  attempt?: number;
}

/** Resultado do claim de uma entrada do calendário (Fase 0.3). */
export interface CalendarClaimResult {
  /** Token do claim, ou null quando a entrada não era elegível. */
  claimId: string | null;
  /**
   * true quando não foi possível FALAR com o servidor (rede/cloud ausente).
   * Distinto de `claimId === null`, que significa "o servidor disse não":
   * um erro de rede e uma recusa são situações diferentes e não devem ser
   * tratadas da mesma maneira.
   */
  unavailable?: boolean;
}

/** Resultado do fecho de um claim (Fase 0.3). */
export interface FinishPublishResult {
  /** true quando a entrada foi fechada. false = o claim já não era nosso. */
  ok: boolean;
  unavailable?: boolean;
}

function supabaseUrl(): string | undefined {
  return import.meta.env?.VITE_SUPABASE_URL as string | undefined;
}

/**
 * Deriva uma chave de idempotência estável. Deliberadamente determinística (não
 * aleatória) para que um retry da mesma operação reutilize a chave — uma chave
 * aleatória por tentativa anularia o propósito do contrato.
 *
 * `attempt` existe por causa do estado `ambiguous` (Fase 1). O contrato é: uma
 * tentativa ambígua NUNCA é repetida com a mesma chave, porque repeti-la seria
 * republicar um post que pode já ter saído. Mas a decisão de repetir é HUMANA —
 * o utilizador confirma no LinkedIn que nada saiu. Nesse caso a tentativa
 * seguinte é um acontecimento novo e precisa de uma chave nova, senão o servidor
 * recusaria (correctamente) por já existir uma tentativa ambígua.
 *
 * A chave da primeira tentativa não tem sufixo, para continuar exactamente igual
 * à que já existe em produção e não invalidar idempotência histórica.
 */
export function deriveIdempotencyKey(
  item: ContentItem,
  calendarEntryId?: string,
  attempt = 0,
): string {
  const base = calendarEntryId ? `cal-${calendarEntryId}` : `item-${item.id}`;
  return attempt > 0 ? `${base}-r${attempt}` : base;
}

/**
 * Fase 0.3 — pede ao servidor o direito exclusivo de publicar uma entrada do
 * calendário. A decisão é 100% server-side (UPDATE condicional atómico em
 * `claim_due_calendar_entry`): este módulo não decide nada, só transporta o
 * pedido. É isso que faz o lock valer entre instâncias, e não apenas dentro de
 * uma.
 */
export async function claimCalendarEntry(
  entryId: string,
  accessToken?: string,
): Promise<CalendarClaimResult> {
  const url = supabaseUrl();
  const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !accessToken || !anonKey) {
    // Sem cloud não há lock de servidor. Não é "não podes publicar" — é "não há
    // servidor para perguntar"; quem chama decide (em demo nada é publicado).
    return { claimId: null, unavailable: true };
  }

  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/rpc/claim_due_calendar_entry`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // apikey identifica o projeto; Authorization identifica o utilizador.
        // Trocá-los faz o PostgREST rejeitar com 401 e o claim parecer uma recusa.
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ entry_id: entryId }),
    });
    if (!res.ok) return { claimId: null, unavailable: true };
    const data = (await res.json()) as string | null;
    return { claimId: typeof data === "string" && data.length > 0 ? data : null };
  } catch {
    return { claimId: null, unavailable: true };
  }
}

/**
 * Fase 0.3 — fecha o claim. `ok: false` com `unavailable: true` significa que
 * não conseguimos falar com o servidor: o claim fica ativo e expira pela janela
 * de staleness (10 minutos), que é o comportamento seguro — a entrada não é
 * republicada enquanto o claim não expirar.
 */
export async function finishCalendarPublish(
  entryId: string,
  claimId: string,
  success: boolean,
  error?: string | null,
  accessToken?: string,
): Promise<FinishPublishResult> {
  const url = supabaseUrl();
  const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !accessToken || !anonKey) {
    return { ok: false, unavailable: true };
  }

  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/rpc/finish_calendar_publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        entry_id: entryId,
        claim_id: claimId,
        p_success: success,
        p_error: error ?? null,
      }),
    });
    if (!res.ok) return { ok: false, unavailable: true };
    const data = (await res.json()) as boolean | null;
    // A função devolve boolean; um claim expirado devolve false.
    return { ok: data === true };
  } catch {
    return { ok: false, unavailable: true };
  }
}

/**
 * Publica um conteúdo no LinkedIn via Edge Function server-side.
 * @param accessToken — JWT da sessão Supabase (NÃO o token do LinkedIn). Ausente → demo.
 */
export async function publishToLinkedIn(
  item: ContentItem,
  confirmed: boolean,
  accessToken?: string,
  options: PublishOptions = {},
): Promise<PublishResult> {
  if (!confirmed) {
    return { success: false, error: "linkedin: publicação exige confirmação explícita (RF-05)" };
  }

  const url = supabaseUrl();
  if (!url || !accessToken) {
    return {
      success: true,
      demo: true,
      preview: item.body,
      id: `demo-${item.id}`,
      error: "Simulado em modo de demonstração (nada enviado à API).",
    };
  }

  const attempt = options.attempt ?? 0;
  const idempotencyKey = deriveIdempotencyKey(item, options.calendarEntryId, attempt);

  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/functions/v1/linkedin-publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        workspaceId: item.workspaceId,
        contentItemId: item.id,
        calendarEntryId: options.calendarEntryId,
        confirmed: true,
      }),
    });

    if (!res.ok) {
      const rawBody = await res.text().catch(() => "");
      interface ParsedErrorBody {
        error?: unknown;
        message?: unknown;
        ambiguous?: unknown;
        inProgress?: unknown;
        failureKind?: unknown;
        retryAfterSeconds?: unknown;
      }
      const parsed: ParsedErrorBody | null = (() => {
        if (!rawBody) return null;
        try {
          const candidate = JSON.parse(rawBody) as unknown;
          return candidate && typeof candidate === "object"
            ? (candidate as ParsedErrorBody)
            : null;
        } catch {
          return null;
        }
      })();

      const validFailureKinds = new Set<NonNullable<PublishResult["failureKind"]>>([
        "reauth",
        "scope",
        "rate_limit",
        "rejected",
      ]);
      const failureKind =
        typeof parsed?.failureKind === "string" &&
        validFailureKinds.has(parsed.failureKind as NonNullable<PublishResult["failureKind"]>)
          ? (parsed.failureKind as PublishResult["failureKind"])
          : undefined;

      const headerRetryAfter = Number(res.headers?.get?.("Retry-After") ?? "");
      const retryAfterSeconds =
        typeof parsed?.retryAfterSeconds === "number" && Number.isFinite(parsed.retryAfterSeconds)
          ? parsed.retryAfterSeconds
          : Number.isFinite(headerRetryAfter) && headerRetryAfter > 0
            ? headerRetryAfter
            : undefined;

      const parsedDetail =
        typeof parsed?.error === "string" && parsed.error.trim()
          ? parsed.error.trim()
          : typeof parsed?.message === "string" && parsed.message.trim()
            ? parsed.message.trim()
            : null;
      const readableError = parsedDetail
        ? `${parsedDetail} (${res.status})`
        : `linkedin-publish ${res.status}: ${rawBody || "sem corpo"}`;

      return {
        success: false,
        error: readableError,
        ...(parsed?.ambiguous === true ? { ambiguous: true } : {}),
        ...(parsed?.inProgress === true ? { inProgress: true } : {}),
        ...(failureKind ? { failureKind } : {}),
        ...(typeof retryAfterSeconds === "number" ? { retryAfterSeconds } : {}),
      };
    }

    const data = (await res.json()) as {
      success?: boolean;
      id?: string;
      error?: string;
      ambiguous?: boolean;
      inProgress?: boolean;
      idempotent?: boolean;
      failureKind?: "reauth" | "scope" | "rate_limit" | "rejected";
      retryAfterSeconds?: number;
    };
    if (data.success && data.id) {
      return { success: true, id: data.id, idempotent: data.idempotent };
    }
    return {
      success: false,
      error: data.error ?? "falha ao publicar no LinkedIn",
      ...(data.ambiguous ? { ambiguous: true } : {}),
      ...(data.inProgress ? { inProgress: true } : {}),
      ...(data.failureKind ? { failureKind: data.failureKind } : {}),
      ...(typeof data.retryAfterSeconds === "number"
        ? { retryAfterSeconds: data.retryAfterSeconds }
        : {}),
    };
  } catch (e) {
    return { success: false, error: (e as Error).message };
  }
}
