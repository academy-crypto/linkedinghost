import { useRef, useState } from "react";
import {
  mediaSizeProblem,
  validateImageUpload,
  validateVideoUpload,
  videoMixProblem,
  type PlatformId,
} from "@ghost/publishers";
import { AlertCircle, Film, ImagePlus, Trash2 } from "lucide-react";
import Icon from "../Icon";
import { PLATFORM_SPECS, formatBytes, type ComposerMediaItem } from "./types";

interface MediaAttachmentBarProps {
  items: ComposerMediaItem[];
  onChange: (items: ComposerMediaItem[]) => void;
  validationError: string | null;
}

export function computeMediaValidationError(
  items: ComposerMediaItem[],
  enabledPlatforms: PlatformId[],
): string | null {
  const videos = items.filter((item) => item.kind === "video").length;
  const images = items.filter((item) => item.kind === "image").length;
  const mixIssue = videoMixProblem(videos, images);
  if (mixIssue) {
    return videos > 1
      ? "Apenas 1 vídeo por publicação."
      : "Não é possível misturar vídeo e imagens na mesma publicação.";
  }

  for (const platform of enabledPlatforms) {
    const spec = PLATFORM_SPECS[platform];
    if (images > spec.maxImages) {
      return `${spec.label} aceita no máximo ${spec.maxImages} imagens por publicação.`;
    }
  }

  return mediaSizeProblem(enabledPlatforms, items);
}

export function MediaAttachmentBar({
  items,
  onChange,
  validationError,
}: MediaAttachmentBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadNotice(null);

    const next = [...items];
    for (const file of Array.from(fileList)) {
      const isVideo = file.type.startsWith("video/");
      let bytes: Uint8Array | undefined;
      try {
        const slice = file.slice(0, 32);
        if (typeof slice.arrayBuffer === "function") {
          bytes = new Uint8Array(await slice.arrayBuffer());
        }
      } catch {
        bytes = undefined;
      }

      const check = isVideo
        ? validateVideoUpload({ mime: file.type || "video/mp4", size: file.size, bytes })
        : validateImageUpload({ mime: file.type || "image/png", size: file.size, bytes });

      if (!check.ok) {
        setUploadNotice(`${file.name}: ${check.message}`);
        continue;
      }

      next.push({
        id: crypto.randomUUID(),
        name: file.name,
        mime: check.mime,
        size: file.size,
        altText: "",
        kind: isVideo ? "video" : "image",
      });
    }

    onChange(next);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleAltChange = (id: string, altText: string) => {
    onChange(items.map((item) => (item.id === id ? { ...item, altText } : item)));
  };

  const handleRemove = (id: string) => {
    setUploadNotice(null);
    onChange(items.filter((item) => item.id !== id));
  };

  const activeError = validationError ?? uploadNotice;

  return (
    <div className="space-y-3 border-t border-outline-variant pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4"
            aria-label="Selecionar ficheiros de media locais"
            onChange={(e) => void handleFilesSelected(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-sm border border-outline-variant bg-surface-container px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
          >
            <Icon icon={ImagePlus} size={14} />
            <span>Anexar media</span>
          </button>
          <span className="font-mono text-xs tabular-nums text-outline">
            {items.length} anexo(s)
          </span>
        </div>
        <span className="text-xs text-on-surface-variant">
          PNG, JPEG, WebP, GIF ou MP4 (validação por canal ativo)
        </span>
      </div>

      {activeError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-sm border border-error/40 bg-error/5 px-3 py-2 text-xs text-error"
        >
          <Icon icon={AlertCircle} size={14} className="mt-0.5 shrink-0" />
          <span>{activeError}</span>
        </div>
      )}

      {items.length > 0 && (
        <ul className="divide-y divide-outline-variant rounded-sm border border-outline-variant bg-surface-container-low">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2 min-w-0 sm:w-48">
                <Icon
                  icon={item.kind === "video" ? Film : ImagePlus}
                  size={15}
                  className="shrink-0 text-on-surface-variant"
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-on-surface" title={item.name}>
                    {item.name}
                  </p>
                  <p className="font-mono text-xs tabular-nums text-outline">
                    {formatBytes(item.size)}
                  </p>
                </div>
              </div>

              <div className="flex-1">
                <input
                  type="text"
                  value={item.altText}
                  onChange={(e) => handleAltChange(item.id, e.target.value)}
                  placeholder="Texto alternativo (altText) para acessibilidade..."
                  aria-label={`Texto alternativo para ${item.name}`}
                  className="w-full rounded-sm border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface focus:border-primary transition-colors"
                />
              </div>

              <button
                type="button"
                onClick={() => handleRemove(item.id)}
                aria-label={`Remover ${item.name}`}
                className="inline-flex items-center gap-1 self-end rounded-sm border border-outline-variant bg-surface px-2 py-1.5 text-xs text-on-surface-variant hover:text-error hover:border-error/40 sm:self-auto transition-colors"
              >
                <Icon icon={Trash2} size={13} />
                <span>Remover</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
