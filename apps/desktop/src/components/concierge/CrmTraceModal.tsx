import { useEffect, useRef, useState } from "react";
import { Users, X } from "lucide-react";
import { useAppStore } from "../../lib/appState";
import { mensagemDeErro } from "../../lib/copy";
import { useToast } from "../ToastProvider";

interface CrmTraceModalProps {
  draftHook: string;
  draftTitle: string;
  workspaceId: string;
  onClose: () => void;
  onSaved: (type: "lead" | "contact") => void;
}

const errMsg = (e: unknown) => mensagemDeErro(e, "algo correu mal");

export default function CrmTraceModal({
  draftHook,
  draftTitle,
  workspaceId,
  onClose,
  onSaved,
}: CrmTraceModalProps) {
  const store = useAppStore((s) => s.store);
  const toast = useToast();
  const [type, setType] = useState<"lead" | "contact">("lead");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  // Fechar com Escape a nível de document enquanto o modal estiver aberto
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const autoNotes = `[Gerado via Editorial Concierge]\nRascunho: "${draftTitle}"\nGancho: ${draftHook.slice(0, 200)}${draftHook.length > 200 ? "…" : ""}`;

  const handleSave = async () => {
    if (!name.trim() || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (type === "lead") {
        await store.createLead({
          workspaceId,
          name: name.trim(),
          company: company.trim() || undefined,
          linkedinUrl: linkedinUrl.trim() || undefined,
          source: "manual",
          tier: 2,
          notes: autoNotes,
        });
      } else {
        await store.upsertContact({
          id: crypto.randomUUID(),
          workspaceId,
          name: name.trim(),
          company: company.trim() || undefined,
          linkedinUrl: linkedinUrl.trim() || undefined,
          tags: ["concierge"],
          lastInteractionAt: null,
          notes: autoNotes,
        });
      }
      onSaved(type);
    } catch (e) {
      toast.error(`Não foi possível registar no CRM: ${errMsg(e)}`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-trace-title"
    >
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-sm rounded-2xl border border-outline-variant bg-surface-container shadow-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="px-5 pt-5 pb-4 border-b border-outline-variant/60 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-primary/10 border border-primary/20">
              <Users className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h2 id="crm-trace-title" className="font-serif font-bold text-on-surface text-sm leading-tight">
                Registar no CRM
              </h2>
              <p className="font-mono text-xs text-on-surface-variant uppercase tracking-widest mt-0.5">
                Rastro automático do rascunho
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="shrink-0 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 pt-4">
          <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/60 text-xs">
            <p className="font-mono text-xs uppercase tracking-widest text-on-surface-variant mb-1">
              Contexto do rascunho
            </p>
            <p className="font-sans text-on-surface leading-snug line-clamp-2">{draftHook}</p>
          </div>
        </div>
        <div className="px-5 pt-4">
          <div className="flex rounded-xl border border-outline-variant bg-surface-container-low p-1 gap-1">
            {(["lead", "contact"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                aria-pressed={type === t}
                className={`flex-1 min-h-[36px] px-2 py-1.5 rounded-lg font-sans text-xs font-medium transition-colors cursor-pointer ${
                  type === t
                    ? "bg-surface-container-high text-primary border border-outline-variant shadow-sm"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                {t === "lead" ? "Lead (Pipeline)" : "Contacto (CRM)"}
              </button>
            ))}
          </div>
        </div>
        <div className="px-5 py-4 space-y-3">
          <div>
            <label
              htmlFor="crm-trace-name"
              className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5"
            >
              Nome *
            </label>
            <input
              id="crm-trace-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome do contacto"
              className="w-full min-h-[36px] bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary font-sans text-xs"
              autoFocus
            />
          </div>
          <div>
            <label
              htmlFor="crm-trace-company"
              className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5"
            >
              Empresa
            </label>
            <input
              id="crm-trace-company"
              type="text"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Empresa (opcional)"
              className="w-full min-h-[36px] bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary font-sans text-xs"
            />
          </div>
          <div>
            <label
              htmlFor="crm-trace-linkedin"
              className="block font-mono text-xs uppercase tracking-wider text-on-surface-variant mb-1.5"
            >
              URL LinkedIn
            </label>
            <input
              id="crm-trace-linkedin"
              type="url"
              value={linkedinUrl}
              onChange={(e) => setLinkedinUrl(e.target.value)}
              placeholder="https://linkedin.com/in/..."
              className="w-full min-h-[36px] bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2 text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary font-sans text-xs"
            />
          </div>
          <p className="font-sans text-xs text-on-surface-variant">
            As notas do rascunho serão registadas automaticamente como contexto.
          </p>
        </div>
        <div className="px-5 pb-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-4 py-2 rounded-xl font-sans text-xs font-medium text-on-surface bg-surface-container-high border border-outline-variant hover:bg-surface-container-highest transition-all cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!name.trim() || saving}
            className="min-h-[36px] flex items-center gap-1.5 px-4 py-2 rounded-xl font-sans text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary-active disabled:opacity-50 transition-colors cursor-pointer"
          >
            {saving ? (
              <span>A guardar…</span>
            ) : (
              <>
                <Users className="h-3.5 w-3.5" />
                <span>Registar {type === "lead" ? "Lead" : "Contacto"}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
