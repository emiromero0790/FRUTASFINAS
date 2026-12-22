/**
 * Revisión de existencia al cobrar. La existencia se pide a la base justo antes
 * de cobrar, solo de los productos del pedido, para que dos cajas no vendan lo
 * mismo en los segundos en que la pantalla todavía no se actualiza.
 */

export interface StockIssue {
  product_name: string;
  required: number;
  available: number;
}

interface CheckItem {
  product_id?: string | null;
  product_name: string;
  quantity: number;
}

/**
 * Productos del pedido cuya existencia no alcanza. `stockOf` da la existencia
 * de cada producto (undefined = no se conoce y no se revisa). Al editar una
 * venta, `returns` es lo que regresará de la venta original al cobrar.
 */
export function findStockIssues(
  items: CheckItem[],
  stockOf: (productId: string) => number | undefined,
  returns: Record<string, number> = {}
): StockIssue[] {
  const issues: StockIssue[] = [];
  for (const item of items) {
    if (!item.product_id) continue;
    const stock = stockOf(item.product_id);
    if (stock === undefined) continue;
    const available = stock + (returns[item.product_id] || 0);
    if (Number(item.quantity) > available) {
      issues.push({ product_name: item.product_name, required: Number(item.quantity), available });
    }
  }
  return issues;
}

/** Junta la existencia de la base (si se pudo leer) con la que ya tiene la caja. */
export function stockLookup(
  current: Map<string, number> | null,
  local: Array<{ id: string; stock: number }> = []
): (productId: string) => number | undefined {
  return productId => {
    if (current?.has(productId)) return current.get(productId);
    const product = local.find(p => p.id === productId);
    return product ? Number(product.stock) || 0 : undefined;
  };
}
