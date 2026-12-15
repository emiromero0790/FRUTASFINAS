import { supabase } from '../lib/supabase';

/** Guarda una entrada de dinero (anticipo o abono) en cash_movements. Si la base
 *  de datos todavía no acepta el tipo 'ingreso', la guarda como 'otros' para no
 *  perder el registro; las pantallas la reconocen por su cargo. */
export async function insertCashIncome(row: Record<string, any>): Promise<{ data: any; error: any }> {
  const save = (tipo: string) => supabase.from('cash_movements').insert({ ...row, tipo }).select().single();
  const result = await save('ingreso');
  return result.error?.code === '23514' ? save('otros') : result;
}

/** Suma (o resta, con valores negativos) cobros a los totales de una caja. */
export async function addToRegister(
  registerId: string,
  amounts: { cash?: number; card?: number; transfer?: number; sales?: number }
): Promise<void> {
  const { data: register, error } = await supabase
    .from('cash_registers')
    .select('total_cash, total_card, total_transfer, total_sales')
    .eq('id', registerId)
    .single();
  if (error) throw error;

  const add = (current: unknown, extra = 0) => Number((Number(current || 0) + extra).toFixed(2));
  const { error: updateError } = await supabase
    .from('cash_registers')
    .update({
      total_cash: add(register.total_cash, amounts.cash),
      total_card: add(register.total_card, amounts.card),
      total_transfer: add(register.total_transfer, amounts.transfer),
      total_sales: add(register.total_sales, amounts.sales)
    })
    .eq('id', registerId);
  if (updateError) throw updateError;
}
