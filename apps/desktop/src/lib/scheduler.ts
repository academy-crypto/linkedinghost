import type { CalendarEntry, ContentItem } from "@ghost/domain";
import type { AppStore } from "./store";
import type { NotificationEvent } from "./notifications";

/**
 * Scheduler de publicação — modulo puro e testável.
 *
 * O ciclo automático corre num timer (setInterval) no App.tsx e percorre
 * entradas do calendário com status "scheduled" cuja data alvo já passou.
 * Em modo demo (sem token LinkedIn) o ciclo não fabrica sucesso — regista o
 * erro e mantém a entrada pendente (retry no próximo ciclo).
 */

export interface PublishResult {
  success: boolean;
  id?: string;
  error?: string;
  preview?: string;
  demo?: boolean;
}

export interface PublishFn {
  (item: ContentItem, confirmed: boolean, token?: string, authorUrn?: string): Promise<PublishResult>;
}

/**
 * Encontra entradas do calendário que estão vencidas (scheduled_for <= now)
 * e têm content_item_id associado.
 */
export function findDueEntries(entries: CalendarEntry[], now: string): CalendarEntry[] {
  return entries.filter(
    (e) => e.status === "scheduled" && e.contentItemId !== null && e.scheduledFor <= now,
  );
}

/**
 * Executa um ciclo completo de publicação:
 * 1. Busca entradas vencidas
 * 2. Para cada uma, carrega o ContentItem
 * 3. Se o item existir e estiver aprovável (approved/scheduled), publica
 * 4. Regista o resultado (published → ok / erro → retry)
 *
 * @returns número de publicações bem-sucedidas
 */
export async function runPublishCycle(
  store: AppStore,
  workspaceId: string,
  publish: PublishFn,
  now: string,
  token?: string,
  authorUrn?: string,
): Promise<{ published: number; errors: number; events: NotificationEvent[] }> {
  const due = await store.entriesDue(workspaceId, now);
  if (due.length === 0) return { published: 0, errors: 0, events: [] };

  let published = 0;
  let errors = 0;
  const events: NotificationEvent[] = [];

  for (const entry of due) {
    if (!entry.contentItemId) continue;

    try {
      // Carrega o ContentItem
      const items = await store.listContent(workspaceId, "approved");
      // Também procura itens com status "scheduled" (que podem ter sido agendados diretamente)
      const scheduledItems = await store.listContent(workspaceId, "scheduled");
      const allItems = [...items, ...scheduledItems];
      const item = allItems.find((c) => c.id === entry.contentItemId);

      if (!item) {
        await store.markCalendarPublished(entry.id, null, "Conteúdo não encontrado para publicar.");
        errors++;
        events.push({ type: "publish_failure", entryId: entry.id, topic: entry.topic ?? "Sem tema", error: "Conteúdo não encontrado" });
        continue;
      }

      // Só publica se o conteúdo estiver aprovado ou agendado
      if (item.status !== "approved" && item.status !== "scheduled") {
        await store.markCalendarPublished(
          entry.id,
          null,
          `Conteúdo em estado "${item.status}" — esperava approved/scheduled para publicar.`,
        );
        errors++;
        events.push({ type: "publish_failure", entryId: entry.id, topic: entry.topic ?? "Sem tema", error: `Estado inválido: ${item.status}` });
        continue;
      }

      // Publica (demo mode se não houver token)
      const result = await publish(item, true, token, authorUrn);

      if (result.success && !result.demo) {
        // Publicado com sucesso na API
        await store.updateContentStatus(item.id, "published");
        await store.markCalendarPublished(entry.id, now, null);
        published++;
        events.push({ type: "publish_success", entryId: entry.id, topic: entry.topic ?? "Sem tema", contentId: item.id });
      } else if (result.success && result.demo) {
        // Modo demo — não publica de verdade, marca como erro
        await store.markCalendarPublished(
          entry.id,
          null,
          "Modo demonstração: sem token LinkedIn. O conteúdo não foi publicado na cloud.",
        );
        errors++;
        events.push({ type: "publish_failure", entryId: entry.id, topic: entry.topic ?? "Sem tema", error: "Modo demo — sem token LinkedIn" });
      } else {
        // Erro da API
        await store.markCalendarPublished(entry.id, null, result.error ?? "Erro desconhecido na publicação.");
        errors++;
        events.push({ type: "publish_failure", entryId: entry.id, topic: entry.topic ?? "Sem tema", error: result.error ?? "Erro desconhecido" });
      }
    } catch (e) {
      await store.markCalendarPublished(entry.id, null, (e as Error).message);
      errors++;
      events.push({ type: "publish_failure", entryId: entry.id, topic: entry.topic ?? "Sem tema", error: (e as Error).message });
    }
  }

  return { published, errors, events };
}