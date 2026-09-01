import { z } from "zod";

export const MediaKindSchema = z.enum(["avatar", "post_image", "comprovativo", "other"]);
export type MediaKind = z.infer<typeof MediaKindSchema>;

/**
 * Item de média (upload local).
 * O ficheiro é copiado para `dataDir/media/`; o `localPath` guarda o caminho
 * relativo (ex: `media/abc-123.png`). O `remoteUrl` é preenchido quando o
 * sync para Supabase Storage estiver ativo.
 */
export const MediaItemSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  kind: MediaKindSchema.default("other"),
  mime: z.string().max(100),
  /** Nome original do ficheiro (apenas para display). */
  originalName: z.string().max(300),
  /** Tamanho em bytes. */
  size: z.number().int().nonnegative(),
  /** Caminho relativo dentro de dataDir/media/. */
  localPath: z.string().min(1).max(500),
  /** URL remoto (Supabase Storage) — opcional, preenchido pelo sync. */
  remoteUrl: z.string().max(1000).nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type MediaItem = z.infer<typeof MediaItemSchema>;