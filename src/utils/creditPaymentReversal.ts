import { supabase } from '../lib/supabase';
import { addToRegister } from './cashIncome';
import { reverseBankMovement } from './bankMovement';
import { newId } from './ids';

const cents = (n: number) => Math.round(n * 100) / 100;

/** Folio del abono (ABN-XXXXXX) que va al final de la descripción del movimiento. */
export function creditPaymentReference(descripcion?: string | null): string | null {
  return descripcion?.match(/ABN-[A-Z0-9]+/i)?.[0].toUpperCase() ?? null;
}

interface PaymentRow {
  id: string;
  sale_id: string;
  amount: number;
  payment_method: string;
  created_by: string;
  created_at: string;
}

export interface CreditPaymentReversal {
  sales: number;
  amount: number;
  /** Formas de pago que no se pueden revertir solas (vales, anticipos). */
  manualMethods: string[];
  registerAdjusted: boolean;
}

/**
 * Deshace un abono a crédito: borra sus pagos, devuelve el saldo a cada venta y
 * al cliente, resta el cobro de la caja (si sigue abierta) y revierte los
 * depósitos bancarios del abono. El movimiento de caja lo cancela quien llama.
 */
export async function reverseCreditPayment(reference: string): Promise<CreditPaymentReversal> {
  const { data, error } = await supabase
    .from('payments')
    .select('id, sale_id, amount, payment_method, created_by, created_at')
    .eq('reference', reference);
  if (error) throw error;
  const payments = (data || []) as PaymentRow[];
  if (!payments.length) return { sales: 0, amount: 0, manualMethods: [], registerAdjusted: false };

  const bySale = new Map<string, number>();
  for (const p of payments) bySale.set(p.sale_id, cents((bySale.get(p.sale_id) || 0) + Number(p.amount || 0)));

  const { data: sales, error: salesError } = await supabase
    .from('sales')
    .select('id, client_id, total, amount_paid')
    .in('id', [...bySale.keys()]);
  if (salesError) throw salesError;

  const { error: deleteError } = await supabase.from('payments').delete().eq('reference', reference);
  if (deleteError) throw deleteError;

  const byClient = new Map<string, number>();
  for (const sale of sales || []) {
    const reverted = bySale.get(sale.id) || 0;
    const amountPaid = Math.max(0, cents(Number(sale.amount_paid || 0) - reverted));
    const remaining = Math.max(0, cents(Number(sale.total || 0) - amountPaid));
    const { error: saleError } = await supabase
      .from('sales')
      .update({ amount_paid: amountPaid, remaining_balance: remaining, status: remaining <= 0.01 ? 'paid' : 'pending' })
      .eq('id', sale.id);
    if (saleError) throw saleError;
    if (sale.client_id) byClient.set(sale.client_id, cents((byClient.get(sale.client_id) || 0) + reverted));
  }

  for (const [clientId, amount] of byClient) {
    const { data: client } = await supabase.from('clients').select('balance').eq('id', clientId).single();
    if (client) {
      await supabase.from('clients').update({ balance: cents(Number(client.balance || 0) + amount) }).eq('id', clientId);
    }
  }

  // El cobro se sumó a la caja de quien lo hizo; solo se resta si esa caja sigue abierta.
  const sum = (method: string) => cents(payments.filter(p => p.payment_method === method).reduce((s, p) => s + Number(p.amount || 0), 0));
  const cash = sum('cash');
  const card = sum('card');
  const transfer = sum('transfer');
  let registerAdjusted = false;
  if (cash > 0 || card > 0 || transfer > 0) {
    const { data: register } = await supabase
      .from('cash_registers')
      .select('id')
      .eq('user_id', payments[0].created_by)
      .eq('status', 'open')
      .lte('opened_at', payments[0].created_at)
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (register) {
      await addToRegister(register.id, { cash: -cash, card: -card, transfer: -transfer });
      registerAdjusted = true;
    }
  }

  // Depósitos de transferencia o cheque de este abono.
  const { data: deposits } = await supabase
    .from('bank_movements')
    .select('id')
    .eq('referencia', reference)
    .eq('tipo', 'deposito');
  for (const d of deposits || []) {
    await reverseBankMovement(d.id, newId(), `Cancelación de abono ${reference}`);
  }

  const manualMethods = [...new Set(payments.map(p => p.payment_method).filter(m => m === 'vale' || m === 'anticipo'))];
  const amount = cents(payments.reduce((s, p) => s + Number(p.amount || 0), 0));
  return { sales: bySale.size, amount, manualMethods, registerAdjusted };
}
