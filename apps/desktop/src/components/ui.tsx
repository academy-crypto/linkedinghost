import { type ReactNode } from "react";

/**
 * Primitivas de UI partilhadas (Bloco 6.3 — design system GHOST).
 * Sem shadcn/ui: componente local com Tailwind, consistentes em toda a app.
 * Paleta dark-only grafite/ouro/oliva, cantos retos (radius 0), flat sem sombra.
 */

// ─── Variants de marca (alinhados com tailwind.config.js) ────────────────
export const BRAND = {
  primary: "bg-primary text-primary-foreground hover:bg-primary/90",
  cta: "bg-secondary text-secondary-foreground hover:bg-secondary/90",
  outline: "border border-outline-variant text-on-surface hover:bg-surface-container",
  ghost: "text-on-surface hover:bg-surface-container-high",
  // Ocre saturado — NUNCA vermelho puro. Borda esquerda sólida de 3px.
  danger: "bg-[#3a2f0a] text-[#e4c56a] hover:bg-[#4a3c10] border-l-[3px] border-l-[#b45309]",
} as const;

// ─── Card ───────────────────────────────────────────────────────────────
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`border border-outline-variant bg-surface-container p-4 ${className}`}>{children}</div>;
}

export function CardHeader({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <h2 className={`mb-3 font-serif text-lg font-semibold text-on-surface ${className}`}>{children}</h2>;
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
  const sizeClass = size === "lg" ? "px-4 py-3 text-sm" : size === "sm" ? "px-3 py-1.5 text-xs" : "px-3 py-1.5 text-sm";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      data-testid={testId}
      aria-disabled={disabled}
      className={`${sizeClass} font-medium ${BRAND[variant]} disabled:opacity-50 ${className}`}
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
  /** Mapa de status → cor Tailwind (paleta GHOST). Ex: { ready: "bg-[#3a2f0a] text-[#e4c56a]" } */
  colorMap: Record<string, string>;
  "aria-label"?: string;
}

export function StatusBadge({ status, label, colorMap, "aria-label": ariaLabel }: StatusBadgeProps) {
  // Fallback ocre/oliva — NUNCA vermelho puro por defeito.
  const color = colorMap[status] ?? "bg-[#3a2f0a] text-[#e4c56a]";
  return (
    <span className={`px-2 py-0.5 text-xs font-medium ${color}`} role="status" aria-label={ariaLabel ?? `${label ?? status}: ${status}`}>
      {label ?? status}
    </span>
  );
}

// ─── LoadingState ───────────────────────────────────────────────────────
export function LoadingState({ message = "A carregar..." }: { message?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-on-surface-variant" role="status" aria-busy="true">
      <span
        className="inline-block h-3 w-3 animate-spin rounded-none border-2 border-outline-variant border-t-on-surface"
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
    <div className="flex items-start justify-between gap-4">
      <div>
        <h1 className="font-serif text-2xl font-bold text-on-surface">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-on-surface-variant">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
