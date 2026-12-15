export type PriceLevel = 1 | 2 | 3 | 4 | 5;

/** Nivel de precio de un renglón. Usa el guardado y, en ventas anteriores que
 *  no lo tienen, busca cuál de los cinco precios coincide con el cobrado.
 *  Devuelve null cuando no coincide ninguno (precio editado o ya cambiado). */
export function resolvePriceLevel(
  unitPrice: number,
  prices: (number | null | undefined)[] | null | undefined,
  saved?: number | null
): PriceLevel | null {
  if (saved && saved >= 1 && saved <= 5) return saved as PriceLevel;
  const index = (prices || []).slice(0, 5).findIndex(p => p != null && Math.abs(Number(p) - Number(unitPrice)) < 0.005);
  return index >= 0 ? ((index + 1) as PriceLevel) : null;
}
