import { createPost, getMe, type LinkedInConfig } from "@ghost/linkedin";
import type { ContentItem } from "@ghost/domain";

/**
 * Serviço de publicação (T6.4.2 / RF-05).
 *
 * Obtém o token LinkedIn do ambiente (VITE_LINKEDIN_ACCESS_TOKEN) ou do
 * `SessionUser.accessToken` (futuro OAuth). Sem token, publica em modo demo:
 * mostra o que seria publicado.
 */

function linkedinConfig(): LinkedInConfig | null {
  const accessToken = import.meta.env?.VITE_LINKEDIN_ACCESS_TOKEN as string | undefined;
  if (accessToken) return { accessToken };
  return null;
}

export interface PublishResult {
  success: boolean;
  id?: string;
  error?: string;
  /** Em modo demo, o conteúdo que seria publicado. */
  preview?: string;
}

/**
 * Publica um conteúdo no LinkedIn.
 * Em modo demo (sem token), devolve um preview com `success: true`.
 * Com token, chama a API real com `confirmed: true` (RF-05).
 */
export async function publishToLinkedIn(
  item: ContentItem,
  confirmed: boolean,
): Promise<PublishResult> {
  if (!confirmed) {
    return { success: false, error: "linkedin: publicação exige confirmação explícita (RF-05)" };
  }

  const config = linkedinConfig();
  if (!config) {
    // Modo demo: simular publicação.
    return {
      success: true,
      preview: item.body,
      id: crypto.randomUUID(),
    };
  }

  try {
    // Obter o URN do autor.
    const me = await getMe(config);
    const authorUrn = me.sub;

    const result = await createPost(config, {
      text: item.body,
      authorUrn,
      visibility: "PUBLIC",
      confirmed: true,
    });
    return { success: true, id: result.id };
  } catch (e) {
    return { success: false, error: (e as Error).message };
  }
}

/**
 * Verifica se o LinkedIn está configurado (token disponível).
 */
export function isLinkedInConfigured(): boolean {
  return Boolean(import.meta.env?.VITE_LINKEDIN_ACCESS_TOKEN as string | undefined);
}