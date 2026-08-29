import type { ContentGateResult } from "@ghost/domain";

/** Mostra o resultado do gate de validação (7 checks) — usado em várias vistas. */
export function GateResult({ gate }: { gate: ContentGateResult }) {
  return (
    <div>
      <div
        className={`rounded-lg border p-3 text-sm font-medium ${
          gate.status === "approved"
            ? "border-emerald-300 bg-emerald-50 text-emerald-900"
            : "border-red-300 bg-red-50 text-red-900"
        }`}
        role="status"
        aria-live="polite"
        aria-label={`Gate: ${gate.status.toUpperCase()}`}
      >
        Gate: {gate.status.toUpperCase()} · v{gate.gateVersion}
      </div>
      <ul className="mt-2 space-y-1">
        {gate.checks.map((check) => (
          <li
            key={check.key}
            className={`flex items-start gap-2 rounded border p-2 text-xs ${
              check.passed ? "border-emerald-200 bg-white" : "border-red-200 bg-white"
            }`}
          >
            <span className={`font-bold ${check.passed ? "text-emerald-600" : "text-red-600"}`} aria-hidden="true">
              {check.passed ? "✓" : "✗"}
            </span>
            <span className="min-w-0">
              <span className="font-medium text-slate-800">{check.key}</span>
              <span className="ml-2 text-slate-500">{check.message}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
