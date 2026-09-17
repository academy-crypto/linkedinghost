import type { CalendarEntry, ContentItem } from "@ghost/domain";
import type { AppStore } from "./store";
import type { NotificationEvent } from "./notifications";
import type { PublishOptions } from "./publishService";

/**
 * Scheduler de publicação — módulo puro e testável.
 *
 * O ciclo automático corre num timer (setInterval) no App.tsx e percorre
 * entradas do calendário com status "scheduled" cuja data alvo já passou.
 *
 * Invariantes de segurança:
 * - Nunca marca como `published` sem um ID real devolvido pela API LinkedIn.
 * - Em modo demo (sem token) regista como erro e mantém para retry.
 * - Idempotency: uma entrada em processamento (`in_progress`) é ignorada
 *   por ciclos concorrentes — `inProgress` é um Set mantido em memória.
 * - Batch de até `BATCH_SIZE` entradas por ciclo com `Promise.allSettled`
 *   para não bloquear o ciclo inteiro se uma publicação falhar.
 * - Lock global `isRunning` previne sobreposição de ciclos.
 */

export interface PublishResult {
  success: boolean;
  id?: string;
  error?: string;
  preview?: string;
  demo?: boolean;
  /** O LinkedIn pode ter recebido o post; exige confirmação humana (Fase 0.2). */
  ambiguous?: boolean;
}

export interface PublishFn {
  (item: ContentItem, confirmed: boolean, accessToken?: string, options?: PublishOptions): Promise<PublishResult>;
}

/** Máximo de entradas processadas por ciclo (evita timeout em Vercel/Edge). */
const BATCH_SIZE = 50;

/** Lock global que previne ciclos sobrepostos. */
let isRunning = false;

/** Set de entry IDs em processamento (idempotência entre ciclos paralelos). */
const inProgress = new Set<string>();

/**
 * Encontra entradas do calendário que estão vencidas (scheduled_for <= now)
 * e têm content_item_id associado.
 */
export function findDueEntries(entries: CalendarEntry[], now: string): CalendarEntry[] {
  return entries.filter(
    (e) => e.status === "scheduled" && e.contentItemId !== null && e.scheduledFor <= now,
  );
}

/** Resultado de processar uma única entrada. */
interface EntryResult {
  entryId: string;
  topic: string;
  published: boolean;
  event: NotificationEvent;
}

/**
 * Processa uma única entrada do calendário.
 * Nunca lança — devolve sempre um EntryResult.
 */
async function processEntry(
  store: AppStore,
  workspaceId: string,
  entry: CalendarEntry,
  publish: PublishFn,
  now: string,
  accessToken?: string,
  options?: PublishOptions,
): Promise<EntryResult> {
  const topic = entry.topic ?? "Sem tema";

  const fail = async (error: string): Promise<EntryResult> => {
    await store.markCalendarPublished(entry.id, null, error);
    return { entryId: entry.id, topic, published: false, event: { type: "publish_failure", entryId: entry.id, topic, error } };
  };

  try {
    // Carrega o ContentItem (aprovado ou agendado)
    const [approved, scheduled] = await Promise.all([
      store.listContent(workspaceId, "approved"),
      store.listContent(workspaceId, "scheduled"),
    ]);
    const item = [...approved, ...scheduled].find((c) => c.id === entry.contentItemId);

    if (!item) {
      return fail("Conteúdo não encontrado para publicar.");
    }

    if (item.status !== "approved" && item.status !== "scheduled") {
      return fail(`Conteúdo em estado "${item.status}" — esperava approved/scheduled.`);
    }

    // Publica — confirmed=true exige que RF-05 seja cumprido pelo caller.
    // Fase 0.2: a chave de idempotência é derivada da entrada do calendário, para
    // que um retry do mesmo agendamento não publique o post duas vezes.
    const result = await publish(item, true, accessToken, options);

    if (result.success && !result.demo) {
      // ✅ Publicado com sucesso: requer ID real da API LinkedIn.
      await store.updateContentStatus(item.id, "published");
      await store.markCalendarPublished(entry.id, now, null);
      return {
        entryId: entry.id,
        topic,
        published: true,
        event: { type: "publish_success", entryId: entry.id, topic, contentId: item.id },
      };
    }

    if (result.success && result.demo) {
      // Modo demo — nunca marcamos como published sem API real (elimina falso-published).
      return fail("Modo demonstração: sem token LinkedIn. O conteúdo não foi publicado na cloud.");
    }

    // Fase 0.2: estado incerto. NÃO é uma falha limpa — o post pode ter saído.
    // Marcamos para o utilizador confirmar; a entrada fica fora do ciclo até ele agir.
    if (result.ambiguous) {
      return fail(
        result.error ??
          "Estado incerto: não foi possível confirmar se o post saiu. Verifica o teu perfil LinkedIn.",
      );
    }

    // Erro da API
    return fail(result.error ?? "Erro desconhecido na publicação.");
  } catch (e) {
    return fail((e as Error).message);
  }
}

/**
 * Executa um ciclo completo de publicação com batch e idempotência:
 * 1. Adquire lock global — ciclos sobrepostos retornam imediatamente.
 * 2. Busca entradas vencidas (até BATCH_SIZE).
 * 3. Filtra entradas já em processamento (in-progress guard).
 * 4. Processa em paralelo com Promise.allSettled.
 * 5. Liberta o lock.
 *
 * @returns contagem de publicações e eventos para notificação.
 */
export async function runPublishCycle(
  store: AppStore,
  workspaceId: string,
  publish: PublishFn,
  now: string,
  accessToken?: string,
  options?: PublishOptions,
): Promise<{ published: number; errors: number; events: NotificationEvent[] }> {
  // Lock global — ciclos sobrepostos são ignorados, não causam dupla publicação.
  if (isRunning) {
    return { published: 0, errors: 0, events: [] };
  }
  isRunning = true;

  try {
    const due = await store.entriesDue(workspaceId, now);
    if (due.length === 0) return { published: 0, errors: 0, events: [] };

    // Batch + filtro de idempotência
    const batch = due
      .filter((e) => !inProgress.has(e.id))
      .slice(0, BATCH_SIZE);

    if (batch.length === 0) return { published: 0, errors: 0, events: [] };

    // Marcar como in-progress antes de processar
    for (const e of batch) inProgress.add(e.id);

    // Processar em paralelo — Promise.allSettled nunca rejeita o ciclo inteiro.
    // Fase 0.2: a chave de idempotência tem de ser por ENTRADA, não global ao
    // ciclo — cada entrada é uma publicação distinta, e derivar a chave do id da
    // entrada é o que faz um retry da mesma entrada não duplicar.
    const results = await Promise.allSettled(
      batch.map((entry) =>
        processEntry(store, workspaceId, entry, publish, now, accessToken, {
          ...options,
          calendarEntryId: entry.id,
        }),
      ),
    );

    let published = 0;
    let errors = 0;
    const events: NotificationEvent[] = [];

    for (const r of results) {
      if (r.status === "fulfilled") {
        if (r.value.published) published++;
        else errors++;
        events.push(r.value.event);
      } else {
        // processEntry nunca rejeita, mas por precaução:
        errors++;
      }
    }

    // Remover do in-progress
    for (const e of batch) inProgress.delete(e.id);

    return { published, errors, events };
  } finally {
    isRunning = false;
  }
}

/**
 * Reseta o estado do scheduler (usado em testes para isolamento).
 */
export function resetSchedulerState(): void {
  isRunning = false;
  inProgress.clear();
}