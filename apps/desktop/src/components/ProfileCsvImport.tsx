import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Upload } from "lucide-react";
import type { RedactableProfileFields } from "@ghost/domain";

interface ProfileCsvImportProps {
  /**
   * Chamado com os campos mapeados do `Profile.csv` (Headline, Summary,
   * Industry, Geo Location) e a lista de campos sensíveis que o parser
   * descartou por privacidade. A REDAÇÃO com as regras do workspace fica
   * ao cargo do caller — o onboarding aplica-a ao gravar, a Definições ao
   * guardar; este componente só faz parse.
   */
  onImported: (fields: RedactableProfileFields, discarded: string[]) => Promise<boolean | void>;
  disabled?: boolean;
  label?: string;
  className?: string;
}

/**
 * Import do `Profile.csv` do export oficial do LinkedIn.
 *
 * Extraído do bloco que vivia só dentro do onboarding: com a edição manual em
 * Definições, o import deixou de fazer sentido como passo único — o
 * utilizador pode querer re-importar o export actualizado a qualquer momento.
 * Os dois sítios partilham este componente para o feedback e o fluxo de erro
   * não divergirem.
 */
export default function ProfileCsvImport({
  onImported,
  disabled = false,
  label = "Importar Profile.csv",
  className,
}: ProfileCsvImportProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setFeedback(null);
    try {
      const { parseLinkedInProfileCsv } = await import("../lib/linkedinCsvImport");
      const result = await parseLinkedInProfileCsv(file);
      if (!result.ok) {
        setFeedback({ ok: false, message: result.error });
        return;
      }
      const fields: RedactableProfileFields = {
        headline: result.headline,
        summary: result.summary,
        industry: result.industry,
        location: result.location,
      };
      const importedResult = await onImported(fields, result.discardedFields);
      if (importedResult === false) {
        setFeedback({
          ok: false,
          message: "Os dados foram lidos, mas não foi possível guardar o perfil importado.",
        });
        return;
      }
      const discardMsg =
        result.discardedFields.length > 0
          ? ` Campos descartados por privacidade: ${result.discardedFields.join(", ")}.`
          : "";
      setFeedback({
        ok: true,
        message: `Perfil importado: Headline, About, Industry e Localização preenchidos.${discardMsg}`,
      });
    } catch {
      setFeedback({ ok: false, message: "Erro inesperado ao processar o ficheiro." });
    } finally {
      setImporting(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || importing}
        className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/[0.08] px-4 py-2 text-xs font-semibold text-primary hover:bg-primary/15 transition-colors disabled:opacity-50"
      >
        <Upload className="h-3.5 w-3.5" />
        {importing ? "A importar..." : label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".csv"
        className="hidden"
        aria-label="Importar Profile.csv do LinkedIn"
        onChange={(e) => void handleFile(e)}
      />
      {feedback && (
        <div
          className={`mt-2 flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${
            feedback.ok
              ? "bg-success/10 border border-success/30 text-success"
              : "bg-error/10 border border-error/30 text-error"
          }`}
          role="status"
        >
          {feedback.ok ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}
    </div>
  );
}
