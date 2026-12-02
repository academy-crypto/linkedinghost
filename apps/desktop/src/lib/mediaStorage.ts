/**
 * Camada unificada de acesso a ficheiros de media (Cloudflare R2 + Supabase Storage legado).
 *
 * - Anexos R2: `workspaces/<workspaceId>/media/<uuid>-<ficheiro>` (ou URL público /media/public/...).
 * - Ficheiros legados/PDF Supabase Storage: `<workspaceId>/<mediaItemId>.<ext>` na bucket privada "media".
 *
 * Em modo demo (sem cloud configurada), todas as funções degradam honestamente sem gravar bytes
 * em localStorage.
 */
import type { MediaItem } from "@ghost/domain";
import { getSupabaseClient } from "./authService";
import {
  deleteR2MediaObject,
  extractR2StorageKey,
  isR2StorageKey,
  signR2MediaKeys,
} from "./r2MediaUpload";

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

/** Envia o ficheiro para o Supabase Storage. Devolve o caminho do objeto. Lança em falha. */
export async function uploadMediaFile(item: MediaItem, file: File): Promise<string> {
  const c = getSupabaseClient();
  if (!c) throw new Error("Sem ligação à cloud — em modo de demonstração o ficheiro não é guardado.");
  const path = mediaObjectPath(item);
  const { error } = await c.storage
    .from(MEDIA_BUCKET)
    .upload(path, file, { contentType: item.mime, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** Remove o objeto no provedor certo (R2 ou Supabase Storage). Devolve estado explícito. */
export async function deleteMediaFile(
  objectPath: string,
  workspaceId?: string,
  coverStorageKey?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const r2Key = extractR2StorageKey(objectPath);
  if (r2Key) {
    const inferredWs = workspaceId ?? r2Key.split("/")[1];
    if (!inferredWs) {
      return { ok: false, error: "Workspace inválido para remoção R2." };
    }
    return deleteR2MediaObject({
      workspaceId: inferredWs,
      key: r2Key,
      coverStorageKey,
    });
  }

  const c = getSupabaseClient();
  if (!c) return { ok: true };
  try {
    const { error } = await c.storage.from(MEDIA_BUCKET).remove([objectPath]);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Não foi possível eliminar o ficheiro.",
    };
  }
}

/**
 * Assina URLs temporários para preview (híbrido R2 + bucket privada Supabase).
 * Devolve Map caminho→URL; falhas individuais são omitidas.
 */
export async function signMediaPaths(
  objectPaths: string[],
  workspaceId?: string,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (objectPaths.length === 0) return out;

  const r2Inputs: Array<{ original: string; key: string }> = [];
  const supabasePaths: string[] = [];

  for (const raw of objectPaths) {
    if (!raw) continue;
    if (isR2StorageKey(raw)) {
      const key = extractR2StorageKey(raw);
      if (key) {
        r2Inputs.push({ original: raw, key });
      }
      if (/^https?:\/\//i.test(raw)) {
        // Caso já seja URL assinado/CDN e o sign falhe, mantém fallback visível se válido
        out.set(raw, raw);
      }
    } else {
      supabasePaths.push(raw);
    }
  }

  const jobs: Promise<void>[] = [];

  if (r2Inputs.length > 0) {
    const ws = workspaceId ?? r2Inputs[0]?.key.split("/")[1];
    if (ws) {
      jobs.push(
        signR2MediaKeys({
          workspaceId: ws,
          keys: r2Inputs.map((entry) => entry.key),
        }).then((signed) => {
          for (const entry of r2Inputs) {
            const url = signed[entry.key];
            if (url) out.set(entry.original, url);
          }
        }),
      );
    }
  }

  const c = getSupabaseClient();
  if (c && supabasePaths.length > 0) {
    jobs.push(
      c.storage
        .from(MEDIA_BUCKET)
        .createSignedUrls(supabasePaths, 600)
        .then(({ data, error }) => {
          if (error || !data) return;
          for (const entry of data) {
            if (entry.error || !entry.signedUrl || !entry.path) continue;
            out.set(entry.path, entry.signedUrl);
          }
        }),
    );
  }

  await Promise.allSettled(jobs);
  return out;
}
