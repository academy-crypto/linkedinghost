import { useState } from "react";
import type { ContentGateResult, VoiceConfig, WritingViolation } from "@ghost/domain";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp } from "lucide-react";
import Icon from "../Icon";
import { estadoGate, rotuloGate } from "../../lib/copy";

interface GateSidebarPanelProps {
  gate: ContentGateResult;
  writingViolations: WritingViolation[];
  voice?: VoiceConfig;
  text: string;
}

function snippetAround(text: string, position: number, radius = 20): string {
  const start = Math.max(0, position - radius);
  const end = Math.min(text.length, position + radius);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end)}${suffix}`;
}

export function GateSidebarPanel({
  gate,
  writingViolations,
  voice,
  text,
}: GateSidebarPanelProps) {
  const [showPassed, setShowPassed] = useState(false);

  const hasText = text.trim().length > 0;
  const blockingViolations = writingViolations.filter((v) => v.blocking);
  const approved = hasText && gate.status === "approved" && blockingViolations.length === 0;
  const failedChecks = gate.checks.filter((c) => !c.passed);
  const passedChecks = gate.checks.filter((c) => c.passed);

  return (
    <div className="space-y-4">
      <div
        role="status"
        aria-live="polite"
        className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs ${
          !hasText
            ? "border-outline-variant bg-surface-container-low text-on-surface-variant"
            : approved
              ? "border-success/30 bg-success/5 text-success"
              : "border-error/30 bg-error/5 text-error"
        }`}
      >
        <span className="inline-flex items-center gap-2 font-medium">
          <Icon icon={approved ? CheckCircle2 : AlertTriangle} size={15} />
          <span>
            {!hasText
              ? "Aguarda rascunho para validar"
              : `Gate editorial: ${estadoGate(approved ? "approved" : "rejected")}`}
          </span>
        </span>
        <span className="font-mono tabular-nums">
          {blockingViolations.length} bloqueio(s) escrita
        </span>
      </div>

      {voice && (
        <div className="space-y-1 rounded-lg bg-surface-container-low px-3 py-2.5 text-xs">
          <p className="font-medium text-on-surface">Voz configurada</p>
          <p className="text-on-surface-variant">
            Tom: <span className="text-on-surface">{voice.tone}</span> · Público:{" "}
            <span className="text-on-surface">{voice.audience}</span> · Idioma:{" "}
            <span className="font-mono text-on-surface">{voice.language}</span>
          </p>
        </div>
      )}

      {writingViolations.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold text-on-surface">Regras de escrita</h3>
          <ul className="divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface">
            {writingViolations.map((violation, idx) => (
              <li
                key={`${violation.position}-${idx}`}
                className="flex items-start justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-on-surface">{violation.message}</p>
                  {text && (
                    <p className="truncate font-mono text-xs text-on-surface-variant">
                      &ldquo;{snippetAround(text, violation.position)}&rdquo;
                    </p>
                  )}
                </div>
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-xs ${
                    violation.blocking
                      ? "border-error/30 bg-error/10 text-error"
                      : "border-warning/40 bg-warning/10 text-on-surface"
                  }`}
                >
                  {violation.blocking ? "Bloqueante" : "Aviso"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {failedChecks.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold text-on-surface">
            Critérios em falta ({failedChecks.length})
          </h3>
          <ul className="divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface">
            {failedChecks.map((check) => (
              <li key={check.key} className="flex items-start gap-2 px-3 py-2 text-xs">
                <Icon
                  icon={AlertTriangle}
                  size={14}
                  className={`mt-0.5 shrink-0 ${
                    check.blocking === false ? "text-warning" : "text-error"
                  }`}
                />
                <div className="min-w-0">
                  <p className="font-medium text-on-surface">{rotuloGate(check.key)}</p>
                  <p className="text-on-surface-variant">{check.message}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {passedChecks.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowPassed((v) => !v)}
            aria-expanded={showPassed}
            className="inline-flex min-h-[36px] w-full items-center justify-between rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 font-mono text-xs text-success transition-colors hover:bg-surface-container-high"
          >
            <span className="inline-flex items-center gap-1.5">
              <Icon icon={CheckCircle2} size={14} />
              <span>{passedChecks.length} critério(s) cumprido(s)</span>
            </span>
            <Icon icon={showPassed ? ChevronUp : ChevronDown} size={14} />
          </button>

          {showPassed && (
            <ul className="divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface">
              {passedChecks.map((check) => (
                <li key={check.key} className="flex items-start gap-2 px-3 py-2 text-xs">
                  <Icon icon={CheckCircle2} size={14} className="mt-0.5 shrink-0 text-success" />
                  <div className="min-w-0">
                    <p className="font-medium text-on-surface">{rotuloGate(check.key)}</p>
                    <p className="text-on-surface-variant">{check.message}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
