import { z } from "zod";

export const MediaKindSchema = z.enum(["avatar", "post_image", "comprovativo", "other"]);
export type MediaKind = z.infer<typeof MediaKindSchema>;

/**
 * Item de média (galeria de assets do workspace).
 * MEDIA-02 (15/09): `localPath` é um placeholder opaco local ("pending:<id>")
 * e NÃO sincroniza — nunca carregou/carrega bytes do ficheiro. O asset real
 * vive no Supabase Storage (bucket "media", caminho
 * `<workspaceId>/<itemId>.<ext>`) e `remoteUrl` guarda esse caminho de
 * objeto; a leitura é por signed URL (bucket privada).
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

/**
 * Linha de junção post↔media — galeria/carrossel (decisão 15/09: um post
 * leva várias imagens, com ordem de apresentação). `position` é 0-based e a
 * ordem efetiva é gerida por `setPostMedia` (reescreve o conjunto).
 */
export const PostMediaSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  postId: z.string().uuid(),
  mediaId: z.string().uuid(),
  position: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type PostMedia = z.infer<typeof PostMediaSchema>;