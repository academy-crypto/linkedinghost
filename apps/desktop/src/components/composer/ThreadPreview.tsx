import { useEffect, useState } from "react";
import type { PlatformId } from "@ghost/publishers";
import { flattenThreadBody, splitThreadSegments } from "@ghost/publishers";
import {
  PLATFORM_SPECS,
  countPlatformText,
  formatBytes,
  type ComposerMediaItem,
} from "./types";

interface ThreadPreviewProps {
  platform: PlatformId;
  text: string;
  authorName: string;
  authorSubtitle: string;
  authorAvatarUrl?: string | null;
  media: ComposerMediaItem[];
}

function initialsOf(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase() || value.slice(0, 2).toUpperCase() || "GP";
}

export function ThreadPreview({
  platform,
  text,
  authorName,
  authorSubtitle,
  authorAvatarUrl,
  media,
}: ThreadPreviewProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [authorAvatarUrl]);

  const showAvatar = Boolean(authorAvatarUrl && !avatarFailed);
  const spec = PLATFORM_SPECS[platform];
  const initials = initialsOf(authorName);

  if (!spec.supportsThreads) {
    const flattened = flattenThreadBody(text);
    const charCount = countPlatformText(platform, flattened);
    const foldIndex = 210;
    const hasFold = flattened.length > foldIndex;

    return (
      <div className="space-y-3" data-testid="thread-preview-linkedin">
        <div className="flex items-center justify-between text-xs text-on-surface-variant">
          <span>Simulação {spec.label}</span>
          <span
            className={`font-mono tabular-nums ${
              charCount > spec.maxChars ? "text-error font-semibold" : "text-outline"
            }`}
          >
            {charCount} / {spec.maxChars}
          </span>
        </div>

        <div className="rounded-md border border-outline-variant bg-surface p-4 space-y-3">
          <div className="flex items-center gap-2.5">
            {showAvatar ? (
              <img
                src={authorAvatarUrl!}
                alt={authorName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-9 w-9 shrink-0 rounded-full border border-outline-variant object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low font-serif text-xs font-semibold text-primary">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-on-surface">{authorName}</p>
              <p className="truncate text-xs text-on-surface-variant">{authorSubtitle}</p>
            </div>
          </div>

          {flattened ? (
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-on-surface">
              {flattened}
              {hasFold && (
                <p className="mt-2 text-xs text-on-surface-variant">
                  Corte típico de leitura antes de &ldquo;ver mais&rdquo; aos 210 caracteres.
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-outline">
              Escreve no editor à esquerda para pré-visualizar a publicação no LinkedIn.
            </p>
          )}

          {media.length > 0 && (
            <div className="border-t border-outline-variant pt-2.5 space-y-1.5">
              {media.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xs bg-surface-container-low px-2.5 py-1.5 text-xs"
                >
                  <span className="truncate text-on-surface">{m.name}</span>
                  <span className="font-mono text-xs tabular-nums text-outline">
                    {m.altText.trim() ? `alt: ${m.altText.trim()}` : formatBytes(m.size)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const segments = splitThreadSegments(text);
  const total = segments.length;

  return (
    <div className="space-y-3" data-testid={`thread-preview-${platform}`}>
      <div className="flex items-center justify-between text-xs text-on-surface-variant">
        <span>
          Pré-visualização {spec.label} · {total} {total === 1 ? "publicação" : "segmentos"}
        </span>
        <span className="font-mono text-xs tabular-nums text-outline">
          Limite {spec.maxChars}/segmento
        </span>
      </div>

      <div className="divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface">
        {segments.map((segment, index) => {
          const trimmed = segment.trim();
          const len = countPlatformText(platform, trimmed);
          const over = len > spec.maxChars;
          return (
            <article key={index} className="p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {showAvatar ? (
                    <img
                      src={authorAvatarUrl!}
                      alt={authorName}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="h-7 w-7 shrink-0 rounded-full border border-outline-variant object-cover"
                    />
                  ) : (
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low font-serif text-xs font-semibold text-primary">
                      {initials}
                    </div>
                  )}
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-on-surface">{authorName}</span>
                    <span className="ml-1.5 font-mono text-xs text-outline">
                      {spec.defaultHandle}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="rounded-xs bg-surface-container-low px-1.5 py-0.5 font-mono text-xs tabular-nums text-on-surface-variant">
                    {index + 1}/{total}
                  </span>
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      over ? "text-error font-semibold" : "text-outline"
                    }`}
                  >
                    {len}/{spec.maxChars}
                  </span>
                </div>
              </div>

              <p className="whitespace-pre-wrap text-sm leading-relaxed text-on-surface">
                {trimmed || (
                  <span className="text-outline">Segmento {index + 1} vazio.</span>
                )}
              </p>

              {index === 0 && media.length > 0 && (
                <div className="space-y-1 pt-1">
                  {media.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-xs bg-surface-container-low px-2 py-1 text-xs"
                    >
                      <span className="truncate text-on-surface-variant">{m.name}</span>
                      <span className="font-mono text-xs tabular-nums text-outline">
                        {m.altText.trim() ? `alt: ${m.altText.trim()}` : formatBytes(m.size)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
