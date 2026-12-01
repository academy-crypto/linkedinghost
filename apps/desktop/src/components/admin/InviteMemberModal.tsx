import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import Icon from "../Icon";
import { getFocusableElements } from "./adminTypes";

interface InviteMemberModalProps {
  open: boolean;
  workspaceName: string;
  inviting: boolean;
  onClose: () => void;
  onSubmit: (email: string, role: "member" | "admin") => Promise<void>;
}

export default function InviteMemberModal({
  open,
  workspaceName,
  inviting,
  onClose,
  onSubmit,
}: InviteMemberModalProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");

  const panelRef = useRef<HTMLDivElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setEmail("");
    setRole("member");

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      emailInputRef.current?.focus();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;

      const focusables = getFocusableElements(panelRef.current);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !panelRef.current.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !panelRef.current.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || inviting) return;
    await onSubmit(email.trim(), role);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-invite-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Panel */}
      <div
        ref={panelRef}
        className="relative w-full max-w-md bg-surface-container border border-outline-variant rounded-lg p-6 shadow-md space-y-5"
      >
        <div className="flex items-center justify-between border-b border-outline-variant pb-3 gap-3">
          <h2
            id="admin-invite-modal-title"
            className="font-sans text-lg font-semibold text-on-surface"
          >
            Convidar Membro para {workspaceName}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-8 h-8 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low transition-colors"
            aria-label="Fechar modal"
          >
            <Icon icon={X} size={18} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="admin-invite-email"
              className="block text-[13px] font-medium text-on-surface mb-1.5"
            >
              Email Profissional
            </label>
            <input
              ref={emailInputRef}
              id="admin-invite-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nome@organizacao.com"
              className="w-full px-3 h-[38px] text-sm rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="admin-invite-role"
              className="block text-[13px] font-medium text-on-surface mb-1.5"
            >
              Papel no Workspace
            </label>
            <select
              id="admin-invite-role"
              value={role}
              onChange={(e) => setRole(e.target.value as "member" | "admin")}
              className="w-full px-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary transition-colors"
            >
              <option value="member">Member (Criação e agendamento)</option>
              <option value="admin">Admin (Moderação, aprovação e configuração partilhada)</option>
            </select>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-outline-variant">
            <button
              type="button"
              onClick={onClose}
              className="px-4 min-h-[36px] rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container-low transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={inviting || !email.trim()}
              className="px-4 min-h-[36px] bg-primary hover:bg-primary-active disabled:opacity-50 text-primary-foreground text-[13px] font-semibold rounded-sm transition-colors"
            >
              {inviting ? "A enviar..." : "Enviar Convite"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
