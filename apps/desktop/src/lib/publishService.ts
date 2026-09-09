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
 */

export interface PublishResult {
  success: boolean;
  id?: string;
  error?: string;
  /** Em modo demo, o conteúdo que seria publicado (sem chamada à API). */
  preview?: string;
  /** true quando o modo demo está ativo (sem sessão/cloud). */
  demo?: boolean;
}

function supabaseUrl(): string | undefined {
  return import.meta.env?.VITE_SUPABASE_URL as string | undefined;
}

/**
 * Publica um conteúdo no LinkedIn via Edge Function server-side.
 * @param accessToken — JWT da sessão Supabase (NÃO o token do LinkedIn). Ausente → demo.
 * @param authorUrn — URN do autor; omisso, resolvido server-side via /userinfo.
 */
export async function publishToLinkedIn(
  item: ContentItem,
  confirmed: boolean,
  accessToken?: string,
  authorUrn?: string,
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

  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/functions/v1/linkedin-publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ workspaceId: item.workspaceId, text: item.body, authorUrn }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "sem corpo");
      return { success: false, error: `linkedin-publish ${res.status}: ${body}` };
    }

    const data = (await res.json()) as { success?: boolean; id?: string; error?: string };
    if (data.success && data.id) {
      return { success: true, id: data.id };
    }
    return { success: false, error: data.error ?? "falha ao publicar no LinkedIn" };
  } catch (e) {
    return { success: false, error: (e as Error).message };
  }
}
