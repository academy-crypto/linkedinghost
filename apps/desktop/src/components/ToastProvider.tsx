import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from "react";
import { CheckCircle, XCircle, AlertCircle, Info, X } from "lucide-react";
import Icon from "./Icon";

export type ToastType = "success" | "error" | "info" | "warning";

export interface Toast {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  warning: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

interface ToastTimerEntry {
  timer: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAt: number | null;
  pausedByHover: boolean;
  pausedByFocus: boolean;
}

function getToastDuration(type: ToastType): number {
  return type === "error" || type === "warning" ? 7000 : 4000;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timersRef = useRef<Map<string, ToastTimerEntry>>(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const entry of timers.values()) {
        if (entry.timer !== null) clearTimeout(entry.timer);
      }
      timers.clear();
    };
  }, []);

  const removeToast = useCallback((id: string) => {
    const entry = timersRef.current.get(id);
    if (entry?.timer !== null && entry?.timer !== undefined) {
      clearTimeout(entry.timer);
    }
    timersRef.current.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const scheduleToastRemoval = useCallback(
    (id: string, delayMs: number) => {
      const entry = timersRef.current.get(id);
      if (!entry) return;
      if (entry.timer !== null) clearTimeout(entry.timer);
      entry.startedAt = Date.now();
      entry.remainingMs = delayMs;
      entry.timer = setTimeout(() => {
        removeToast(id);
      }, delayMs);
    },
    [removeToast],
  );

  const pauseToast = useCallback((id: string, reason: "hover" | "focus") => {
    const entry = timersRef.current.get(id);
    if (!entry) return;
    if (reason === "hover") entry.pausedByHover = true;
    else entry.pausedByFocus = true;

    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
      if (entry.startedAt !== null) {
        entry.remainingMs = Math.max(0, entry.remainingMs - (Date.now() - entry.startedAt));
        entry.startedAt = null;
      }
    }
  }, []);

  const resumeToast = useCallback(
    (id: string, reason: "hover" | "focus") => {
      const entry = timersRef.current.get(id);
      if (!entry) return;
      if (reason === "hover") entry.pausedByHover = false;
      else entry.pausedByFocus = false;

      if (entry.pausedByHover || entry.pausedByFocus || entry.timer !== null) return;
      if (entry.remainingMs <= 0) {
        removeToast(id);
        return;
      }
      scheduleToastRemoval(id, entry.remainingMs);
    },
    [removeToast, scheduleToastRemoval],
  );

  const showToast = useCallback(
    (message: string, type: ToastType = "info") => {
      const id = crypto.randomUUID();
      const newToast: Toast = { id, type, message };
      const duration = getToastDuration(type);
      timersRef.current.set(id, {
        timer: null,
        remainingMs: duration,
        startedAt: null,
        pausedByHover: false,
        pausedByFocus: false,
      });
      setToasts((prev) => [...prev, newToast]);
      scheduleToastRemoval(id, duration);
    },
    [scheduleToastRemoval],
  );

  const success = useCallback((msg: string) => showToast(msg, "success"), [showToast]);
  const error = useCallback((msg: string) => showToast(msg, "error"), [showToast]);
  const info = useCallback((msg: string) => showToast(msg, "info"), [showToast]);
  const warning = useCallback((msg: string) => showToast(msg, "warning"), [showToast]);

  return (
    <ToastContext.Provider value={{ showToast, success, error, info, warning }}>
      {children}
      {/* Toast container (acima de modais z-[95..110]) */}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[130] flex flex-col gap-2 pointer-events-none max-w-sm w-full"
      >
        {toasts.map((t) => {
          const isSuccess = t.type === "success";
          const isError = t.type === "error";
          const isWarning = t.type === "warning";

          const bgClass = isSuccess
            ? "bg-surface-container text-on-surface border-success/50"
            : isError
            ? "bg-surface-container text-on-surface border-error/50"
            : isWarning
            ? "bg-surface-container text-on-surface border-warning/50"
            : "bg-surface-container text-on-surface border-outline-variant";

          const iconColorClass = isSuccess
            ? "text-success"
            : isError
            ? "text-error"
            : isWarning
            ? "text-warning"
            : "text-on-surface-variant";

          const icon = isSuccess
            ? CheckCircle
            : isError
            ? XCircle
            : isWarning
            ? AlertCircle
            : Info;

          return (
            <div
              key={t.id}
              role={isError ? "alert" : "status"}
              onMouseEnter={() => pauseToast(t.id, "hover")}
              onMouseLeave={() => resumeToast(t.id, "hover")}
              onFocus={() => pauseToast(t.id, "focus")}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  resumeToast(t.id, "focus");
                }
              }}
              className={`flex items-start gap-2.5 p-3 rounded border text-sm pointer-events-auto transition-all transform translate-y-0 ${bgClass}`}
            >
              <Icon icon={icon} size={18} className={`shrink-0 mt-0.5 ${iconColorClass}`} />
              <p className="flex-1 font-medium">{t.message}</p>
              <button
                type="button"
                onClick={() => removeToast(t.id)}
                className="inline-flex min-h-[24px] min-w-[24px] shrink-0 items-center justify-center rounded-sm p-1 opacity-70 hover:opacity-100"
                aria-label="Fechar notificação"
              >
                <Icon icon={X} size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    // Fallback gracioso se chamado fora do provider
    return {
      showToast: () => {},
      success: () => {},
      error: () => {},
      info: () => {},
      warning: () => {},
    };
  }
  return ctx;
}
