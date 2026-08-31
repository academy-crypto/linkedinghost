/**
 * Helpers de datas partilhados (extraídos da duplicação CalendarPage/ConciergePage,
 * auditoria 2026-08-31, R22).
 *
 * NOTA (R22): a implementação opera em UTC puro. A versão original usava
 * `getDay()` (fuso local) com `toISOString()` (UTC), o que produzia resultados
 * inconsistentes consoante o fuso/hora. Como `weekKey` é usada como chave de
 * lookup (escrever == ler), UTC puro garante determinismo e consistência.
 */

/** Devolve a segunda-feira da semana da data dada (ou de hoje se omissa), em UTC. */
export function mondayOfWeek(date: Date = new Date()): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  const utcDay = date.getUTCDay(); // 0=domingo … 6=sábado
  const diff = (utcDay + 6) % 7; // domingo → 6, segunda → 0
  const monday = new Date(Date.UTC(y, m, d - diff));
  return monday;
}

/** Chave da semana (YYYY-MM-DD da segunda-feira), usada no calendário/concierge. */
export function formatWeekKey(date: Date = new Date()): string {
  return mondayOfWeek(date).toISOString().slice(0, 10);
}

/** Formata YYYY-MM-DD para data local legível (pt-PT). */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("pt-PT");
}
