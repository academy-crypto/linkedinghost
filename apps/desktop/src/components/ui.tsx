import { type ReactNode } from "react";

/**
 * Primitivas de UI partilhadas (Bloco 6.3 — design system).
 * Sem shadcn/ui: componente local com Tailwind, consistentes em toda a app.
 */

// ─── Cores de marca (alinhadas com tailwind.config.js) ───────────────────
export const BRAND = {
  primary: "bg-brand text-white hover:bg-slate-800",
  cta: "bg-brand-accent text-white hover:bg-emerald-500",
  danger: "bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-950 dark:text-red-400 dark:hover:bg-red-900",
  outline: "border text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800",
  ghost: "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
} as const;

// ─── Card ───────────────────────────────────────────────────────────────
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900 ${className}`}>
      {children}
    </div>
  );
}

export function CardHeader({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <h2 className={`mb-3 text-lg font-semibold ${className}`}>{children}</h2>;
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
      className={`rounded ${sizeClass} font-medium ${BRAND[variant]} disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

// ─── EmptyState ─────────────────────────────────────────────────────────
export function EmptyState({
  message = "Nada ainda.",
  icon = "📭",
}: { message?: string; icon?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-slate-400 dark:text-slate-500" role="status">
      <span aria-hidden="true">{icon}</span>
      {message}
    </p>
  );
}

// ─── StatusBadge ────────────────────────────────────────────────────────
interface StatusBadgeProps {
  status: string;
  label?: string;
  /** Mapa de status → cor Tailwind. Ex: { ready: "bg-emerald-100 text-emerald-800" } */
  colorMap: Record<string, string>;
  "aria-label"?: string;
}

export function StatusBadge({ status, label, colorMap, "aria-label": ariaLabel }: StatusBadgeProps) {
  const color = colorMap[status] ?? "bg-slate-100 text-slate-600";
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${color}`} role="status" aria-label={ariaLabel ?? `${label ?? status}: ${status}`}>
      {label ?? status}
    </span>
  );
}

// ─── LoadingState ───────────────────────────────────────────────────────
export function LoadingState({ message = "A carregar..." }: { message?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-slate-400 dark:text-slate-500" role="status" aria-busy="true">
      <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600 dark:border-slate-600 dark:border-t-slate-300" aria-hidden="true" />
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
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}