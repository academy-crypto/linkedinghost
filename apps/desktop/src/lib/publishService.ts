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
 * verdade; devolve `demo:true` para o scheduler tratar como não-publicado).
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
}

export interface PublishOptions {
  /**
   * Chave de idempotência. Omisso ⇒ derivada de forma determinística a partir
   * do par (contentItemId, calendarEntryId) — dois retries do mesmo agendamento
   * produzem a mesma chave e não duplicam a publicação.
   */
  idempotencyKey?: string;
  /** Entrada do calendário que originou a publicação, quando aplicável. */
  calendarEntryId?: string;
}

function supabaseUrl(): string | undefined {
  return import.meta.env?.VITE_SUPABASE_URL as string | undefined;
}

/**
 * Deriva uma chave de idempotência estável. Deliberadamente determinística (não
 * aleatória) para que um retry da mesma operação reutilize a chave — uma chave
 * aleatória por tentativa anularia o propósito do contrato.
 */
export function deriveIdempotencyKey(item: ContentItem, calendarEntryId?: string): string {
  return calendarEntryId ? `cal-${calendarEntryId}` : `item-${item.id}`;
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

  const idempotencyKey = options.idempotencyKey ?? deriveIdempotencyKey(item, options.calendarEntryId);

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
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "sem corpo");
      return { success: false, error: `linkedin-publish ${res.status}: ${body}` };
    }

    const data = (await res.json()) as {
      success?: boolean;
      id?: string;
      error?: string;
      ambiguous?: boolean;
      inProgress?: boolean;
      idempotent?: boolean;
    };
    if (data.success && data.id) {
      return { success: true, id: data.id, idempotent: data.idempotent };
    }
    return {
      success: false,
      error: data.error ?? "falha ao publicar no LinkedIn",
      ...(data.ambiguous ? { ambiguous: true } : {}),
      ...(data.inProgress ? { inProgress: true } : {}),
    };
  } catch (e) {
    return { success: false, error: (e as Error).message };
  }
}
