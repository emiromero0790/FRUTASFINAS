import { money } from './money';

/** Renglón de productos devueltos en el ticket de un vale. */
export interface ValeTicketLine {
  quantity: number;
  product_name: string;
  /** Precio unitario de la venta origen; sin él solo se imprime cantidad y producto. */
  price?: number;
}

/** "  2 x MANGO @ $35.00 = $70.00", o "  2 x MANGO" si no se conoce el precio. */
export function valeTicketLineText(line: ValeTicketLine): string {
  const base = `  ${line.quantity} x ${line.product_name}`;
  if (line.price === undefined || !Number.isFinite(line.price)) return base;
  return `${base} @ ${money(line.price)} = ${money(line.quantity * line.price)}`;
}

/** Renglones para reimprimir un vale: los productos guardados en el vale con el
 *  precio que tuvieron en la venta origen. Si en esa venta el producto aparece
 *  con precios distintos, no se adivina cuál fue y se imprime sin precio. */
export function valeReprintLines(
  productos: Array<{ product_id?: string | null; product_name?: string | null; quantity?: number | string | null }> | null | undefined,
  saleItems: Array<{ product_id?: string | null; price?: number | string | null }> | null | undefined
): ValeTicketLine[] {
  return (Array.isArray(productos) ? productos : [])
    .filter(p => Number(p?.quantity) > 0)
    .map(p => {
      const prices = Array.from(new Set(
        (saleItems || [])
          .filter(item => item.product_id && item.product_id === p.product_id)
          .map(item => Number(item.price))
          .filter(price => Number.isFinite(price))
      ));
      return {
        quantity: Number(p.quantity),
        product_name: String(p.product_name || 'PRODUCTO'),
        price: prices.length === 1 ? prices[0] : undefined
      };
    });
}
