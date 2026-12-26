/**
 * Pedidos del punto de venta: cómo se lee una venta de la base y cómo se arma
 * un pedido nuevo. Lo usan la caja, sus pestañas y la ventana de Pedidos.
 */
import { POSOrder } from '../types/pos';
import { resolvePriceLevel } from './priceLevel';
import { newId } from './ids';
import { getMexicoCityDateString } from './timezone';

/** Datos del pedido que se guardan solo si la base de datos ya tiene las columnas. */
export const orderExtras = (order: Partial<POSOrder>) => ({
  observations: order.observations || '',
  driver: order.driver || '',
  seller: order.seller || '',
  route: order.route || ''
});

/** Columnas de una venta con sus partidas, pagos y quién la hizo. */
export const ORDER_SELECT = `
          *,
          sale_items (
            *,
            products ( price1, price2, price3, price4, price5 )
          ),
          payments (
            id,
            amount,
            payment_method,
            reference,
            date,
            created_at
          ),
          users:created_by (
            id,
            name,
            email
          )
        `;

/** Una venta de la base convertida a pedido del punto de venta. */
export const toPOSOrder = (sale: any): POSOrder => ({
  id: sale.id,
  client_id: sale.client_id,
  client_name: sale.client_name,
  date: sale.date,
  items: sale.sale_items.map((item: any) => {
    const prices = item.products ? [item.products.price1, item.products.price2, item.products.price3, item.products.price4, item.products.price5] : [];
    return {
      id: item.id,
      product_id: item.product_id,
      product_name: item.product_name,
      product_code: '',
      quantity: item.quantity,
      price_level: resolvePriceLevel(item.price, prices, item.price_level) ?? 1,
      unit_price: item.price,
      total: item.total,
      ...(Number(item.tara) > 0 ? { tara: Number(item.tara) } : {}),
      ...(Number(item.cajas) > 0 ? { cajas: Number(item.cajas) } : {})
    };
  }),
  subtotal: Number(sale.total || 0),
  discount_total: 0,
  // total = lo que falta cobrar; sale_total = importe de la venta.
  total: sale.remaining_balance || sale.total,
  sale_total: Number(sale.total || 0),
  amount_paid: Number(sale.amount_paid || 0),
  remaining_balance: Number(sale.remaining_balance || 0),
  status: sale.status,
  is_credit: sale.status === 'pending' && Number(sale.remaining_balance || 0) > 0,
  ...orderExtras(sale),
  is_invoice: false,
  is_quote: false,
  is_external: false,
  created_by: sale.created_by,
  created_by_name: sale.users?.name || sale.users?.email || 'Usuario',
  created_at: sale.created_at,
  payments: sale.payments || []
});

/** Pedido nuevo, vacío, a nombre de `createdBy`. */
export function newPOSOrder(
  createdBy: string | null | undefined,
  clientName: string = 'Cliente General',
  clientId: string | null = null
): POSOrder {
  return {
    id: `temp-${Date.now()}`,
    // Id definitivo de la venta: el ticket y Mis Pedidos muestran el mismo folio.
    sale_id: newId(),
    client_id: clientId,
    client_name: clientName,
    date: getMexicoCityDateString(),
    items: [],
    subtotal: 0,
    discount_total: 0,
    total: 0,
    status: 'draft',
    is_credit: false,
    is_invoice: false,
    is_quote: false,
    is_external: false,
    observations: '',
    driver: '',
    seller: '',
    route: '',
    created_by: createdBy || '',
    created_at: new Date().toISOString()
  };
}

/**
 * Ventas que la caja tiene siempre: las de `sinceDate` en adelante (por la
 * fecha de la venta) y los pedidos guardados de cualquier día. Las de días
 * anteriores se piden en la ventana de Pedidos al escoger Semana, Mes, Todo o
 * Rango.
 */
export const ordersWindowFilter = (sinceDate: string) =>
  `date.gte.${sinceDate},status.in.(saved,draft)`;

/** Supabase entrega máximo 1,000 filas por consulta: pide página por página. */
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000
): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<unknown>();
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw error;
    for (const row of data || []) {
      const id = (row as any)?.id;
      // Si entra una venta mientras se pide, las páginas se recorren: sin repetir.
      if (id !== undefined && seen.has(id)) continue;
      if (id !== undefined) seen.add(id);
      rows.push(row);
    }
    if ((data?.length ?? 0) < pageSize) break;
  }
  return rows;
}
