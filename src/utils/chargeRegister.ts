// Caja donde entró el dinero de una venta. Una nota la puede hacer una persona y
// cobrarla otra en su caja; el dinero queda en la caja de quien cobró.

import { isCreditSettlementPayment } from './creditHistory';

export interface ChargePayment {
  created_by?: string | null;
  created_at?: string | null;
  reference?: string | null;
  payment_method?: string | null;
}

export interface RegisterWindow {
  id: string;
  opened_at: string;
  closed_at?: string | null;
}

/** Primer pago del cobro de la venta. No cuenta abonos, vales ni devoluciones
 *  posteriores: esos se hacen después y pueden ser en otra caja. */
export function pickChargePayment<T extends ChargePayment>(payments: T[] | null | undefined): T | null {
  let first: T | null = null;
  for (const payment of payments || []) {
    if (!payment.created_by || !payment.created_at) continue;
    if (isCreditSettlementPayment(payment)) continue;
    if (!first || new Date(payment.created_at).getTime() < new Date(first.created_at as string).getTime()) {
      first = payment;
    }
  }
  return first;
}

/** La caja que esa persona tenía abierta en ese momento (la más reciente). */
export function pickRegisterAt<T extends RegisterWindow>(registers: T[] | null | undefined, at: string): T | null {
  const time = new Date(at).getTime();
  let best: T | null = null;
  for (const register of registers || []) {
    const opened = new Date(register.opened_at).getTime();
    const closed = register.closed_at ? new Date(register.closed_at).getTime() : Infinity;
    if (opened > time || closed < time) continue;
    if (!best || opened > new Date(best.opened_at).getTime()) best = register;
  }
  return best;
}
