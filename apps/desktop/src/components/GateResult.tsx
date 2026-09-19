import type { ContentGateResult } from "@ghost/domain";
import Icon from "./Icon";
import { estadoGate, rotuloGate } from "../lib/copy";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

/**
 * Mostra o resultado do gate editorial — usado em várias vistas.
 *
 * Auditoria 2026-09-18: as chaves técnicas (`three_acts`, `no_forbidden_cliches`)
 * e o estado em maiúsculas inglesas (`APPROVED`) eram mostrados em cru ao
 * utilizador. Passam pelo glossário em `lib/copy.ts`.
 */
export function GateResult({ gate }: { gate: ContentGateResult }) {
  const approved = gate.status === "approved";
  return (
    <div>
      <div
        className={`flex items-center gap-2 border-l-[3px] p-3 ${
          approved
            ? "border-l-secondary bg-surface-container text-on-surface"
            : "border-error bg-surface-container-high text-on-surface-variant"
        }`}
        role="status"
        aria-live="polite"
        aria-label={`Gate editorial: ${estadoGate(gate.status)}`}
      >
        <Icon icon={approved ? CheckCircle2 : AlertTriangle} className={approved ? "" : "text-error"} />
        <span className="font-mono text-xs uppercase tracking-widest">
          Gate editorial: {estadoGate(gate.status)}
        </span>
      </div>
      <ul className="mt-2 space-y-1">
        {gate.checks.map((check) => (
          <li
            key={check.key}
            className="flex items-start gap-2 border border-outline-variant bg-surface p-2 text-xs text-on-surface"
          >
            <Icon
              icon={check.passed ? CheckCircle2 : AlertTriangle}
              className={check.passed ? "mt-0.5 shrink-0 text-secondary" : "mt-0.5 shrink-0 text-[#e4c56a]"}
            />
            <span className="min-w-0">
              <span className="font-medium text-on-surface">{rotuloGate(check.key)}</span>
              <span className="ml-2 text-on-surface-variant">{check.message}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
