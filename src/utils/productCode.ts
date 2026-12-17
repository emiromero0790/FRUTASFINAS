// Código automático para productos nuevos.
//
// Los códigos existentes son letras + número (WP1714, GEN-01226, ...). El
// código nuevo sigue la serie que más productos tiene, con el número siguiente
// al más alto de esa serie y los mismos ceros a la izquierda.

const SERIES = /^([A-Z]+-?)(\d{1,9})$/;

export const DEFAULT_PRODUCT_CODE = 'P00001';

export function nextProductCode(existingCodes: string[]): string {
  const series = new Map<string, { count: number; max: number; width: number }>();
  for (const raw of existingCodes) {
    const match = (raw || '').trim().toUpperCase().match(SERIES);
    if (!match) continue;
    const [, prefix, digits] = match;
    const entry = series.get(prefix) || { count: 0, max: 0, width: 0 };
    entry.count++;
    entry.max = Math.max(entry.max, parseInt(digits, 10));
    // Ceros a la izquierda: se respeta el ancho de los códigos rellenados.
    if (digits.length > 1 && digits.startsWith('0')) entry.width = Math.max(entry.width, digits.length);
    series.set(prefix, entry);
  }

  let best: [string, { count: number; max: number; width: number }] | null = null;
  for (const item of series) {
    if (!best || item[1].count > best[1].count) best = item;
  }
  if (!best) return DEFAULT_PRODUCT_CODE;

  const [prefix, { max, width }] = best;
  const taken = new Set(existingCodes.map(c => (c || '').trim().toUpperCase()));
  let n = max + 1;
  let code = `${prefix}${String(n).padStart(width, '0')}`;
  while (taken.has(code)) code = `${prefix}${String(++n).padStart(width, '0')}`;
  return code;
}
