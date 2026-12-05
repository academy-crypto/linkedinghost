import type { PersonaType, WeeklyMomentumResult } from "@ghost/domain";
import { BookOpen, CheckCircle2, Flame, Layers, MessageSquare, PenLine } from "lucide-react";
import { useAppStore, type Page } from "../lib/appState";

interface WeeklyMomentumRingProps {
  momentum: WeeklyMomentumResult;
  compact?: boolean;
  persona?: PersonaType;
  onNavigate?: (page: Page) => void;
}

export default function WeeklyMomentumRing({
  momentum,
  compact = false,
  persona,
  onNavigate,
}: WeeklyMomentumRingProps) {
  const storePersona = useAppStore((s) => s.workspace?.persona);
  const resolvedPersona = persona ?? storePersona ?? "P2";
  const isBulkPersona = resolvedPersona === "P4" || resolvedPersona === "P5";

  const size = compact ? 64 : 84;
  const radius = compact ? 25 : 34;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (circumference * momentum.progressPercent) / 100;

  const openConciergePackage = () => {
    useAppStore.getState().setConciergeTargetTab("package");
    onNavigate?.("concierge");
  };

  return (
    <div
      data-testid="weekly-momentum-ring"
      className={`rounded-md border bg-surface-container p-4 ${
        momentum.goalMet ? "border-success/35 bg-success/10" : "border-outline-variant"
      }`}
    >
      <div className="flex items-center gap-4">
        <div
          className="relative flex shrink-0 items-center justify-center"
          style={{ width: size, height: size }}
        >
          <svg
            className="h-full w-full -rotate-90 transform"
            viewBox={`0 0 ${size} ${size}`}
            aria-hidden="true"
          >
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="transparent"
              stroke="currentColor"
              strokeWidth={compact ? 6 : 7}
              className="text-surface-container-highest"
            />
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="transparent"
              stroke="currentColor"
              strokeWidth={compact ? 6 : 7}
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              className={`transition-all duration-500 ease-out motion-reduce:transition-none ${
                momentum.goalMet ? "text-success" : "text-primary"
              }`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-mono text-sm font-bold tabular-nums text-on-surface">
              {momentum.actionsCount}/{momentum.goal}
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-serif text-base font-medium text-on-surface">
              {momentum.goalMet ? (
                <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
              ) : (
                <Flame className="h-4 w-4 text-primary" aria-hidden="true" />
              )}
              <span>Momentum Semanal</span>
            </span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${
                momentum.goalMet
                  ? "bg-success/15 text-success"
                  : "bg-surface-container-low text-on-surface-variant"
              }`}
            >
              {momentum.goalMet ? "Meta semanal cumprida" : `${momentum.progressPercent}%`}
            </span>
          </div>

          <p className="text-xs text-on-surface-variant leading-relaxed">
            {momentum.goalMet
              ? "Ritmo leve mantido esta semana com ações rápidas — sem pressão de volume."
              : "Qualquer micro-ação de 30s conta: 1 comentário registado, 1 história ou 1 rascunho."}
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-0.5 font-mono text-xs tabular-nums text-on-surface-variant">
            <span>Rede: {momentum.breakdown.networking}</span>
            <span>·</span>
            <span>Histórias: {momentum.breakdown.stories}</span>
            <span>·</span>
            <span>Editorial: {momentum.breakdown.editorial}</span>
          </div>

          {onNavigate && compact && (
            <div className="pt-1.5">
              {isBulkPersona ? (
                <button
                  type="button"
                  onClick={openConciergePackage}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-on-surface transition-colors hover:border-primary/40"
                >
                  <Layers className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Rever lote Concierge</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate("network")}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-on-surface transition-colors hover:border-primary/40"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Registar comentário</span>
                </button>
              )}
            </div>
          )}

          {onNavigate && !compact && (
            <div className="flex flex-wrap gap-2 pt-1.5">
              <button
                type="button"
                onClick={() => onNavigate("network")}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-on-surface transition-colors hover:border-primary/40"
              >
                <MessageSquare className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Registar comentário</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate("stories")}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-on-surface transition-colors hover:border-primary/40"
              >
                <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Guardar história</span>
              </button>
              {isBulkPersona ? (
                <button
                  type="button"
                  onClick={openConciergePackage}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-on-surface transition-colors hover:border-primary/40"
                >
                  <Layers className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Rever lote no Concierge</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate("architect")}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-on-surface transition-colors hover:border-primary/40"
                >
                  <PenLine className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Escrever no Arquiteto</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
