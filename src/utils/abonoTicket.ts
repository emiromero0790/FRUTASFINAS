// Ticket de abono a crédito: solo lo esencial, como el ticket de "PAGO REMISIÓN
// CRÉDITO" que usaban antes (encabezado, fecha, cliente, folio / anterior /
// pago / saldo y con qué pagó).

import { compactTicket, centerText, TICKET_WIDTH } from './ticketItems';
import { formatMoney, parseMoney } from './money';

export interface AbonoTicketRow {
  /** Folio de la venta (6 caracteres). */
  folio: string;
  /** Lo que debía de esa venta antes del abono. */
  anterior: number;
  pago: number;
}

export interface AbonoTicketData {
  cajero: string;
  fecha: string;
  hora: string;
  cliente: string;
  referencia: string;
  rows: AbonoTicketRow[];
  /** Formas de pago con su importe, por ejemplo [['SU PAGO EFECTIVO', 4000]]. */
  pagos: Array<[string, number]>;
  cambio?: number;
  /** Lo que le queda al vale después del abono. */
  saldoVale?: number;
}

// FOLIO, ANTERIOR, PAGO, SALDO: 7 + 3 × 12 + 3 espacios = 46 (TICKET_WIDTH).
const COLS = [7, 12, 12, 12];
const row = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(COLS[i]) : c.padStart(COLS[i]))).join(' ');

export function abonoTicketText(data: AbonoTicketData): string {
  const rule = '-'.repeat(TICKET_WIDTH);
  const lines = [
    centerText('DURAN ERP - PUNTO DE VENTA'),
    `BODEGA - CAJA: ${data.cajero}`,
    'PEPINO 18-19, CENTRAL DE ABASTOS,',
    'MORELIA, MICHOACAN CP 58118',
    '4433336812 Y 4434270991 WHATS: 4437334131',
    'EMAIL: administracion@duranfrutasfinas.com',
    `${data.fecha} ${data.hora}`.padStart(TICKET_WIDTH),
    'PAGO REMISION CREDITO',
    data.cliente,
    `REF: ${data.referencia}`,
    row(['FOLIO', 'ANTERIOR', 'PAGO', 'SALDO']),
    rule,
    ...data.rows.map(r => row([
      r.folio.toUpperCase().slice(0, COLS[0]),
      formatMoney(r.anterior),
      formatMoney(r.pago),
      formatMoney(Math.max(0, r.anterior - r.pago))
    ])),
    rule,
    ...data.pagos
      .filter(([, amount]) => amount > 0.004)
      .map(([label, amount]) => centerText(`${label}: ${formatMoney(amount)}`)),
    ...((data.cambio || 0) > 0.004 ? [centerText(`CAMBIO: ${formatMoney(data.cambio)}`)] : []),
    ...((data.saldoVale || 0) > 0.004 ? [centerText(`SALDO DEL VALE: ${formatMoney(data.saldoVale)}`)] : [])
  ];
  return compactTicket(lines.join('\n'));
}

/** Lo abonado en un ticket de abono guardado: el "TOTAL ABONADO" de los
 *  tickets anteriores o, en el ticket compacto, la suma de la columna PAGO. */
export function abonoTicketTotal(text: string): number | undefined {
  const total = text.match(/TOTAL ABONADO:\s*\$?\s*([\d,]+(?:\.\d+)?)/);
  if (total) return parseMoney(total[1]);
  const lines = text.split('\n').map(line => line.trim());
  const header = lines.findIndex(line => /^FOLIO\s+ANTERIOR\s+PAGO\s+SALDO$/.test(line));
  if (header === -1) return undefined;
  let sum = 0;
  let rows = 0;
  for (const line of lines.slice(header + 1)) {
    if (/^-+$/.test(line)) {
      if (rows > 0) break;
      continue;
    }
    const cells = line.match(/^(\S+)\s+(-?[\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})$/);
    if (!cells) break;
    sum += parseMoney(cells[3]);
    rows++;
  }
  return rows > 0 ? Math.round(sum * 100) / 100 : undefined;
}
