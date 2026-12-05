import { useEffect, useRef, useState } from "react";
import { Button } from "./ui";
import { publishToLinkedIn } from "../lib/publishService";
import type { ContentItem } from "@ghost/domain";
import Icon from "./Icon";
import { AlertTriangle, CheckCircle2, Send, X } from "lucide-react";
import { publishFailureCopy, type PublishFailureCopy } from "../lib/publishFailureCopy";
import { mensagemDeErro } from "../lib/copy";

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "a[href]",
    "button:not([disabled])",
    "textarea:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
  ].join(",");
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
  );
}

/**
 * Diálogo de confirmação de publicação (RF-05 / T6.4.2).
 * Exige confirmação explícita do utilizador antes de publicar no LinkedIn.
 *
 * A publicação é server-side (Edge Function `linkedin-publish`): o diálogo só
 * passa o JWT da sessão; o token LinkedIn nunca chega ao cliente (PLR §4).
 * Sem sessão, mostra o modo demo e não publica nada.
 *
 * Fase 0.1 (correção): em modo demo o diálogo chamava `onPublished(item.id)`,
 * o que fazia o item ficar `published` na store e — via outbox — na cloud, sem
 * nada ter saído para o LinkedIn. O único caminho que pode marcar publicado é a
 * resposta confirmada de `linkedin-publish` (que exige o `x-restli-id` real).
 *
 * Fase 0.2 (correção): o diálogo deixou de enviar `authorUrn` e deixou de enviar
 * o corpo do post — o servidor resolve o autor e lê o texto da BD, validando o
 * estado do item. Passou também a tratar o estado `ambiguous` (timeout do
 * LinkedIn) como "confirma no teu perfil", nunca como falha que convida a repetir.
 *
 * Fase 1: o estado `ambiguous` deixou de ser um beco sem saída. Mostra duas ações
 * explícitas — "confirmo que saiu" e "não saiu, tentar de novo" — porque a decisão
 * de repetir tem de ser HUMANA e informada: só quem olhou para o perfil sabe se o
 * post saiu. Repetir automaticamente criaria um post duplicado, que é o dano mais
 * visível que este sistema pode causar; não oferecer saída nenhuma deixava o
 * utilizador preso com uma entrada que nunca mais seria publicada.
 */
