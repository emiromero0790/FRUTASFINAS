/**
 * La caja tiene en memoria solo las ventas de hoy (y los pedidos guardados).
 * Cuando en la ventana de Pedidos escogen Semana, Mes, Todo o Rango, aquí se
 * calcula qué días anteriores hay que pedir a la base.
 */

/** Fecha local en formato YYYY-MM-DD. */
export function localDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** El día anterior a una fecha YYYY-MM-DD. */
export function dayBefore(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return localDateString(new Date(y, m - 1, d - 1));
}

/**
 * Días anteriores a `since` que cubre el filtro. `range` null es "Todo".
 * Devuelve null si el filtro no llega a días anteriores.
 */
export function olderOrdersRange(
  range: { start: Date; end: Date } | null,
  since: string
): { from: string | null; to: string } | null {
  const lastOlderDay = dayBefore(since);
  if (!range) return { from: null, to: lastOlderDay };
  const from = localDateString(range.start);
  const end = localDateString(range.end);
  const to = end < lastOlderDay ? end : lastOlderDay;
  if (from > to) return null;
  return { from, to };
}

/** Junta las ventas de la caja con las de días anteriores, sin repetir, la más nueva primero. */
export function combineOrders<T extends { id: string; created_at: string }>(caja: T[], older: T[]): T[] {
  const ids = new Set(caja.map(o => o.id));
  return [...caja, ...older.filter(o => !ids.has(o.id))]
    .sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
}
