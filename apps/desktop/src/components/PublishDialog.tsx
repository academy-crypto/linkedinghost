import { useState } from "react";
import { Button, Card } from "./ui";
import { publishToLinkedIn, isLinkedInConfigured } from "../lib/publishService";
import type { ContentItem } from "@ghost/domain";

/**
 * Diálogo de confirmação de publicação (RF-05 / T6.4.2).
 * Exige confirmação explícita do utilizador antes de publicar no LinkedIn.
 */
export function PublishDialog({
  item,
  onClose,
  onPublished,
}: {
  item: ContentItem;
  onClose: () => void;
  onPublished: (id: string) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const linkedInOk = isLinkedInConfigured();

  const handlePublish = async () => {
    setPublishing(true);
    setError(null);
    try {
      const res = await publishToLinkedIn(item, true);
      if (res.success) {
        if (res.preview) {
          setResult("✅ Publicado em modo de demonstração (sem token LinkedIn configurado).");
        } else {
          setResult("✅ Publicado no LinkedIn com sucesso!");
          onPublished(res.id!);
        }
      } else {
        setError(res.error ?? "Erro ao publicar");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="dialog" aria-modal="true" aria-label="Confirmar publicação">
      <Card className="mx-4 w-full max-w-lg">
        <h2 className="mb-2 text-lg font-semibold">Publicar no LinkedIn</h2>

        {/* Pré-visualização do conteúdo */}
        <div className="mb-3 rounded border bg-slate-50 p-3 text-sm whitespace-pre-wrap">
          {item.body}
        </div>

        {!linkedInOk && (
          <p className="mb-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800" role="status">
            ⚠️ LinkedIn não configurado. A publicação será simulada em modo de demonstração.
            <br />
            Define <code>VITE_LINKEDIN_ACCESS_TOKEN</code> para publicar realmente.
          </p>
        )}

        {/* Confirmação explícita (RF-05) */}
        <label className="mb-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            aria-label="Confirmo que quero publicar este conteúdo no LinkedIn"
            className="mt-0.5"
          />
          <span>
            Confirmo que quero publicar este conteúdo no meu perfil LinkedIn.
            {linkedInOk && " Esta ação é irreversível na API pública."}
          </span>
        </label>

        {error && (
          <p className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800" role="alert">
            {error}
          </p>
        )}

        {result && (
          <p className="mb-3 text-sm text-emerald-700" role="status" aria-live="polite">
            {result}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={publishing}>
            Fechar
          </Button>
          {!result && (
            <Button
              variant="cta"
              onClick={() => void handlePublish()}
              disabled={!confirmed || publishing}
              aria-label="Publicar no LinkedIn"
            >
              {publishing ? "A publicar..." : "Publicar"}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}