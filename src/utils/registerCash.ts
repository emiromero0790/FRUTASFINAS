import { supabase } from '../lib/supabase';
import { summarizeDeletedSales } from './cashRegisterDeletions';

export interface RegisterCash {
  openingAmount: number;
  /** Cobros de la caja menos lo devuelto por ventas canceladas. */
  cash: number;
  card: number;
  transfer: number;
  totalSales: number;
  /** Salidas menos entradas registradas en Movimientos de Efectivo. */
  movements: number;
  expectedCash: number;
}

/** Calcula el efectivo de una caja con la misma regla en todas las pantallas. */
export async function getRegisterCash(registerId: string): Promise<RegisterCash | null> {
  const { data: register, error } = await supabase
    .from('cash_registers')
    .select('user_id, opening_amount, total_sales, total_cash, total_card, total_transfer, opened_at, closed_at')
    .eq('id', registerId)
    .single();
  if (error || !register) return null;

  let liveQuery = supabase.from('sales').select('id').eq('created_by', register.user_id).gte('created_at', register.opened_at);
  let movementQuery = supabase.from('cash_movements').select('monto')
    .eq('numero_caja', `CAJA-${registerId}`).neq('estatus', false).gte('created_at', register.opened_at);
  if (register.closed_at) {
    liveQuery = liveQuery.lte('created_at', register.closed_at);
    movementQuery = movementQuery.lte('created_at', register.closed_at);
  }

  const [{ data: live }, { data: movementRows }, { data: deleted }] = await Promise.all([
    liveQuery,
    movementQuery,
    supabase.from('deleted_sales')
      .select('total, payment_method, status, deletion_type, original_sale_id, deleted_at')
      .eq('caja_id', registerId)
  ]);

  const removed = summarizeDeletedSales(deleted || [], new Set<string>((live || []).map((s: any) => s.id)));
  const openingAmount = Number(register.opening_amount || 0);
  const cash = Math.max(0, Number(register.total_cash || 0) - removed.cash);
  const movements = (movementRows || []).reduce((sum: number, m: any) => sum + Number(m.monto || 0), 0);

  return {
    openingAmount,
    cash,
    card: Math.max(0, Number(register.total_card || 0) - removed.card),
    transfer: Math.max(0, Number(register.total_transfer || 0) - removed.transfer),
    totalSales: Math.max(0, Number(register.total_sales || 0) - removed.total),
    movements,
    expectedCash: openingAmount + cash - movements
  };
}
