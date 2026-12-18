import { isUuid } from './ids';

interface ItemProduct {
  product_id: string;
  product_name: string;
}

/** Identificadores de producto (únicos y válidos) que trae una nota. */
export function orderProductIds(items: ItemProduct[]): string[] {
  return [...new Set(items.map(item => item.product_id).filter(isUuid))];
}

/** Nombres de los productos de la nota que ya no están en el catálogo
 *  (por ejemplo, porque se unificaron con otro). Sin repetir. */
export function missingProductNames(items: ItemProduct[], existingIds: Iterable<string>): string[] {
  const existing = new Set(existingIds);
  const names: string[] = [];
  for (const item of items) {
    if (isUuid(item.product_id) && !existing.has(item.product_id) && !names.includes(item.product_name)) {
      names.push(item.product_name);
    }
  }
  return names;
}

/** Aviso para la caja cuando la nota trae productos que ya no existen. */
export function missingProductsMessage(names: string[]): string {
  return `Estos productos ya no existen en el catálogo (pudieron unificarse con otro): ${names.join(', ')}. `
    + 'Quítelos de la nota y vuelva a agregarlos desde el buscador. La nota no se modificó.';
}
