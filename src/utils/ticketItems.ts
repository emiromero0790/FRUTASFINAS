// Cajas, tara y renglones de productos de los tickets.
//
// La cantidad del artículo es siempre el peso neto. Con tara se guarda además
// el peso de la tara (kg) y el número de cajas; el peso bruto es neto + tara.
// Así, si después se cambia la cantidad en el pedido, los tres pesos siguen
// cuadrando.

import { money } from './money';

export interface TaraInfo {
  /** Kilos de tara de todo el renglón (peso de la tara × cajas). */
  tara: number;
  /** Cajas que se llevan en ese renglón. */
  cajas: number;
}

export interface TicketItem {
  product_name: string;
  quantity: number;
  unit_price: number;
  total: number;
  tara?: number | null;
  cajas?: number | null;
}

const round3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;

/** Suma la tara y las cajas de dos capturas del mismo producto. */
export function addTara(a: Partial<TaraInfo> | undefined, b: Partial<TaraInfo> | undefined): Partial<TaraInfo> {
  const tara = round3((Number(a?.tara) || 0) + (Number(b?.tara) || 0));
  const cajas = round3((Number(a?.cajas) || 0) + (Number(b?.cajas) || 0));
  return {
    ...(tara > 0 ? { tara } : {}),
    ...(cajas > 0 ? { cajas } : {})
  };
}

/** Cajas que se lleva el cliente en todo el pedido. */
export function orderBoxes(items: Array<{ cajas?: number | null }>): number {
  return round3(items.reduce((sum, item) => sum + (Number(item.cajas) || 0), 0));
}

/** Peso bruto, tara y peso neto de un renglón. */
export function itemWeights(item: TicketItem): { bruto: number; tara: number; neto: number } {
  const neto = round3(item.quantity);
  const tara = round3(Math.max(0, Number(item.tara) || 0));
  return { bruto: round3(neto + tara), tara, neto };
}

/** Kilos con los decimales necesarios (al menos uno): 123.0, 12.5, 10.125. */
export function formatKg(n: number): string {
  const fixed = round3(n).toFixed(3).replace(/0+$/, '');
  return fixed.endsWith('.') ? `${fixed}0` : fixed;
}

/** Número de cajas sin decimales de más: 5, 2.5. */
export function formatBoxes(n: number): string {
  return String(round3(n));
}

// Columnas del renglón de números (46 caracteres, cabe en el papel de 80 mm).
const COLS = [8, 7, 8, 9, 10];
export const TICKET_WIDTH = COLS.reduce((a, b) => a + b, 0) + COLS.length - 1;

const row = (cells: string[]) => cells.map((c, i) => c.padStart(COLS[i])).join(' ');

/** Importe con comas ($1,940.00). Si con comas no cabe en la columna, va sin
 *  ellas ($150000.00), como antes, para no recorrer el renglón. */
function columnMoney(value: number | string | null | undefined, width: number): string {
  const withCommas = money(value);
  return withCommas.length <= width ? withCommas : `$${(Number(value) || 0).toFixed(2)}`;
}

export const TICKET_ITEMS_HEADER = row(['P.BRUTO', 'TARA', 'P.NETO', 'P.U.', 'TOTAL']);

/** Dos renglones por producto: nombre (con cajas si las hay) y números. */
export function ticketItemLines(item: TicketItem): string[] {
  const { bruto, tara, neto } = itemWeights(item);
  const cajas = Number(item.cajas) || 0;
  const name = `${cajas > 0 ? `${formatBoxes(cajas)} Cj - ` : ''}${item.product_name || ''}`;
  return [
    name.length > TICKET_WIDTH ? name.substring(0, TICKET_WIDTH) : name,
    row([
      formatKg(bruto),
      formatKg(tara),
      formatKg(neto),
      columnMoney(item.unit_price, COLS[3]),
      columnMoney(item.total, COLS[4])
    ])
  ];
}

/** Encabezado y renglones de productos para el texto del ticket. Si el pedido
 *  lleva cajas, termina con el total de cajas. */
