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

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, type: ToastType = "info") => {
    const id = crypto.randomUUID();
    const newToast: Toast = { id, type, message };
    setToasts((prev) => [...prev, newToast]);

    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      removeToast(id);
    }, 4000);
    timersRef.current.add(timer);
  }, [removeToast]);

  const success = useCallback((msg: string) => showToast(msg, "success"), [showToast]);
  const error = useCallback((msg: string) => showToast(msg, "error"), [showToast]);
  const info = useCallback((msg: string) => showToast(msg, "info"), [showToast]);
  const warning = useCallback((msg: string) => showToast(msg, "warning"), [showToast]);

  return (
    <ToastContext.Provider value={{ showToast, success, error, info, warning }}>
      {children}
      {/* Toast container */}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-sm w-full"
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
              className={`flex items-start gap-2.5 p-3 rounded border text-sm pointer-events-auto transition-all transform translate-y-0 ${bgClass}`}
            >
              <Icon icon={icon} size={18} className={`shrink-0 mt-0.5 ${iconColorClass}`} />
              <p className="flex-1 font-medium">{t.message}</p>
              <button
                type="button"
                onClick={() => removeToast(t.id)}
                className="opacity-70 hover:opacity-100 p-0.5"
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
