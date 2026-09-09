import { useState } from "react";
import { Button, Card } from "./ui";
import { publishToLinkedIn } from "../lib/publishService";
import type { ContentItem } from "@ghost/domain";
import Icon from "./Icon";
import { AlertTriangle, CheckCircle2, Send } from "lucide-react";

/**
 * Diálogo de confirmação de publicação (RF-05 / T6.4.2).
 * Exige confirmação explícita do utilizador antes de publicar no LinkedIn.
 *
 * A publicação é server-side (Edge Function `linkedin-publish`): o diálogo só
 * passa o JWT da sessão; o token LinkedIn nunca chega ao cliente (PLR §4).
 * Sem sessão, mostra o modo demo e não publica nada.
 */
export function PublishDialog({
  item,
  accessToken,
  authorUrn,
  onClose,
  onPublished,
}: {
  item: ContentItem;
  /** JWT da sessão Supabase; omisso = modo demo (sem sessão). O token LinkedIn nunca chega aqui. */
  accessToken?: string;
  /** URN do autor (urn:li:person:...); omisso, resolvido server-side via /userinfo. */
  authorUrn?: string;
  onClose: () => void;
  onPublished: (id: string) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "demo"; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const demo = !accessToken;

  const handlePublish = async () => {
    setPublishing(true);
    setError(null);
    try {
      const res = await publishToLinkedIn(item, true, accessToken, authorUrn);
      if (res.success && res.demo) {
        // Demo: simula localmente para permitir testar o fluxo (v0.3).
        onPublished(item.id);
        setResult({
          kind: "demo",
          message:
            "Publicado em modo de demonstração (simulado localmente — nada enviado à API). O post ficou marcado como publicado para testares o fluxo.",
        });
      } else if (res.success) {
        setResult({ kind: "success", message: "Publicado no LinkedIn com sucesso!" });
        onPublished(res.id!);
      } else if (res.demo) {
        setResult({
          kind: "demo",
          message: "Modo de demonstração: nada foi publicado. Liga o LinkedIn (OAuth) para publicar de verdade.",
        });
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
        <h2 className="mb-2 font-serif text-lg font-semibold text-on-surface">Publicar no LinkedIn</h2>

        {/* Pré-visualização do conteúdo */}
        <div className="mb-3 border border-outline-variant bg-surface p-3 text-sm text-on-surface whitespace-pre-wrap">
          {item.body}
        </div>

        {demo && (
          <p
            className="mb-3 flex items-start gap-2 border-l-4 border-tertiary bg-surface-container p-2 text-xs text-on-surface"
            role="status"
          >
            <Icon icon={AlertTriangle} className="mt-0.5 shrink-0 text-tertiary" />
            <span>
              LinkedIn não ligado. A publicação será simulada em modo de demonstração — nada é enviado.
              <br />
              Liga a conta LinkedIn (OAuth) para publicar de verdade.
            </span>
          </p>
        )}

        {/* Confirmação explícita (RF-05) */}
        <label className="mb-3 flex items-start gap-2 text-sm text-on-surface">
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
          <p
            className="mb-3 border-l-[3px] border-error bg-surface-container-high p-2 text-xs text-on-surface-variant"
            role="alert"
          >
            {error}
          </p>
        )}

        {result && (
          <p
            className={`mb-3 flex items-start gap-2 text-sm ${
              result.kind === "success" ? "text-secondary" : "text-[#e4c56a]"
            }`}
            role="status"
            aria-live="polite"
          >
            <Icon
              icon={result.kind === "success" ? CheckCircle2 : AlertTriangle}
              className="mt-0.5 shrink-0"
            />
            <span>{result.message}</span>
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
              <Icon icon={Send} className="mr-1.5" />
              {publishing ? "A publicar..." : demo ? "Publicar (demo)" : "Publicar"}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
