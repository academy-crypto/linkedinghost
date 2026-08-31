import { useState } from "react";
import { Button, Card } from "./ui";
import { publishToLinkedIn } from "../lib/publishService";
import type { ContentItem } from "@ghost/domain";

/**
 * Diálogo de confirmação de publicação (RF-05 / T6.4.2).
 * Exige confirmação explícita do utilizador antes de publicar no LinkedIn.
 *
 * O token/authorUrn vêm de OAuth server-side (nunca de VITE_ env — PLR §4).
 * Sem token, o diálogo mostra o modo demo e não publica nada.
 */
export function PublishDialog({
  item,
  token,
  authorUrn,
  onClose,
  onPublished,
}: {
  item: ContentItem;
  /** Token OAuth LinkedIn (server-side); omisso = modo demo. */
  token?: string;
  /** URN do autor (urn:li:person:...); omisso, obtido do /userinfo. */
  authorUrn?: string;
  onClose: () => void;
  onPublished: (id: string) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const demo = !token;

  const handlePublish = async () => {
    setPublishing(true);
    setError(null);
    try {
      const res = await publishToLinkedIn(item, true, token, authorUrn);
      if (res.success && res.demo) {
        // Demo: simula localmente para permitir testar o fluxo (v0.3).
        // NÃO marca o item como publicado: o estado `published` alimentaria a
        // maturidade com posts que nunca saíram (auditoria 2026-08-31, R13).
        setResult("🧪 Publicado em modo de demonstração (simulado localmente — nada enviado à API). O item NÃO ficou marcado como publicado, para as métricas de cadência não serem infladas.");
      } else if (res.success) {
        setResult("✅ Publicado no LinkedIn com sucesso!");
        onPublished(res.id!);
      } else if (res.demo) {
        setResult("🧪 Modo de demonstração: nada foi publicado. Liga o LinkedIn (OAuth) para publicar de verdade.");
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-label="Confirmar publicação"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !publishing) onClose();
      }}
    >
      <Card className="mx-4 w-full max-w-lg">
        <h2 className="mb-2 text-lg font-semibold">Publicar no LinkedIn</h2>

        {/* Pré-visualização do conteúdo */}
        <div className="mb-3 rounded border bg-slate-50 p-3 text-sm whitespace-pre-wrap">
          {item.body}
        </div>

        {demo && (
          <p className="mb-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800" role="status">
            ⚠️ LinkedIn não ligado. A publicação será simulada em modo de demonstração — nada é enviado.
            <br />
            Liga a conta LinkedIn (OAuth) para publicar de verdade.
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
            {!demo && " Esta ação é irreversível na API pública."}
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
              aria-label={demo ? "Publicar em modo de demonstração" : "Publicar no LinkedIn"}
            >
              {publishing ? "A publicar..." : demo ? "Publicar (demo)" : "Publicar"}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}