export function ticketItemsText(items: TicketItem[]): string {
  const lines = [TICKET_ITEMS_HEADER, ...items.flatMap(ticketItemLines)];
  const boxes = orderBoxes(items);
  if (boxes > 0) lines.push(`CAJAS: ${formatBoxes(boxes)}`);
  return lines.join('\n');
}

/** Acomoda un texto en renglones del ancho del ticket, cortando entre palabras. */
export function wrapText(text: string, width: number = TICKET_WIDTH): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += ' ' + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

const ITEM_NUMBERS = /^([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s+\$\s*([\d.,]+)\s+\$\s*([\d.,]+)$/;

/** Lee los productos de un ticket guardado con el formato P.BRUTO/TARA/P.NETO
 *  (renglón con el nombre y renglón con los números). La cantidad es el P.NETO. */
export function parseTicketItemLines(lines: string[]): Array<{ qty: string; name: string; unitPrice: string; total: string }> {
  const start = lines.findIndex(line => /^P\.BRUTO\s+TARA\s+P\.NETO/i.test(line.trim()));
  if (start === -1) return [];
  const items: Array<{ qty: string; name: string; unitPrice: string; total: string }> = [];
  let name: string | null = null;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || /^[-=*]{3,}$/.test(line) || /^(CAJAS|SUBTOTAL|TOTAL|DESCUENTO):/i.test(line)) break;
    const numbers = line.match(ITEM_NUMBERS);
    if (numbers && name !== null) {
      items.push({ qty: numbers[3], name, unitPrice: numbers[4], total: numbers[5] });
      name = null;
    } else {
      name = line;
    }
  }
  return items;
}

/** Centra un texto en el ancho del ticket. */
export function centerText(text: string, width: number = TICKET_WIDTH): string {
  return text.length >= width ? text : text.padStart(Math.floor((width + text.length) / 2));
}

const RULE_LINE = /^\s*([=-])\1{9,}\s*$/;
const SIGNATURE_LINE = /^\s*_{5,}\s*$/;
const AMOUNT_ONLY = /^\$\s*[\d.,]+$/;

/** Título en mayúsculas sin datos, como "MONTO DEL VALE": sin ":", "$", números
 *  ni comas (así una dirección en dos renglones no se centra). */
function isHeading(text: string): boolean {
  return /[A-ZÁÉÍÓÚÑ]/.test(text) && !/[a-záéíóúñ]/.test(text) && !/[:$@=,\d]/.test(text) && !/^[-•*]\s/.test(text);
}

/** Deja un ticket más corto sin cambiar sus datos: quita los renglones vacíos
 *  (salvo hasta 2 antes de una línea de firma), pone las líneas de "=" y "-"
 *  del ancho del ticket sin repetirlas, y centra de nuevo los títulos y montos
 *  que ya venían centrados. Cada dato queda al inicio de su renglón, como lo
 *  leen la reimpresión y los reportes. */
export function compactTicket(text: string, width: number = TICKET_WIDTH): string {
  const formFeed = /\x0C\s*$/.test(text);
  const out: string[] = [];
  let blanks = 0;
  for (const raw of text.replace(/\r/g, '').replace(/\x0C/g, '').split('\n')) {
    const line = raw.replace(/\s+$/, '');
    const trimmed = line.trim();
    if (!trimmed) {
      blanks++;
      continue;
    }
    const rule = line.match(RULE_LINE);
    if (rule) {
      const previous = out[out.length - 1];
      if (previous === undefined || !RULE_LINE.test(previous)) out.push(rule[1].repeat(width));
    } else {
      if (SIGNATURE_LINE.test(line)) {
        for (let i = 0; i < Math.min(blanks, 2); i++) out.push('');
      }
      const centered = /^\s{3,}/.test(line) && (isHeading(trimmed) || AMOUNT_ONLY.test(trimmed));
      out.push(centered ? centerText(trimmed, width) : line);
    }
    blanks = 0;
  }
  return out.join('\n') + (formFeed ? '\n\x0C' : '');
}
