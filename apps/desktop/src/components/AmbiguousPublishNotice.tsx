/**
 * Aviso de publicação em estado INCERTO (Fase 1).
 *
 * Porque é um componente próprio e não um bloco de JSX dentro do `CalendarPage`:
 * este é o único sítio da aplicação onde o utilizador recebe as duas decisões que
 * a fase exige para um estado ambíguo ("confirmo que saiu" / "não saiu, tentar de
 * novo"), e um bloco enterrado num ficheiro de mil linhas não se consegue testar
 * sem montar a página inteira. Extraído, prova-se directamente que as duas acções
 * existem e que cada uma chama o que deve — que é o que interessa garantir.
 *
 * Contexto de produto, para quem chegar aqui sem o plano: o ciclo de publicação
 * corre server-side por pg_cron e pode terminar sem saber se o LinkedIn recebeu o
 * post (timeout depois de o pedido ter saído). Nesse caso NÃO se republica
 * automaticamente — um post duplicado no perfil do utilizador é o dano mais
 * visível que este sistema pode causar e não se desfaz. A decisão passa para quem
 * consegue olhar para o perfil.
 */
import { AlertTriangle, CheckCircle2, RotateCcw } from "lucide-react";

export function AmbiguousPublishNotice({
  message,
  onRetry,
  onConfirmPublished,
}: {
  /** Erro registado pela tentativa, vindo de `calendar_entries.publish_error`. */
  message: string;
  /** "Não saiu, tentar de novo" — reabre a entrada para o ciclo. */
  onRetry: () => void;
  /** "Confirmo que saiu" — marca publicado por confirmação humana. */
  onConfirmPublished: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[#e4c56a]/40 bg-[#e4c56a]/10 p-3">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e4c56a]" />
        <div className="flex flex-col gap-1">
          <span className="font-sans text-xs font-semibold text-on-surface">
            Estado desconhecido — confirma no teu LinkedIn
          </span>
          <span className="font-sans text-[11px] leading-snug text-on-surface-variant">{message}</span>
          <span className="font-sans text-[11px] leading-snug text-outline">
            Não republicamos sozinhos: um post duplicado no teu perfil não se desfaz. Abre o
            LinkedIn, vê se o post está lá, e diz-nos.
          </span>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          onClick={onRetry}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-high px-3 py-2 font-sans text-[11px] font-semibold text-on-surface transition-colors hover:border-primary/40"
          aria-label="Não saiu, tentar de novo"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Não saiu, tentar de novo</span>
        </button>
        <button
          onClick={onConfirmPublished}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 font-sans text-[11px] font-semibold text-[#581e08] transition-colors hover:bg-[#cf7a5e] hover:text-white"
          aria-label="Confirmo que saiu"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>Confirmo que saiu</span>
        </button>
      </div>
    </div>
  );
}
