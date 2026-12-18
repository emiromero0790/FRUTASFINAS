// Reglas de inventario de Almacén: ajustes, compras y traspasos.

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/** Existencia total después de un ajuste: lo que queda en el almacén ajustado
 *  más lo que ya hay en los demás almacenes. */
export function totalAfterAdjustment(newWarehouseStock: number, otherWarehouses: number[]): number {
  const others = otherWarehouses.reduce((sum, stock) => sum + (Number(stock) || 0), 0);
  return round3(Math.max(0, newWarehouseStock) + Math.max(0, others));
}

/** Referencia del Kardex de una compra. Lleva el almacén y el final del folio
 *  interno de la compra, para poder revertirla en el almacén correcto. */
export function purchaseReference(warehouseName: string, orderId: string): string {
  return `COMPRA-${warehouseName}-${orderId.slice(-6)}`;
}

/** Almacén escrito en la referencia de una compra (COMPRA-BODEGA-123456). */
export function warehouseFromPurchaseReference(reference: string | null | undefined): string | null {
  const match = /^COMPRA-(.+)-[^-]+$/.exec(String(reference || '').trim());
  return match ? match[1] : null;
}

/** Almacén escrito en la descripción del gasto que crea una compra. */
export function warehouseFromExpenseDescription(description: string | null | undefined): string | null {
  const match = /Almacén de destino: ([^.]+)\./.exec(String(description || ''));
  return match ? match[1].trim() : null;
}

/** A qué producto entra una compra.
 *
 *  Se usa el producto escogido en la lista, por su id. Antes se buscaba por
 *  nombre: si dos productos se llamaban igual (la caja y el kilo de CIRUELA
 *  PASA SIN HUESO), la búsqueda fallaba y la compra creaba un producto nuevo
 *  con el mismo código, duplicado.
 *
 *  Si no se escogió ninguno y el nombre escrito ya existe, no se crea otro: hay
 *  que escogerlo de la lista. Solo un nombre que no existe crea un producto. */
export type PurchaseProductTarget =
  | { kind: 'existing'; productId: string }
  | { kind: 'choose'; matches: number }
  | { kind: 'new' };

export function purchaseProductTarget(
  selectedProductId: string | null | undefined,
  typedName: string,
  products: Array<{ name: string }>
): PurchaseProductTarget {
  const id = String(selectedProductId || '').trim();
  if (id) return { kind: 'existing', productId: id };
  const wanted = String(typedName || '').trim().toLowerCase();
  const matches = wanted
    ? products.filter(p => String(p.name || '').trim().toLowerCase() === wanted).length
    : 0;
  return matches > 0 ? { kind: 'choose', matches } : { kind: 'new' };
}

/** Texto para buscar un nombre exacto con ilike: % y _ se toman como letras. */
export function escapeLikePattern(text: string): string {
  return String(text || '').replace(/[\\%_]/g, ch => `\\${ch}`);
}

/** Precio con impuestos, redondeado a centavos. */
export function priceWithTax(price: number, taxRate: number): number {
  return Math.round((Number(price) || 0) * (1 + (Number(taxRate) || 0) / 100) * 100) / 100;
}

/** Precios sugeridos para un producto nuevo: 30% sobre el costo y escalones de 10%. */
export function suggestedPrices(cost: number) {
  const base = (Number(cost) || 0) * 1.3;
  return {
    precio1: base,
    precio2: base * 1.1,
    precio3: base * 1.2,
    precio4: base * 1.3,
    precio5: base * 1.4
  };
}

/** Un traspaso no cambia la existencia total: en el Kardex se anota la salida
 *  del almacén de origen y la entrada al de destino, con el nombre del producto. */
export function transferMovements(transfer: {
  transferId: string;
  productId: string;
  productName: string;
  quantity: number;
  date: string;
  fromWarehouse: string;
  toWarehouse: string;
  userName: string;
  userId?: string | null;
}) {
  const base = `TRASPASO-${transfer.transferId.slice(-6)}`;
  const common = {
    product_id: transfer.productId,
    product_name: transfer.productName,
    quantity: transfer.quantity,
    date: transfer.date,
    user_name: transfer.userName,
    created_by: transfer.userId || null
  };
  return [
    { ...common, type: 'salida' as const, reference: `${base} SALE DE ${transfer.fromWarehouse}` },
    { ...common, type: 'entrada' as const, reference: `${base} ENTRA A ${transfer.toWarehouse}` }
  ];
}
