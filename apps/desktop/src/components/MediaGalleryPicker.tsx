import { useEffect, useState } from "react";
import { Check, ImageIcon, Upload } from "lucide-react";
import { useAppStore } from "../lib/appState";
import { registerSessionResetHook } from "../lib/store";
import { mediaCloudAvailable, signMediaPaths } from "../lib/mediaStorage";
import Icon from "./Icon";
import type { MediaItem } from "@ghost/domain";

const MEDIA_ALT_STORAGE_PREFIX = "ghost.mediaAlt.";
const ALT_TEXT_MAX = 300;

function altStorageKey(workspaceId: string): string {
  return `${MEDIA_ALT_STORAGE_PREFIX}${workspaceId}`;
}

/** Lê mapa `{ [mediaId]: altText }` guardado localmente para o workspace (PRODUCT.md:92). */
export function readMediaAltTexts(workspaceId: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(altStorageKey(workspaceId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) out[k] = v.slice(0, ALT_TEXT_MAX);
    }
    return out;
  } catch {
    return {};
  }
}

/** Guarda ou limpa o texto alternativo (`altText`) de um item de média. */
export function setMediaAltText(workspaceId: string, mediaId: string, altText: string): Record<string, string> {
  const map = readMediaAltTexts(workspaceId);
  const trimmed = altText.trim().slice(0, ALT_TEXT_MAX);
  if (trimmed) map[mediaId] = trimmed;
  else delete map[mediaId];
  try {
    localStorage.setItem(altStorageKey(workspaceId), JSON.stringify(map));
  } catch {
    // storage indisponível
  }
  return map;
}

/** Remove o texto alternativo associado a um item de média apagado. */
export function removeMediaAltText(workspaceId: string, mediaId: string): Record<string, string> {
  return setMediaAltText(workspaceId, mediaId, "");
}

function clearAllMediaAltTexts(): void {
  try {
    if (typeof localStorage === "undefined") return;
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(MEDIA_ALT_STORAGE_PREFIX)) toRemove.push(k);
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch {
    // ignore storage errors
  }
}

registerSessionResetHook(clearAllMediaAltTexts);

/**
 * Galeria de imagens do post (Bloco 2 — decisão 15/09: um post leva várias
 * imagens, tipo carrossel). Selecionar/desselecionar reescreve as linhas de
 * junção post↔media via store.setPostMedia (outbox faz o resto).
 * Ordem de apresentação = ordem de seleção (position 0..n).
 */
export interface MediaGalleryPickerProps {
  workspaceId: string;
  postId: string;
}

export function MediaGalleryPicker({ workspaceId, postId }: MediaGalleryPickerProps) {
  const store = useAppStore((s) => s.store);
  const setPage = useAppStore((s) => s.setPage);
  const [library, setLibrary] = useState<MediaItem[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [altTexts, setAltTexts] = useState<Record<string, string>>(() => readMediaAltTexts(workspaceId));
  const [signedUrls, setSignedUrls] = useState<Map<string, string>>(new Map());
  const cloud = mediaCloudAvailable();

  useEffect(() => {
    setAltTexts(readMediaAltTexts(workspaceId));
  }, [workspaceId]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      store.listMediaItems(workspaceId),
      store.listPostMedia(postId),
    ]).then(([media, rows]) => {
      if (cancelled) return;
      setLibrary(media.filter((m) => m.mime.startsWith("image/")));
      setSelected(
        [...rows]
          .sort((a, b) => a.position - b.position)
          .map((r) => r.mediaId)
          .filter((id) => media.some((m) => m.id === id)),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, postId, store]);

  useEffect(() => {
    if (!cloud) return;
    const paths = [...new Set(library.map((m) => m.remoteUrl).filter((p): p is string => !!p))];
    if (paths.length === 0) {
      setSignedUrls(new Map());
      return;
    }
    let cancelled = false;
    signMediaPaths(paths, workspaceId).then((map) => {
      if (!cancelled) setSignedUrls(map);
    });
    return () => {
      cancelled = true;
    };
  }, [library, cloud, workspaceId]);

  const toggle = (id: string) => {
    const next = selected.includes(id)
      ? selected.filter((s) => s !== id)
      : [...selected, id];
    setSelected(next);
    void store.setPostMedia(workspaceId, postId, next);
  };

  const handleAltChange = (mediaId: string, value: string) => {
    const updated = setMediaAltText(workspaceId, mediaId, value);
    setAltTexts({ ...updated, [mediaId]: value });
  };

  const selectedItems = selected
    .map((id) => library.find((m) => m.id === id))
    .filter((m): m is MediaItem => !!m);

  return (
    <div className="mt-3 border-t border-outline-variant/30 pt-3" data-testid="media-gallery-picker">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <span className="text-xs font-medium text-on-surface">
          Galeria do post · {selected.length} selecionada(s)
        </span>
        <span className="text-xs text-on-surface-variant">ordem = ordem de seleção</span>
      </div>
      {library.length === 0 ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-outline-variant/60 bg-surface-container-low p-3"
          role="status"
        >
          <p className="text-xs text-on-surface-variant">
            Sem imagens na biblioteca Media.
          </p>
          <button
            type="button"
            onClick={() => setPage("media")}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-surface-container-high md:min-h-[28px]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Carregar imagens em Media</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {library.map((m) => {
              const pos = selected.indexOf(m.id);
              const isSelected = pos >= 0;
              const thumbUrl = m.remoteUrl ? signedUrls.get(m.remoteUrl) : undefined;
              const alt = altTexts[m.id]?.trim() || m.originalName;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggle(m.id)}
                  aria-pressed={isSelected}
                  aria-label={isSelected ? `Remover ${m.originalName} da galeria` : `Adicionar ${m.originalName} à galeria`}
                  className={`relative flex min-h-[44px] flex-col items-center gap-1.5 rounded-md border p-2 text-center transition-colors ${
                    isSelected
                      ? "border-primary bg-primary/10"
                      : "border-outline-variant bg-surface hover:bg-surface-container"
                  }`}
                >
                  {isSelected ? (
                    <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary font-mono text-xs font-bold text-primary-foreground">
                      {pos + 1}
                    </span>
                  ) : null}
                  <span className="flex h-12 w-full items-center justify-center overflow-hidden rounded-xs bg-surface-container">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={alt}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : m.remoteUrl ? (
                      <Icon icon={Check} size={16} className="text-success" aria-label="carregado na cloud" />
                    ) : (
                      <Icon icon={ImageIcon} size={16} className="text-on-surface-variant" />
                    )}
                  </span>
                  <span className="w-full truncate text-xs text-on-surface-variant" title={alt}>
                    {m.originalName}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedItems.length > 0 && (
            <div className="space-y-2 rounded-lg border border-outline-variant/50 bg-surface-container-low p-3">
              <span className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                Texto alternativo das imagens anexadas (acessibilidade)
              </span>
              {selectedItems.map((m, idx) => (
                <div key={m.id} className="space-y-1">
                  <label
                    htmlFor={`gallery-alt-${postId}-${m.id}`}
                    className="block truncate text-xs font-medium text-on-surface"
                  >
                    {idx + 1}. {m.originalName}
                  </label>
                  <input
                    id={`gallery-alt-${postId}-${m.id}`}
                    type="text"
                    maxLength={ALT_TEXT_MAX}
                    value={altTexts[m.id] ?? ""}
                    onChange={(e) => handleAltChange(m.id, e.target.value)}
                    placeholder="Descreve a imagem para leitores de ecrã (alt text)..."
                    className="w-full rounded-sm border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
