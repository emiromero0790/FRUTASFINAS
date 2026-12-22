/**
 * Ayudas para que el punto de venta baje solo lo que cambió y no la lista
 * completa cada vez (el catálogo, los clientes y las ventas pesan mucho y se
 * volvían a bajar varias veces por minuto en cada caja).
 */

/** Margen hacia atrás al pedir lo que cambió. Una escritura que tardó en
 *  confirmarse puede traer una fecha un poco anterior a la última que se vio. */
export const OVERLAP_MS = 5 * 60 * 1000;

const time = (value: unknown): number => {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : NaN;
};

/** La fecha más reciente entre `current` y la columna `column` de las filas. */
export function latestTimestamp(
  rows: Array<Record<string, any>> | null | undefined,
  current: string | null = null,
  column = 'updated_at'
): string | null {
  let best = current;
  let bestMs = time(current);
  for (const row of rows || []) {
    const value = row?.[column];
    const ms = time(value);
    if (Number.isFinite(ms) && (!Number.isFinite(bestMs) || ms > bestMs)) {
      best = value;
      bestMs = ms;
    }
  }
  return best;
}

/** Desde cuándo pedir cambios: la última fecha vista menos el margen. */
export function changedSince(latest: string | null, overlapMs = OVERLAP_MS): string | null {
  const ms = time(latest);
  return Number.isFinite(ms) ? new Date(ms - overlapMs).toISOString() : null;
}

/**
 * Mete las filas que cambiaron en la lista: reemplaza las que ya estaban (en su
 * mismo lugar), quita las que ya no van (`keep` falso) y agrega las nuevas en
 * su lugar según `compare`.
 */
export function mergeById<T extends { id: string }>(
  current: T[],
  changed: T[],
  keep: (row: T) => boolean = () => true,
  compare?: (a: T, b: T) => number
): T[] {
  const byId = new Map(changed.map(row => [row.id, row]));
  const result: T[] = [];
  for (const row of current) {
    if (!byId.has(row.id)) {
      result.push(row);
      continue;
    }
    const next = byId.get(row.id)!;
    byId.delete(row.id);
    if (keep(next)) result.push(next);
  }
  for (const row of byId.values()) {
    if (!keep(row)) continue;
    const at = compare ? result.findIndex(other => compare(row, other) < 0) : -1;
    if (at === -1) result.push(row);
    else result.splice(at, 0, row);
  }
  return result;
}

/**
 * Mezcla las `limit` ventas más recientes (ordenadas de la más nueva a la más
 * vieja) con la lista que ya se tenía. Lo que estaba dentro de ese tramo y ya
 * no vino es porque se borró (cancelada o editada en otra caja) y se quita.
 */
export function mergeRecent<T extends { id: string; created_at?: string }>(
  current: T[],
  recent: T[],
  limit: number
): T[] {
  const recentIds = new Set(recent.map(row => row.id));
  const complete = recent.length < limit;
  const oldest = recent.length > 0 ? time(recent[recent.length - 1].created_at) : NaN;
  const stillThere = current.filter(row => {
    if (recentIds.has(row.id)) return true;
    if (complete) return false;
    const ms = time(row.created_at);
    return !(Number.isFinite(ms) && Number.isFinite(oldest) && ms > oldest);
  });
  const newestFirst = (a: T, b: T) => (time(b.created_at) || 0) - (time(a.created_at) || 0);
  return mergeById(stillThere, recent, () => true, newestFirst);
}
