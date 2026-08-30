import { useEffect, useMemo, useState } from "react";
import { validateWriting, type WritingOutputType, type WritingViolation } from "@ghost/domain";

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
        <label className="block text-sm font-medium">{label}</label>
        <span
          role="status"
          aria-live="polite"
          className={`text-xs ${blockingCount > 0 ? "font-semibold text-red-600" : "text-emerald-600"}`}
        >
          {violations.length === 0
            ? "✓ Sem violações de escrita"
            : `${blockingCount} bloqueante(s) · ${violations.length - blockingCount} aviso(s)`}
        </span>
      </div>

      <textarea
        className="w-full rounded border p-2 text-sm whitespace-pre-wrap"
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
              className={`rounded px-2 py-1 text-xs ${
                v.blocking ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-800"
              }`}
            >
              <span className="font-medium">{v.blocking ? "⛔" : "⚠️"} {v.message}</span>
              <span className="ml-2 text-slate-500">“{snippetAround(text, v.position)}”</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
