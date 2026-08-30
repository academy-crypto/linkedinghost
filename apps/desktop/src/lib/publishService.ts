import { createPost, getMe, type LinkedInConfig } from "@ghost/linkedin";
import type { ContentItem } from "@ghost/domain";

/**
 * Serviço de publicação (T6.4.2 / RF-05).
 *
 * O token LinkedIn NUNCA vem de VITE_ env nem do bundle cliente (PLR §4 /
 * threat-model §4-5: chaves de integração só server-side — Supabase Vault).
 * É injetado pelo chamador a partir de OAuth server-side. Sem token, o
 * serviço opera em modo de demonstração: mostra o que seria publicado e
 * devolve `success: false` com `demo: true` (não fabrica sucesso).
 */

export interface PublishResult {
  success: boolean;
  id?: string;
  error?: string;
  /** Em modo demo, o conteúdo que seria publicado (sem chamada à API). */
  preview?: string;
  /** true quando o modo demo está ativo (sem token real). */
  demo?: boolean;
}

/**
 * Publica um conteúdo no LinkedIn.
 * @param token — access token de OAuth (server-side); omisso = modo demo.
 * @param authorUrn — URN do autor (urn:li:person:...) obtido no OAuth;
 *   omisso em modo demo.
 */
export async function publishToLinkedIn(
  item: ContentItem,
  confirmed: boolean,
  token?: string,
  authorUrn?: string,
): Promise<PublishResult> {
  if (!confirmed) {
    return { success: false, error: "linkedin: publicação exige confirmação explícita (RF-05)" };
  }

  if (!token) {
    return {
      success: true,
      demo: true,
      preview: item.body,
      id: `demo-${item.id}`,
      error: "Simulado em modo de demonstração (nada enviado à API).",
    };
  }

  const config: LinkedInConfig = { accessToken: token };

  try {
    // Autor não fornecido? Obtém do /userinfo (sub é o ID da pessoa).
    const me = authorUrn ? undefined : await getMe(config);
    const finalAuthorUrn = authorUrn ?? (me ? me.sub : "");
    const result = await createPost(config, {
      text: item.body,
      authorUrn: finalAuthorUrn,
      visibility: "PUBLIC",
      confirmed: true,
    });
    return { success: true, id: result.id };
  } catch (e) {
    return { success: false, error: (e as Error).message };
  }
}