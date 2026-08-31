import type { ContentItem } from "@ghost/domain";

/**
 * Badge de origem do rascunho (T6.1.5).
 * Mostra visivelmente se o conteúdo veio do gerador de IA ou foi escrito
 * manualmente, para o utilizador nunca confundir os dois tipos de rascunho.
 */
export function SourceBadge({ source }: { source: ContentItem["source"] }) {
  if (source === "ai_generated") {
    return (
      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800" role="status" aria-label="Gerado pelo motor de IA">
        ✨ Gerado por IA
      </span>
    );
  }
  if (source === "template_offline") {
    return (
      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800" role="status" aria-label="Gerado pelo motor offline determinístico">
        ⚙️ Gerado offline
      </span>
    );
  }
  return (
    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800" role="status" aria-label="Escrito manualmente">
      ✍️ Escrito à mão
    </span>
  );
}
