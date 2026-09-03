import type { ContentItem } from "@ghost/domain";
import Icon from "./Icon";
import { Cpu, PenLine, Sparkles } from "lucide-react";

/**
 * Badge de origem do rascunho (T6.1.5).
 * Mostra visivelmente se o conteúdo veio do gerador offline (Fase 1) ou do
 * ai-gateway real (T6.4.1), para o utilizador nunca confundir os dois tipos
 * de rascunho. Depende de T6.1.4 (source: "template_offline").
 */
export function SourceBadge({ source }: { source: ContentItem["source"] }) {
  if (source === "ai_generated") {
    return (
      <span
        className="inline-flex items-center gap-1.5 bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"
        role="status"
        aria-label="Gerado pelo motor de IA"
      >
        <Icon icon={Sparkles} /> Gerado por IA
      </span>
    );
  }
  if (source === "template_offline") {
    return (
      <span
        className="inline-flex items-center gap-1.5 bg-surface-variant px-2 py-0.5 text-xs font-medium text-on-surface-variant"
        role="status"
        aria-label="Gerado pelo motor offline"
      >
        <Icon icon={Cpu} /> Gerado offline
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground"
      role="status"
      aria-label="Escrito manualmente"
    >
      <Icon icon={PenLine} /> Escrito à mão
    </span>
  );
}
