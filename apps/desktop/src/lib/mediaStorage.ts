/**
 * Bloco 2 (MEDIA-01): acesso ao Supabase Storage — bucket privada "media".
 *
 * Convenção de caminho: `<workspaceId>/<mediaItemId>.<ext>` — o 1º segmento é
 * o escopo de RLS (políticas da migração 20260915160000). `MediaItem.remoteUrl`
 * guarda este CAMINHO (não um URL público); a visualização assina URLs
 * temporários (createSignedUrls) porque a bucket é privada.
 *
 * Modo demo (sem cloud configurada): todas as funções degradam honestamente —
 * upload lança erro claro, sign devolve mapa vazio. Bytes de ficheiro nunca
 * passam por localStorage/journal (MEDIA-02).
 */
import type { MediaItem } from "@ghost/domain";
import { getSupabaseClient } from "./authService";

export const MEDIA_BUCKET = "media";

const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

/** true quando existe cliente cloud real (não-demo). */
export function mediaCloudAvailable(): boolean {
  return getSupabaseClient() !== null;
}

export function mediaObjectPath(item: MediaItem): string {
  const ext = EXT_BY_MIME[item.mime] ?? "bin";
  return `${item.workspaceId}/${item.id}.${ext}`;
}

/** Envia o ficheiro para o Storage. Devolve o caminho do objeto. Lança em falha. */
export async function uploadMediaFile(item: MediaItem, file: File): Promise<string> {
  const c = getSupabaseClient();
  if (!c) throw new Error("Sem ligação cloud — em modo demo o ficheiro não é armazenado.");
  const path = mediaObjectPath(item);
  const { error } = await c.storage
    .from(MEDIA_BUCKET)
    .upload(path, file, { contentType: item.mime, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** Melhor-esforço: apagar o objeto quando o registo é removido. Nunca lança. */
export async function deleteMediaFile(objectPath: string): Promise<void> {
  const c = getSupabaseClient();
  if (!c) return;
  try {
    await c.storage.from(MEDIA_BUCKET).remove([objectPath]);
  } catch {
    /* órfão de storage: recolhido por rotina administrativa, não bloqueia o utilizador */
  }
}

/**
 * Assina URLs temporários para preview (bucket privada). Devolve Map
 * caminho→URL; falhas individuais são omitidas (a UI cai para ícone).
 */
export async function signMediaPaths(objectPaths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const c = getSupabaseClient();
  if (!c || objectPaths.length === 0) return out;
  const { data, error } = await c.storage
    .from(MEDIA_BUCKET)
    .createSignedUrls(objectPaths, 120);
  if (error || !data) return out;
  for (const entry of data) {
    if (entry.error || !entry.signedUrl || !entry.path) continue;
    out.set(entry.path, entry.signedUrl);
  }
  return out;
}
