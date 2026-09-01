import { useEffect, useMemo, useState } from "react";
import { validateWriting, type WritingOutputType, type WritingViolation } from "@ghost/domain";
import Icon from "./Icon";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

/**
 * Editor de rascunho com validação de escrita em tempo real (RF-1.3).
 * Aplica `validateWriting` com debounce e sublinha o trecho problemático,
 * em vez de mostrar apenas um aviso genérico.
 */
export interface DraftEditorProps {
  /** Texto inicial do rascunho. */
  initialText: string;
  /** Tipo de output — determina as regras de escrita aplicadas (RF-1.1). */
  outputType?: WritingOutputType;
  /** Callback chamado quando o texto muda (com o texto limpo de marcações). */
  onChange?: (text: string) => void;
  /** Label do campo (acessibilidade). */
  label?: string;
  /** Desativa a edição (visualização apenas). */
  readOnly?: boolean;
}

/** Recorta o trecho em volta da posição para visualização. */
function snippetAround(text: string, position: number, radius = 24): string {
  const start = Math.max(0, position - radius);
  const end = Math.min(text.length, position + radius);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end)}${suffix}`;
}

export function DraftEditor({
  initialText,
  outputType = "post",
  onChange,
  label = "Rascunho",
  readOnly = false,
}: DraftEditorProps) {
  const [text, setText] = useState(initialText);
  const [violations, setViolations] = useState<WritingViolation[]>([]);

  // Validação com debounce (RF-1.3): só depois de 300ms sem escrita.
  useEffect(() => {
    const timer = setTimeout(() => {
      setViolations(validateWriting(text, outputType));
    }, 300);
    return () => clearTimeout(timer);
  }, [text, outputType]);

  const blockingCount = useMemo(
    () => violations.filter((v) => v.blocking).length,
    [violations],
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-sm font-medium text-on-surface">{label}</label>
        <span
          role="status"
          aria-live="polite"
          className={`flex items-center gap-1.5 text-xs ${
            blockingCount > 0 ? "text-[#e4c56a]" : "text-secondary"
          }`}
        >
          <Icon icon={blockingCount > 0 ? AlertTriangle : CheckCircle2} />
          {violations.length === 0
            ? "Sem violações de escrita"
            : `${blockingCount} bloqueante(s) · ${violations.length - blockingCount} aviso(s)`}
        </span>
      </div>

      <textarea
        className="w-full border border-outline-variant bg-surface p-2 text-sm text-on-surface whitespace-pre-wrap"
        rows={10}
        value={text}
        readOnly={readOnly}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value);
          onChange?.(e.target.value);
        }}
      />

      {violations.length > 0 && (
        <ul className="space-y-1">
          {violations.map((v, i) => (
            <li
              key={`${v.position}-${i}`}
              className={`flex items-start gap-2 border-l-[3px] px-2 py-1 text-xs ${
                v.blocking
                  ? "border-error bg-surface-container-high text-on-surface-variant"
                  : "border-secondary bg-surface-container-low text-on-surface-variant"
              }`}
            >
              <Icon
                icon={AlertTriangle}
                className={`mt-0.5 shrink-0 ${v.blocking ? "text-error" : "text-secondary"}`}
              />
              <span className="min-w-0">
                <span className="font-medium">{v.message}</span>
                <span className="ml-2 text-on-surface-variant">“{snippetAround(text, v.position)}”</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
