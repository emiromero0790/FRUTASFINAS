import { v5 as uuidv5 } from 'uuid';
import { supabase } from '../lib/supabase';

// Espacio fijo para derivar ids: la misma venta siempre da el mismo id de movimiento,
// así un reintento no registra dos veces la transferencia.
const SALE_TRANSFER_NAMESPACE = '6f1c2a52-6d0e-4b8f-9a55-1f4b7a0e3c21';

/** Al cancelar una venta pagada con transferencia, registra la salida contraria. */
export async function reverseSaleTransfer(saleId: string, folio: string): Promise<void> {
  await reverseBankMovement(
    uuidv5(`${saleId}:transfer`, SALE_TRANSFER_NAMESPACE),
    uuidv5(`${saleId}:transfer:reverse`, SALE_TRANSFER_NAMESPACE),
    `Cancelación venta POS #${folio} - transferencia`
  );
}

/** Registra en Movimientos Bancarios la transferencia con que se pagó una venta del POS. */
export async function registerSaleTransfer(saleId: string, accountId: string | undefined, amount: number, folio: string): Promise<boolean> {
  if (!saleId || !accountId || !(amount > 0)) return false;
  const { data: account } = await supabase
    .from('bank_accounts').select('id, banco, numero_cuenta, saldo').eq('id', accountId).maybeSingle();
  if (!account) return false;
  return registerBankMovement({
    id: uuidv5(`${saleId}:transfer`, SALE_TRANSFER_NAMESPACE),
    account,
    tipo: 'deposito',
    monto: amount,
    concepto: `Venta POS #${folio} - transferencia`,
    referencia: folio
  });
}
import { getMexicoCityDateString } from './timezone';

export interface BankAccountRef {
  id?: string;
  banco: string;
  numero_cuenta: string;
  saldo?: number | null;
}

interface BankMovementInput {
  /** Mismo id que la operación que lo origina: evita registrarlo dos veces y
   *  permite encontrarlo si la operación se cancela. */
  id: string;
  account: BankAccountRef;
  tipo: 'deposito' | 'retiro' | 'transferencia' | 'comision';
  monto: number;
  concepto: string;
  referencia?: string;
}

/** Registra dinero que entra o sale de una cuenta bancaria. El saldo parte del
 *  último movimiento de esa cuenta, igual que la pantalla del ERP. No lanza
 *  error: la venta ya está cobrada y no debe detenerse por este registro. */
export async function registerBankMovement({ id, account, tipo, monto, concepto, referencia }: BankMovementInput): Promise<boolean> {
  if (!account?.banco || !(monto > 0)) return false;
  try {
    const { data: last } = await supabase
      .from('bank_movements')
      .select('saldo_nuevo')
      .eq('banco', account.banco)
      .eq('cuenta', account.numero_cuenta || '')
      .order('created_at', { ascending: false })
      .limit(1);

    const before = Number(last?.[0]?.saldo_nuevo ?? account.saldo ?? 0);
    const after = tipo === 'deposito' ? before + monto : before - monto;

    const { error } = await supabase.from('bank_movements').insert({
      id,
      fecha: getMexicoCityDateString(),
      banco: account.banco,
      cuenta: account.numero_cuenta || '',
      tipo,
      concepto,
      monto: Number(monto.toFixed(2)),
      saldo_anterior: Number(before.toFixed(2)),
      saldo_nuevo: Number(after.toFixed(2)),
      referencia: referencia || ''
    });
    // 23505: este movimiento ya estaba registrado.
    if (error && error.code !== '23505') throw error;
    return true;
  } catch (err) {
    console.error('No se pudo registrar el movimiento bancario:', err);
    return false;
  }
}

/** Cancela un movimiento bancario con otro en sentido contrario, para que el
 *  historial de la cuenta no pierda el registro original. */
export async function reverseBankMovement(originalId: string, reverseId: string, concepto: string): Promise<void> {
  const { data: original } = await supabase
    .from('bank_movements')
    .select('banco, cuenta, tipo, monto, referencia')
    .eq('id', originalId)
    .maybeSingle();
  if (!original) return;
  await registerBankMovement({
    id: reverseId,
    account: { banco: original.banco, numero_cuenta: original.cuenta },
    tipo: original.tipo === 'deposito' ? 'retiro' : 'deposito',
    monto: Number(original.monto),
    concepto,
    referencia: original.referencia
  });
}
