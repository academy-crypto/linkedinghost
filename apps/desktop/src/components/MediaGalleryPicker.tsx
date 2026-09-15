import { useEffect, useState } from "react";
import { Check, ImageIcon } from "lucide-react";
import { useAppStore } from "../lib/appState";
import Icon from "./Icon";
import type { MediaItem } from "@ghost/domain";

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
  const appState = useAppStore();
  const [library, setLibrary] = useState<MediaItem[]>([]);
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      appState.store.listMediaItems(workspaceId),
      appState.store.listPostMedia(postId),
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
  }, [workspaceId, postId]);

  const toggle = (id: string) => {
    const next = selected.includes(id)
      ? selected.filter((s) => s !== id)
      : [...selected, id];
    setSelected(next);
    void appState.store.setPostMedia(workspaceId, postId, next);
  };

  return (
    <div className="mt-3 border-t border-outline-variant/30 pt-3" data-testid="media-gallery-picker">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-on-surface">
          Galeria do post · {selected.length} selecionada(s)
        </span>
        <span className="text-[10px] text-on-surface-variant">ordem = ordem de seleção</span>
      </div>
      {library.length === 0 ? (
        <p className="text-xs text-on-surface-variant" role="status">
          Sem imagens na Media — carrega ficheiros na página Media primeiro.
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {library.map((m) => {
            const pos = selected.indexOf(m.id);
            const isSelected = pos >= 0;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => toggle(m.id)}
                aria-pressed={isSelected}
                aria-label={isSelected ? `Remover ${m.originalName} da galeria` : `Adicionar ${m.originalName} à galeria`}
                className={`relative flex flex-col items-center gap-1 border p-1.5 text-center transition-colors ${
                  isSelected
                    ? "border-primary bg-primary/10"
                    : "border-outline-variant bg-surface hover:bg-surface-container"
                }`}
              >
                {isSelected ? (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-white">
                    {pos + 1}
                  </span>
                ) : null}
                <span className="flex h-10 w-full items-center justify-center bg-surface-container">
                  {m.remoteUrl ? (
                    <Icon icon={Check} size={16} className="text-success" aria-label="carregado na cloud" />
                  ) : (
                    <Icon icon={ImageIcon} size={16} className="text-on-surface-variant" />
                  )}
                </span>
                <span className="w-full truncate text-[10px] text-on-surface-variant" title={m.originalName}>
                  {m.originalName}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
