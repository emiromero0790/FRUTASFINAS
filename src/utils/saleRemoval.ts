import { supabase } from '../lib/supabase';
import { archivePaymentMethod } from './cashRegisterDeletions';
import { advanceNetUse } from './advanceUsage';
import { getMexicoCityDateString } from './timezone';
import { writeWithOptional } from './tolerantWrite';
import { saleFolio } from './ids';
import { reverseSaleTransfer } from './bankMovement';
import { pickChargePayment, pickRegisterAt } from './chargeRegister';

export interface RemovalOptions {
  type: 'deleted' | 'edited';
  reason: string;
  user: { id?: string | null; name?: string | null };
  /** Caja abierta de quien cancela: de ahí sale el dinero que se devuelve.
   *  En una edición se usa la caja donde se cobró la venta original. */
  cajaId: string | null;
}

export interface RemovalResult {
  removed: boolean;
  /** La venta ya no existía (otra caja la canceló o se editó antes). */
  alreadyGone: boolean;
  wasCharged: boolean;
}

/** Regresa al almacén BODEGA lo que salió por una venta. */
export async function returnStock(
  items: { product_id: string | null; product_name: string; quantity: number }[],
  reference: string,
  user: { id?: string | null; name?: string | null }
): Promise<void> {
  const { data: bodega } = await supabase
    .from('almacenes').select('id').eq('nombre', 'BODEGA').eq('activo', true).maybeSingle();

  for (const item of items) {
    if (!item.product_id) continue;
    const qty = Number(item.quantity) || 0;
    const { data: product, error } = await supabase
      .from('products').select('stock, name').eq('id', item.product_id).single();
    if (error || !product) throw new Error(`No se encontró el producto ${item.product_name}; no se pudo regresar al inventario.`);

    const { error: stockError } = await supabase
      .from('products')
      .update({ stock: parseFloat((Number(product.stock || 0) + qty).toFixed(3)) })
      .eq('id', item.product_id);
    if (stockError) throw stockError;

    if (bodega) {
      const { data: existing } = await supabase
        .from('stock_almacenes').select('stock').eq('almacen_id', bodega.id).eq('product_id', item.product_id).maybeSingle();
      if (existing) {
        await supabase.from('stock_almacenes')
          .update({ stock: parseFloat((Number(existing.stock || 0) + qty).toFixed(3)) })
          .eq('almacen_id', bodega.id).eq('product_id', item.product_id);
      } else {
        await supabase.from('stock_almacenes').insert({ almacen_id: bodega.id, product_id: item.product_id, stock: qty });
      }
    }

    await supabase.from('inventory_movements').insert({
      product_id: item.product_id,
      product_name: product.name,
      type: 'entrada',
      quantity: qty,
      date: getMexicoCityDateString(),
      reference,
      user_name: user.name || 'Sistema',
      created_by: user.id || null
    });
  }
}

/** Devoluciones que ya tiene una venta (vales o efectivo). Una venta así no se
 *  cancela ni se edita: el cliente ya recibió ese dinero o ese saldo. */
export async function findSaleReturns(saleId: string): Promise<string[]> {
  const folio = saleId.slice(-8).toUpperCase();
  const [{ data: vales, error: valesError }, { data: cashReturns, error: cashError }] = await Promise.all([
    supabase.from('vales_devolucion').select('folio_vale').eq('folio_remision', folio),
    supabase.from('cash_movements').select('id')
      .ilike('cargo', 'DEVOLUCION EFECTIVO:%')
      .ilike('descripcion', `%Venta: ${folio}%`)
      .neq('estatus', false)
  ]);
  if (valesError || cashError) throw valesError || cashError;
  return [
    ...(vales || []).map((v: any) => `vale ${v.folio_vale}`),
    ...(cashReturns || []).map(() => 'devolución en efectivo')
  ];
}

