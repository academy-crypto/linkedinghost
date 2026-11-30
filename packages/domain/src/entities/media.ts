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

export const MediaStorageProviderSchema = z.enum(["supabase", "r2"]);
export type MediaStorageProvider = z.infer<typeof MediaStorageProviderSchema>;

/**
 * Linha de junção post↔media — galeria/carrossel (decisão 15/09: um post
 * leva várias imagens, com ordem de apresentação). `position` é 0-based e a
 * ordem efetiva é gerida por `setPostMedia` (reescreve o conjunto).
 * Campos opcionais alinhados com `20260923000000_multichannel_publishing_foundation.sql`.
 */
export const PostMediaSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  postId: z.string().uuid(),
  mediaId: z.string().uuid(),
  position: z.number().int().nonnegative(),
  /** Índice do segmento em threads (0-based; default BD = 0). */
  segmentIndex: z.number().int().nonnegative().optional(),
  /** Texto alternativo para acessibilidade (limite BD <= 4086 caracteres). */
  altText: z.string().max(4086).nullable().optional(),
  /** Largura em pixels (> 0 quando preenchida). */
  width: z.number().int().positive().nullable().optional(),
  /** Altura em pixels (> 0 quando preenchida). */
  height: z.number().int().positive().nullable().optional(),
  /** Provedor de armazenamento (`supabase` ou `r2`). */
  storageProvider: MediaStorageProviderSchema.optional(),
  /** Chave do objeto no bucket/provedor externo (ex.: Cloudflare R2). */
  storageKey: z.string().max(1000).nullable().optional(),
  /** Chave da imagem de capa (para vídeos). */
  coverStorageKey: z.string().max(1000).nullable().optional(),
  /** Metadados de vídeo (duração, codec, etc. — alinhado com `video_meta_json`). */
  videoMetaJson: z.record(z.unknown()).nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type PostMedia = z.infer<typeof PostMediaSchema>;