export function PublishDialog({
  item,
  accessToken,
  workspaceName,
  targetAccountLabel,
  activeNdaRulesCount,
  onClose,
  onPublishedReal,
  onConfirmedManual,
  onGoToSettings,
}: {
  item: ContentItem;
  /** JWT da sessão Supabase; omisso = modo demo (sem sessão). O token LinkedIn nunca chega aqui. */
  accessToken?: string;
  workspaceName?: string;
  targetAccountLabel?: string;
  activeNdaRulesCount?: number;
  onClose: () => void;
  /** Só é chamado quando o LinkedIn confirmou a publicação (ID real devolvido). */
  onPublishedReal: (id: string) => void;
  /**
   * Chamado quando o utilizador CONFIRMA À MÃO que o post saiu, depois de um
   * estado ambíguo. Não é uma confirmação da API — é uma confirmação do humano
   * que foi ver. Sem este callback cai em `onPublishedReal`, porque o efeito
   * pretendido é o mesmo: o conteúdo passa a `published`.
   */
  onConfirmedManual?: (id: string) => void;
  /**
   * Atalho para as Definições, oferecido quando a recusa é de reautenticação
   * ou de permissão. Opcional de propósito: quem não o passa continua a ver a
   * instrução escrita, e ninguém fica com um botão que não leva a lado nenhum.
   */
  onGoToSettings?: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "simulated" | "ambiguous"; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Copy já resolvida para a recusa, quando o servidor a classificou. */
  const [failure, setFailure] = useState<PublishFailureCopy | null>(null);
  /**
   * Tentativas já feitas. Só avança quando o utilizador diz que o post NÃO saiu
   * — é o que muda a chave de idempotência e evita que a repetição colida com a
   * tentativa ambígua anterior.
   */
  const [attempt, setAttempt] = useState(0);

  const demo = !accessToken;
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Captura foco anterior ao abrir, aplica foco inicial seguro e restaura ao fechar
  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      if (closeButtonRef.current && !closeButtonRef.current.disabled) {
        closeButtonRef.current.focus();
      } else {
        panelRef.current?.focus();
      }
    }, 0);

    return () => {
      window.clearTimeout(timer);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, []);

  // Escape (quando não está a publicar) e focus trap Tab/Shift+Tab
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!publishing) {
          e.preventDefault();
          onCloseRef.current();
        }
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
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [publishing]);

  const runPublish = async (attemptNumber: number) => {
    setPublishing(true);
    setError(null);
    setFailure(null);
    try {
      const res = await publishToLinkedIn(item, true, accessToken, { attempt: attemptNumber });
      if (res.success && res.demo) {
        // Fase 0.1: NÃO chamar onPublishedReal. O item continua `draft`/`approved`
        // — marcar `published` aqui era dado falso que chegava à cloud.
        setResult({
          kind: "simulated",
          message:
            "Simulado em modo de demonstração: nada foi enviado ao LinkedIn e este conteúdo NÃO foi marcado como publicado. Liga a conta LinkedIn (OAuth) para publicar de verdade.",
        });
      } else if (res.success) {
        setResult({ kind: "success", message: "Publicado no LinkedIn com sucesso!" });
        onPublishedReal(res.id!);
      } else if (res.ambiguous) {
        // Fase 0.2: não sabemos se saiu. Não marcamos nada e não convidamos a repetir.
        setResult({
          kind: "ambiguous",
          message:
            res.error ??
            "Não foi possível confirmar se o post saiu. Verifica o teu perfil LinkedIn antes de tentar de novo.",
        });
      } else {
        // Contrato `failureKind` (auditoria 2026-09-19): quando o servidor
        // classificou a recusa, a interface deixa de mostrar uma string
        // genérica e passa a dizer o que aconteceu e o que fazer a seguir.
        setFailure(publishFailureCopy(res));
        setError(res.error ?? "Erro ao publicar");
      }
    } catch (e) {
      setError(mensagemDeErro(e, "Não foi possível publicar no LinkedIn."));
    } finally {
      setPublishing(false);
    }
  };

  const handlePublish = () => runPublish(attempt);

  /**
   * "Não saiu, tentar de novo" — a única porta legítima para repetir depois de um
   * estado ambíguo. Avança a tentativa para que a chave de idempotência seja nova:
   * repetir com a mesma chave seria recusado pelo servidor, e com razão.
   */
  const handleRetry = () => {
    const next = attempt + 1;
    setAttempt(next);
    setResult(null);
    void runPublish(next);
  };

  /** "Confirmo que saiu" — o utilizador foi verificar e viu o post. */
  const handleConfirmedManual = () => {
    const mark = onConfirmedManual ?? onPublishedReal;
    mark(item.id);
    setResult({
      kind: "success",
      message:
        "Marcado como publicado por confirmação tua. Se afinal não estiver no teu perfil, corrige o estado do conteúdo.",
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Confirmar publicação"
    >
      <div
        className="absolute inset-0 bg-black/60"
        data-testid="publish-dialog-backdrop"
        onClick={!publishing ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-md border border-outline-variant bg-surface-container p-6 shadow-md focus:outline-none"
      >
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-outline-variant/60 pb-3">
          <h2 className="font-serif text-lg font-semibold text-on-surface leading-snug">
            Publicar no LinkedIn
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            disabled={publishing}
            aria-label="Fechar janela"
            className="shrink-0 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-sm text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors disabled:opacity-40"
          >
            <Icon icon={X} size={16} />
          </button>
        </div>

        {/* Identidade multi-tenant (workspace, destino e proteção NDA) */}
        {(workspaceName || targetAccountLabel || activeNdaRulesCount !== undefined) && (
          <div
            data-testid="publish-dialog-identity"
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-outline-variant bg-surface-container-low px-3 py-2 text-xs text-on-surface-variant"
          >
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {workspaceName && (
                <span className="font-medium text-on-surface truncate">
                  Workspace: {workspaceName}
                </span>
              )}
              {workspaceName && targetAccountLabel && (
                <span aria-hidden="true">·</span>
              )}
              {targetAccountLabel && (
                <span className="truncate">Destino: {targetAccountLabel}</span>
              )}
            </div>
            {activeNdaRulesCount !== undefined && (
              <span
                className={`font-mono text-xs tabular-nums ${
                  activeNdaRulesCount > 0 ? "text-success" : "text-on-surface-variant"
                }`}
              >
                {activeNdaRulesCount > 0
                  ? `Escudo NDA ativo (${activeNdaRulesCount})`
                  : "Sem regras NDA"}
              </span>
            )}
          </div>
        )}

        {/* Pré-visualização do conteúdo */}
        <div className="mb-3 border border-outline-variant bg-surface p-3 text-sm text-on-surface whitespace-pre-wrap">
          {item.body}
        </div>

        {demo && (
          <p
            className="mb-3 flex items-start gap-2 rounded-sm border border-warning/40 bg-warning/10 p-2.5 text-xs text-on-surface"
            role="status"
          >
            <Icon icon={AlertTriangle} className="mt-0.5 shrink-0 text-warning" />
            <span>
              LinkedIn não ligado. A publicação será simulada em modo de demonstração — nada é enviado.
              <br />
              Liga a conta LinkedIn (OAuth) para publicar de verdade.
            </span>
          </p>
        )}

        {/* Confirmação explícita (RF-05) */}
        <label className="mb-3 -mx-2 flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-sm p-2 text-sm text-on-surface transition-colors hover:bg-surface-container-low">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            aria-label="Confirmo que quero publicar este conteúdo no LinkedIn"
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>
            {workspaceName
              ? `Confirmo que quero publicar este conteúdo no LinkedIn (${workspaceName}).`
              : "Confirmo que quero publicar este conteúdo no LinkedIn."}
            {!demo && " Esta ação é irreversível na API pública."}
          </span>
        </label>

        {error && (
          <div
            className="mb-3 rounded-sm border border-error/40 bg-error/10 p-2.5 text-xs text-on-surface-variant"
            role="alert"
            data-failure-kind={failure ? (failure.offersReconnect ? "reconnect" : "other") : "generic"}
          >
            <p className="font-semibold text-on-surface">
              {failure ? failure.title : mensagemDeErro(error, "Não foi possível publicar no LinkedIn.")}
            </p>
            {failure && <p className="mt-1 leading-relaxed">{failure.hint}</p>}
            {failure?.offersReconnect && onGoToSettings && (
              <button
                type="button"
                className="mt-2 inline-flex min-h-[38px] items-center rounded-lg border border-outline-variant/60 px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-highest"
                onClick={() => {
                  onClose();
                  onGoToSettings();
                }}
              >
                Ir a Definições
              </button>
            )}
          </div>
        )}

        {result && (
          <p
            className={`mb-3 flex items-start gap-2 text-sm ${result.kind === "success" ? "text-success" : "text-warning"
              }`}
            role="status"
            aria-live="polite"
            data-result-kind={result.kind}
          >
            <Icon
              icon={result.kind === "success" ? CheckCircle2 : AlertTriangle}
              className="mt-0.5 shrink-0"
            />
            <span>{result.message}</span>
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant={result?.kind === "success" ? "cta" : "outline"}
            size="md"
            className="min-h-[38px]"
            onClick={onClose}
            disabled={publishing}
          >
            {result?.kind === "ambiguous"
              ? "Fechar e verificar"
              : result?.kind === "success"
                ? "Concluir"
                : "Fechar"}
          </Button>

          {/* Estado ambíguo (Fase 1): duas ações humanas, explícitas e opostas.
              Não há aqui botão que repita às cegas: quem repete é o utilizador, e
              só depois de dizer que foi ver o perfil e o post não estava lá. */}
          {result?.kind === "ambiguous" && !publishing && (
            <>
              <Button
                variant="outline"
                size="md"
                className="min-h-[38px]"
                onClick={() => void handleRetry()}
                aria-label="Não saiu, tentar de novo"
              >
                Não saiu, tentar de novo
              </Button>
              <Button
                variant="cta"
                size="md"
                className="min-h-[38px]"
                onClick={handleConfirmedManual}
                aria-label="Confirmo que saiu"
              >
                <Icon icon={CheckCircle2} className="mr-1.5" />
                Confirmo que saiu
              </Button>
            </>
          )}

          {!result && !failure?.retryIsPointless && (
            <Button
              variant="cta"
              size="md"
              className="min-h-[38px]"
              onClick={() => void handlePublish()}
              disabled={!confirmed || publishing}
              aria-label={demo ? "Simular publicação em modo de demonstração" : "Publicar no LinkedIn"}
            >
              <Icon icon={Send} className="mr-1.5" />
              {publishing ? "A publicar..." : demo ? "Simular (não publica)" : "Publicar"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
