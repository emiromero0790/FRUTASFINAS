import { matchesSearchWords } from './textSearch';

/** Pago de una venta tal como viene de la tabla payments. */
export interface CreditHistoryPayment {
  id?: string;
  amount: number | string;
  payment_method?: string | null;
  reference?: string | null;
  date?: string | null;
  created_at?: string | null;
}

/** Renglón del historial de ventas a crédito (Abonar a Crédito → Historial). */
export interface CreditHistoryRow {
  id: string;
  client_name: string;
  date: string;
  created_at?: string | null;
  total: number;
  amount_paid: number;
  balance: number;
  /** liquidada: ya se pagó toda; pendiente: debe y no ha abonado; parcial: debe y ya abonó. */
  state: 'liquidada' | 'pendiente' | 'parcial';
  /** Día del último pago de una venta liquidada. */
  settled_at?: string | null;
  payments: CreditHistoryPayment[];
}

export type CreditHistoryFilter = 'liquidadas' | 'pendientes' | 'todas';

/** Filtro de la tabla payments que encuentra los pagos hechos a una venta a
 *  crédito después de venderla: abonos (ABN-), vales aplicados a la deuda
 *  (método "vale") y devoluciones (DEV- / método "devolucion"). Una venta normal
 *  pagada con vale en el punto de venta usa el método "vales" y no entra. */
export const CREDIT_SETTLEMENT_PAYMENTS_FILTER =
  'reference.like.ABN-*,reference.like.DEV-*,payment_method.in.(devolucion,vale)';

/** El mismo criterio que CREDIT_SETTLEMENT_PAYMENTS_FILTER, para un pago ya leído. */
export function isCreditSettlementPayment(payment: Pick<CreditHistoryPayment, 'reference' | 'payment_method'>): boolean {
  const reference = String(payment.reference || '').toUpperCase();
  return reference.startsWith('ABN-') || reference.startsWith('DEV-')
    || payment.payment_method === 'devolucion' || payment.payment_method === 'vale';
}

/** Fecha y hora del último pago (la venta quedó liquidada con ese pago). */
export function lastPaymentAt(payments: CreditHistoryPayment[] | null | undefined): string | null {
  let latest: string | null = null;
  for (const payment of payments || []) {
    const when = payment.created_at || payment.date || null;
    if (when && (!latest || new Date(when).getTime() > new Date(latest).getTime())) latest = when;
  }
  return latest;
}

/** Renglones que se ven con el filtro y la búsqueda (cliente o folio), de la
 *  venta más reciente a la más antigua. */
export function filterCreditHistory(
  rows: CreditHistoryRow[],
  filter: CreditHistoryFilter,
  search: string
): CreditHistoryRow[] {
  const folioSearch = search.trim().replace(/^#/, '').toLowerCase();
  return rows
    .filter(row => filter === 'todas' || (filter === 'liquidadas' ? row.state === 'liquidada' : row.state !== 'liquidada'))
    .filter(row => matchesSearchWords(row.client_name, search)
      || (folioSearch.length >= 3 && row.id.toLowerCase().endsWith(folioSearch)))
    .sort((a, b) => sortTime(b) - sortTime(a));
}

function sortTime(row: CreditHistoryRow): number {
  const time = new Date(row.created_at || row.date).getTime();
  return Number.isFinite(time) ? time : 0;
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  cheque: 'Cheque',
  anticipo: 'Anticipo',
  vale: 'Vale',
  vales: 'Vale',
  devolucion: 'Devolución',
  mixed: 'Mixto'
};

/** Nombre en español de la forma de pago guardada. */
export function paymentMethodLabel(method: string | null | undefined): string {
  return METHOD_LABELS[String(method || '')] || String(method || '—');
}
