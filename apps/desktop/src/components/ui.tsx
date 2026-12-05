import { type ReactNode } from "react";

/**
 * Primitivas de UI partilhadas (Editorial Instrument — ver docs/DESIGN.md).
 * Componentes locais com Tailwind e tokens semânticos consistentes em toda a app:
 * Light Editorial por defeito + Dark Studio (.dark), raios contidos e hairlines de 1px.
 */

// ─── Variants de marca (Editorial Instrument) ─────────────────────────────
export const BRAND = {
  primary: "bg-primary text-primary-foreground hover:bg-primary-active transition-colors",
  cta: "bg-secondary text-secondary-foreground hover:bg-secondary/90 font-medium transition-colors",
  outline: "border border-outline-variant text-on-surface hover:bg-surface-container-high hover:border-outline transition-colors",
  ghost: "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors",
  danger: "bg-error/15 text-error border border-error/30 hover:bg-error/25 transition-colors",
} as const;

// ─── Card ───────────────────────────────────────────────────────────────
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-md border border-outline-variant/80 bg-surface-container p-5 transition-colors hover:border-outline-variant ${className}`}>
      {children}
    </div>
  );
}

export function CardHeader({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <h2 className={`mb-3.5 font-serif text-lg font-semibold text-on-surface tracking-tight ${className}`}>{children}</h2>;
}

// ─── Button ─────────────────────────────────────────────────────────────
interface ButtonProps {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: keyof typeof BRAND;
  size?: "sm" | "md" | "lg";
  className?: string;
  "aria-label"?: string;
  "data-testid"?: string;
  type?: "button" | "submit";
}

export function Button({
  children, onClick, disabled, variant = "primary", size = "sm", className = "", "aria-label": ariaLabel, "data-testid": testId, type = "button",
}: ButtonProps) {
  const sizeClass = size === "lg" ? "px-4 py-2.5 text-sm rounded-md" : size === "sm" ? "px-3 py-1.5 text-xs rounded-sm" : "px-3.5 py-2 text-sm rounded-md";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      data-testid={testId}
      aria-disabled={disabled}
      className={`${sizeClass} font-medium ${BRAND[variant]} disabled:opacity-50 disabled:shadow-none active:scale-[0.98] ${className}`}
    >
      {children}
    </button>
  );
}

// ─── EmptyState ─────────────────────────────────────────────────────────
export function EmptyState({
  message = "Nada ainda.",
  icon,
}: { message?: string; icon?: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm text-on-surface-variant" role="status">
      {icon !== undefined && <span aria-hidden="true">{icon}</span>}
      {message}
    </p>
  );
}

// ─── StatusBadge ────────────────────────────────────────────────────────
interface StatusBadgeProps {
  status: string;
  label?: string;
  /** Mapa de status → cor Tailwind */
  colorMap: Record<string, string>;
  "aria-label"?: string;
}

export function StatusBadge({ status, label, colorMap, "aria-label": ariaLabel }: StatusBadgeProps) {
  const color = colorMap[status] ?? "bg-surface-container-high text-on-surface-variant";
  return (
    <span className={`rounded-md px-2.5 py-0.5 text-xs font-medium border border-transparent ${color}`} role="status" aria-label={ariaLabel ?? `${label ?? status}: ${status}`}>
      {label ?? status}
    </span>
  );
}

// ─── LoadingState ───────────────────────────────────────────────────────
export function LoadingState({ message = "A carregar..." }: { message?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-on-surface-variant" role="status" aria-busy="true">
      <span
        className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-outline-variant border-t-primary"
        aria-hidden="true"
      />
      {message}
    </p>
  );
}

// ─── PageHeader ─────────────────────────────────────────────────────────
export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-serif text-2xl font-medium text-on-surface">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-on-surface-variant">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0 max-w-full">{action}</div>}
    </div>
  );
}
