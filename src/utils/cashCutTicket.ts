// Ticket de texto del pre-corte y del corte de caja: compacto, del ancho del
// papel, sin renglones vacíos y sin secciones en cero.

import { compactTicket, centerText, TICKET_WIDTH } from './ticketItems';
import { formatMoney } from './money';

export interface CashCutSale {
  id: string;
  client_name?: string | null;
  total: number;
  /** 'pending' = a crédito (todo o en parte). */
  status?: string | null;
}

export interface CashCutMovement {
  cargo?: string | null;
  descripcion?: string | null;
  /** Positivo sale de la caja (gasto, retiro); negativo entra. */
  monto: number;
}

export interface CashCutTicketData {
  kind: 'PRE CORTE DE CAJA' | 'CORTE DE CAJA';
  cajero: string;
  cajaId: string;
  fecha: string;
  hora: string;
  horaApertura: string;
  tiempoActivo: string;
  apertura: number;
  totalVentas: number;
  efectivo: number;
  tarjeta?: number;
  transferencia?: number;
  credito?: number;
  cheque?: number;
  /** Abonos a crédito por cualquier forma de pago. */
  abonos?: number;
  /** Parte de los abonos en efectivo (ya va dentro del efectivo recibido). */
  abonosEfectivo?: number;
  /** Anticipos y vales en efectivo (ya van dentro del efectivo recibido). */
  anticipos?: number;
  salidas: number;
  esperado: number;
  /** Solo en el corte: lo que se contó y la diferencia contra lo esperado. */
  contado?: number;
  movimientos?: CashCutMovement[];
  ventas?: CashCutSale[];
}

/** Texto a la izquierda y el importe pegado a la derecha. */
export function amountLine(label: string, value: string, width: number = TICKET_WIDTH): string {
  const room = Math.max(1, width - value.length - 1);
  const text = label.length > room ? label.slice(0, room) : label;
  return `${text} ${value.padStart(width - text.length - 1)}`;
}

const nonZero = (n: number | undefined) => Math.abs(Number(n) || 0) > 0.004;

/** Concepto del movimiento y, si la hay, su descripción: "retiro a caja mayor". */
function movementLabel(m: CashCutMovement): string {
  const cargo = (m.cargo || '').replace(/\s+/g, ' ').trim();
  const descripcion = (m.descripcion || '').replace(/\s+/g, ' ').trim();
  if (!cargo) return descripcion || 'MOVIMIENTO';
  return descripcion && !cargo.toUpperCase().includes(descripcion.toUpperCase()) ? `${cargo} ${descripcion}` : cargo;
}

export function cashCutTicketText(data: CashCutTicketData): string {
  const rule = '-'.repeat(TICKET_WIDTH);
  const ventas = data.ventas || [];
  const movimientos = (data.movimientos || []).filter(m => nonZero(m.monto));
  const lines: string[] = [
    centerText('DURAN ERP - PUNTO DE VENTA'),
    centerText(data.kind),
    amountLine(`CAJA: ${data.cajero}`, `ID: ${data.cajaId}`),
    amountLine(`FECHA: ${data.fecha}`, `HORA: ${data.hora}`),
    amountLine(`APERTURA ${data.horaApertura} (${data.tiempoActivo})`, formatMoney(data.apertura)),
    rule,
    amountLine(`TOTAL VENTAS${ventas.length ? ` (${ventas.length} TICKETS)` : ''}`, formatMoney(data.totalVentas)),
    amountLine('EFECTIVO RECIBIDO', formatMoney(data.efectivo)),
    ...(nonZero(data.abonosEfectivo) ? [amountLine('  INCLUYE ABONOS EN EFECTIVO', formatMoney(data.abonosEfectivo))] : []),
    ...(nonZero(data.anticipos) ? [amountLine('  INCLUYE ANTICIPOS / VALES', formatMoney(data.anticipos))] : []),
    ...(nonZero(data.tarjeta) ? [amountLine('TARJETA', formatMoney(data.tarjeta))] : []),
    ...(nonZero(data.transferencia) ? [amountLine('TRANSFERENCIA', formatMoney(data.transferencia))] : []),
    ...(nonZero(data.cheque) ? [amountLine('CHEQUE', formatMoney(data.cheque))] : []),
    ...(nonZero(data.credito) ? [amountLine('CREDITO', formatMoney(data.credito))] : []),
    ...(nonZero(data.abonos) ? [amountLine('ABONOS A CREDITO (TODAS LAS FORMAS)', formatMoney(data.abonos))] : []),
    rule,
    'EFECTIVO ESPERADO',
    amountLine('  APERTURA', formatMoney(data.apertura)),
    amountLine('+ EFECTIVO RECIBIDO', formatMoney(data.efectivo)),
    ...(nonZero(data.salidas) ? [amountLine('- SALIDAS', formatMoney(data.salidas))] : []),
    amountLine('= ESPERADO', formatMoney(data.esperado)),
    ...(data.contado !== undefined ? [
      amountLine('CONTADO', formatMoney(data.contado)),
      amountLine('DIFERENCIA', formatMoney(data.contado - data.esperado))
    ] : []),
    ...(movimientos.length ? [
      rule,
      'SALIDAS (-) Y ENTRADAS (+)',
      ...movimientos.map(m => amountLine(
        `  ${movementLabel(m)}`,
        `${m.monto < 0 ? '+' : ''}${formatMoney(-m.monto)}`
      ))
    ] : []),
    ...(ventas.length ? [
      rule,
      'DETALLE DE VENTAS (CR = CREDITO)',
      ...ventas.map(v => amountLine(
        `#${v.id.slice(-6).toUpperCase()} ${(v.client_name || '').replace(/\s+/g, ' ').trim()}`,
        `${formatMoney(v.total)}${v.status === 'pending' ? ' CR' : ''}`
      ))
    ] : []),
    rule,
    ...(data.kind === 'PRE CORTE DE CAJA' ? [centerText('PRE-CORTE: NO ES EL CORTE OFICIAL')] : []),
    centerText('SISTEMA ERP DURAN')
  ];
  return compactTicket(lines.join('\n'));
}

/** Horas y minutos desde la apertura: "11h 2m". */
export function activeTime(openedAt: string, now: Date = new Date()): string {
  const ms = Math.max(0, now.getTime() - new Date(openedAt).getTime());
  return `${Math.floor(ms / 3600000)}h ${Math.floor((ms % 3600000) / 60000)}m`;
}