/** Devuelve a vales y anticipos lo que la venta había usado de ellos. */
async function restoreValesAndAdvances(saleId: string, payments: any[]): Promise<void> {
  for (const p of payments) {
    const method = (p.payment_method || '').toLowerCase();
    const amount = Number(p.amount) || 0;
    if (amount <= 0) continue;

    // 'vales' = vale usado para pagar en la caja (un renglón por vale). Los abonos hechos
    // con una devolución ('vale') no se regresan: esa venta no se puede cancelar.
    if (method === 'vales' && p.reference) {
      const { data: vale } = await supabase
        .from('vales_devolucion').select('id, disponible, importe').eq('folio_vale', p.reference).maybeSingle();
      // Nunca más de lo que el vale tenía: las ventas antiguas con varios vales guardaron
      // todo con el folio del primero.
      const back = vale ? Math.min(amount, Math.max(0, Number(vale.importe || 0) - Number(vale.disponible || 0))) : 0;
      if (vale && back > 0.004) {
        await supabase.from('vales_devolucion')
          .update({ disponible: parseFloat((Number(vale.disponible || 0) + back).toFixed(2)), estatus: 'HABILITADO' })
          .eq('id', vale.id);
      }
    }
  }

  // Cada anticipo guarda sus usos en la descripción como |USO:folio:fecha:monto. A cada
  // uno se le regresa lo que esta venta usó de él (una venta puede usar varios).
  const folio = saleId.slice(-6);
  const { data: advances, error } = await supabase
    .from('cash_movements').select('id, descripcion')
    .eq('cargo', 'Anticipo de Cliente').ilike('descripcion', `%|USO:${folio}:%`);
  if (error) throw error;
  for (const advance of advances || []) {
    const net = advanceNetUse(advance.descripcion || '', folio);
    if (net <= 0.004) continue;
    await supabase.from('cash_movements')
      .update({ descripcion: `${advance.descripcion}|USO:REV-${folio}:${getMexicoCityDateString()}:-${net.toFixed(2)}` })
      .eq('id', advance.id);
  }
}

/** Caja donde entró el dinero de la venta: la que tenía abierta quien la cobró.
 *  Si no hay pagos (venta a crédito), la caja guardada en la venta. */
async function chargeRegisterId(sale: any, payments: any[]): Promise<string | null> {
  const charge = pickChargePayment(payments);
  if (charge?.created_by && charge.created_at) {
    const { data: registers } = await supabase
      .from('cash_registers')
      .select('id, opened_at, closed_at')
      .eq('user_id', charge.created_by)
      .lte('opened_at', charge.created_at)
      .order('opened_at', { ascending: false })
      .limit(10);
    const register = pickRegisterAt(registers || [], charge.created_at);
    if (register) return register.id;
  }
  return sale.caja_id || null;
}

/** Cancela una venta o pedido: la archiva, la borra y regresa existencias,
 *  crédito, vales y anticipos. Cada efecto se aplica solo una vez. */
