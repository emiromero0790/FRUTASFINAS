/** Importe con comas de miles y dos decimales, sin signo de pesos: 10546 → "10,546.00". */
export function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  const [whole, cents] = Math.abs(n).toFixed(2).split('.');
  const sign = n < 0 && Number(Math.abs(n).toFixed(2)) > 0 ? '-' : '';
  return `${sign}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`;
}

/** Igual que formatMoney, con el signo de pesos: 1940 → "$1,940.00", -5 → "-$5.00". */
export function money(value: number | string | null | undefined): string {
  const text = formatMoney(value);
  return text.startsWith('-') ? `-$${text.slice(1)}` : `$${text}`;
}

/** Lee un importe escrito con o sin comas ni signo de pesos: "$10,546.00" → 10546. */
export function parseMoney(text: string | null | undefined): number {
  const n = parseFloat(String(text ?? '').replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
}
