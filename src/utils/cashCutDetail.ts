// Datos del detalle del pre-corte y del corte: ventas y movimientos de la caja.

import { supabase } from '../lib/supabase';
import type { CashCutMovement, CashCutSale } from './cashCutTicket';

interface RegisterRef {
  id: string;
  opened_at: string;
  closed_at?: string | null;
}

/** Ventas cobradas en la caja (las que tienen su caja) y las hechas sin conexión
 *  por ese usuario mientras la caja estaba abierta (no tienen caja). */
export async function fetchCashCutSales(register: RegisterRef, userId: string | null | undefined): Promise<CashCutSale[]> {
  const byRegister = supabase.from('sales')
    .select('id, client_name, total, status, created_at')
    .eq('caja_id', register.id)
    .neq('status', 'saved')
    .neq('status', 'draft');
  let offline = supabase.from('sales')
    .select('id, client_name, total, status, created_at')
    .is('caja_id', null)
    .eq('created_by', userId || '')
    .neq('status', 'saved')
    .neq('status', 'draft')
    .gte('created_at', register.opened_at);
  if (register.closed_at) offline = offline.lte('created_at', register.closed_at);

  const [{ data: own, error }, { data: offlineSales }] = await Promise.all([byRegister, userId ? offline : Promise.resolve({ data: [] as any[] })]);
  if (error) throw error;
  const seen = new Set<string>();
  return [...(own || []), ...(offlineSales || [])]
    .filter((s: any) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
    .sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map((s: any) => ({ id: s.id, client_name: s.client_name, total: Number(s.total) || 0, status: s.status }));
}

/** Gastos, retiros y entradas registrados con el número de esta caja. */
export async function fetchCashCutMovements(register: RegisterRef): Promise<CashCutMovement[]> {
  let query = supabase.from('cash_movements')
    .select('cargo, descripcion, monto, created_at')
    .eq('numero_caja', `CAJA-${register.id}`)
    .neq('estatus', false)
    .gte('created_at', register.opened_at)
    .order('created_at', { ascending: true });
  if (register.closed_at) query = query.lte('created_at', register.closed_at);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map((m: any) => ({ cargo: m.cargo, descripcion: m.descripcion, monto: Number(m.monto) || 0 }));
}

/** Descarga el texto como ticket para la impresora de la caja (*_ffd.txt). */
export function downloadTicketText(text: string, fileName: string): void {
  const name = fileName.endsWith('_ffd.txt') ? fileName : fileName.replace(/\.txt$/, '') + '_ffd.txt';
  const blob = new Blob([text.replace(/\x0C/g, '') + '\n\x0C'], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