export async function removeSale(saleId: string, options: RemovalOptions): Promise<RemovalResult> {
  const { data: sale, error: saleError } = await supabase.from('sales').select('*').eq('id', saleId).maybeSingle();
  if (saleError) throw saleError;
  if (!sale) return { removed: false, alreadyGone: true, wasCharged: false };

  const returns = await findSaleReturns(saleId);
  if (returns.length > 0) {
    throw new Error(`La venta #${saleFolio(saleId)} ya tiene devoluciones (${returns.join(', ')}). `
      + 'No se puede cancelar ni editar porque el cliente ya recibió ese dinero o saldo. Consulte al administrador.');
  }

  const [{ data: items, error: itemsError }, { data: payments, error: paymentsError }] = await Promise.all([
    supabase.from('sale_items').select('product_id, product_name, quantity').eq('sale_id', saleId),
    supabase.from('payments').select('amount, payment_method, reference, created_by, created_at').eq('sale_id', saleId)
  ]);
  if (itemsError || paymentsError) throw itemsError || paymentsError;

  // Un pedido guardado nunca descontó existencias ni pasó por la caja.
  const wasCharged = sale.status === 'paid' || sale.status === 'pending';

  const paymentMethod = archivePaymentMethod(payments || [], sale);

  // Una venta editada se resta de la caja donde se cobró, aunque la copia se cobre
  // en otra: así la caja original deja de contarla y la nueva suma el cobro completo.
  // Al cancelar, el dinero se devuelve de la caja de quien cancela.
  const archiveCajaId = options.type === 'edited' && wasCharged
    ? (await chargeRegisterId(sale, payments || [])) || options.cajaId
    : options.cajaId;

  // 1. Archivo: el corte resta las ventas canceladas a partir de este registro.
  const archive = {
    original_sale_id: sale.id,
    client_id: sale.client_id || null,
    client_name: sale.client_name || '',
    date: sale.date || null,
    total: sale.total || 0,
    amount_paid: sale.amount_paid || 0,
    remaining_balance: sale.remaining_balance || 0,
    status: sale.status || '',
    payment_method: paymentMethod,
    is_credit: Number(sale.remaining_balance || 0) > 0,
    observations: sale.observations || '',
    driver: sale.driver || '',
    seller: sale.seller || '',
    route: sale.route || '',
    created_by: sale.created_by || null,
    created_at: sale.created_at || null,
    updated_at: sale.updated_at || null,
    deleted_at: new Date().toISOString(),
    deleted_by: options.user.id || null,
    deletion_type: options.type,
    caja_id: archiveCajaId
  };
  const { data: archived, error: archiveError } = await writeWithOptional(
    extra => supabase.from('deleted_sales').insert({ ...archive, ...extra }).select('id').single(),
    { deletion_reason: options.reason }
  );
  if (archiveError && wasCharged) {
    throw new Error('No se pudo registrar la cancelación; la venta no se tocó. ' + archiveError.message);
  }

  // 2. Se borra la venta. Si otra caja la borró primero, no se repite nada.
  let { data: deleted, error: deleteError } = await supabase.from('sales').delete().eq('id', saleId).select('id');
  if (deleteError?.code === '23503') {
    // La base de datos no borra en cascada: primero los renglones y pagos.
    await supabase.from('sale_items').delete().eq('sale_id', saleId);
    await supabase.from('payments').delete().eq('sale_id', saleId);
    await supabase.from('remisiones').delete().eq('sale_id', saleId);
    ({ data: deleted, error: deleteError } = await supabase.from('sales').delete().eq('id', saleId).select('id'));
  }
  if (deleteError || !deleted?.length) {
    if (archived?.id) await supabase.from('deleted_sales').delete().eq('id', archived.id);
    if (deleteError) throw deleteError;
    return { removed: false, alreadyGone: true, wasCharged };
  }

  // 3. Solo después de borrar la venta se regresan existencias, crédito, vales y anticipos.
  if (wasCharged) {
    const remaining = Number(sale.remaining_balance || 0);
    if (sale.client_id && remaining > 0) {
      const { data: client } = await supabase.from('clients').select('balance').eq('id', sale.client_id).single();
      if (client) {
        await supabase.from('clients')
          .update({ balance: Math.max(0, parseFloat((Number(client.balance || 0) - remaining).toFixed(2))) })
          .eq('id', sale.client_id);
      }
    }
    await restoreValesAndAdvances(saleId, payments || []);
    if ((payments || []).some((p: any) => p.payment_method === 'transfer')) {
      await reverseSaleTransfer(saleId, saleFolio(saleId));
    }
    await returnStock(
      items || [],
      `${options.type === 'edited' ? 'EDICION' : 'REVERSION'}-VENTA-${saleFolio(saleId)}`,
      options.user
    );
  }

  return { removed: true, alreadyGone: false, wasCharged };
}
