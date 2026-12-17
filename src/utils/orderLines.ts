// Un mismo producto puede estar en varios renglones del pedido (cada vez que se
// agrega queda en su propio renglón). El inventario y el reparto por almacén se
// calculan por producto, sumando todos sus renglones.

const round3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;

/** Un elemento por producto, con la cantidad de todos sus renglones sumada. */
export function mergeByProduct<T extends { product_id: string; quantity: number }>(items: T[]): T[] {
  const byProduct = new Map<string, T>();
  for (const item of items) {
    const previous = byProduct.get(item.product_id);
    byProduct.set(item.product_id, previous
      ? { ...previous, quantity: round3(previous.quantity + (Number(item.quantity) || 0)) }
      : { ...item, quantity: round3(item.quantity) });
  }
  return [...byProduct.values()];
}

/** Cantidad de un producto en el pedido, sin contar el renglón indicado. */
export function quantityInOrder(
  items: Array<{ id?: string; product_id: string; quantity: number }>,
  productId: string,
  exceptItemId?: string
): number {
  return round3(items
    .filter(item => item.product_id === productId && item.id !== exceptItemId)
    .reduce((sum, item) => sum + (Number(item.quantity) || 0), 0));
}

type WarehouseShare = { warehouse_id: string; warehouse_name: string; quantity: number };

/** Para la función sync_offline_sale de Supabase, que aplica el reparto del
 *  producto en CADA renglón de ese producto: si el producto va en 2 renglones,
 *  manda la mitad del reparto para que el almacén se descuente una sola vez. */
export function distributionPerLine(
  items: Array<{ product_id: string }>,
  distribution: Record<string, WarehouseShare[]> | null | undefined
): Record<string, WarehouseShare[]> {
  const lines = new Map<string, number>();
  for (const item of items) lines.set(item.product_id, (lines.get(item.product_id) || 0) + 1);
  const result: Record<string, WarehouseShare[]> = {};
  for (const [productId, shares] of Object.entries(distribution || {})) {
    const count = lines.get(productId) || 1;
    result[productId] = count > 1 && Array.isArray(shares)
      ? shares.map(share => ({ ...share, quantity: Math.round((Number(share.quantity) || 0) / count * 1e6) / 1e6 }))
      : shares;
  }
  return result;
}
