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

/**
 * Calcula um slot de agendamento (data alvo + weekKey) a partir de `from`,
 * `daysAhead` dias depois à hora dada. O `weekKey` é SEMPRE derivado do
 * `scheduledFor` com o mesmo cálculo (formatWeekKey) que a vista Semana usa
 * para filtrar — é o invariant que evita entradas "invisíveis" quando o
 * agendamento cai noutra semana (bug de sábado/domingo, auditoria 09/15).
 */
export function computeScheduledSlot(
  from: Date = new Date(),
  daysAhead = 2,
  hour = 9,
  minute = 30,
): { scheduledFor: string; weekKey: string } {
  const target = new Date(from);
  target.setDate(target.getDate() + daysAhead);
  target.setHours(hour, minute, 0, 0);
  return {
    scheduledFor: target.toISOString(),
    weekKey: formatWeekKey(target),
  };
}

/** Formata YYYY-MM-DD para data local legível (pt-PT). */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("pt-PT");
}

/**
 * Devolve YYYY-MM-DD na data local do utilizador (não UTC).
 *
 * Usado para mapeamento e exibição de datas no calendário. scheduledFor na BD é sempre
 * ISO-8601 em UTC; este helper garante que o utilizador vê e filtra pela data do
 * seu fuso horário local no formato canónico YYYY-MM-DD.
 */
export function formatDateLocal(input: Date | string): string {
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return typeof input === "string" ? input : "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

