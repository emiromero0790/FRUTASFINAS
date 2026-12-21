// Caja y pieza con un solo inventario (tabla product_conversions):
// 1 producto grande (caja) = factor productos chicos (pieza). La base de datos
// mueve la existencia del producto ligado; aquí solo se calcula lo que se
// enseña y los precios/costo del ligado en Compras.

export interface ProductConversionRow {
  larger_product_id: string;
  smaller_product_id: string;
  factor: number | string;
}

export interface LinkedPresentation {
  partnerId: string;
  // Cuántas unidades del producto ligado equivalen a 1 de este producto
  // (12 si este es la caja de 12 piezas; 1/12 si este es la pieza).
  perUnit: number;
  // true si este producto es el grande (la caja).
  isLarger: boolean;
  // Cuántos chicos trae el grande, tal como está guardado (12).
  factor: number;
}

const round = (value: number, decimals: number) => {
  const p = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * p) / p;
};

/** La presentación ligada a un producto, o null si no tiene (o el dato no sirve). */
export function linkedPresentation(
  row: ProductConversionRow | null | undefined,
  productId: string
): LinkedPresentation | null {
  if (!row || !productId) return null;
  const factor = Number(row.factor);
  if (!Number.isFinite(factor) || factor <= 0) return null;
  if (row.larger_product_id === row.smaller_product_id) return null;
  if (row.larger_product_id === productId) {
    return { partnerId: row.smaller_product_id, perUnit: factor, isLarger: true, factor };
  }
  if (row.smaller_product_id === productId) {
    return { partnerId: row.larger_product_id, perUnit: 1 / factor, isLarger: false, factor };
  }
  return null;
}

/** Cuánto suma (o resta) en el producto ligado una cantidad de este producto. */
export function linkedQuantity(quantity: number, perUnit: number): number {
  return round((Number(quantity) || 0) * perUnit, 3);
}

/** El costo por unidad del producto ligado con el costo de este (caja $120 / 12 = $10 la pieza). */
export function linkedUnitCost(cost: number, perUnit: number): number {
  if (!(perUnit > 0)) return 0;
  return round((Number(cost) || 0) / perUnit, 2);
}

const formatFactor = (n: number) => String(round(n, 3));

/** "1 CAJA = 12 PZ", siempre del grande al chico. */
export function equivalenceLabel(
  link: LinkedPresentation,
  thisUnit: string,
  partnerUnit: string
): string {
  const larger = (link.isLarger ? thisUnit : partnerUnit) || 'grande';
  const smaller = (link.isLarger ? partnerUnit : thisUnit) || 'chico';
  return `1 ${larger} = ${formatFactor(link.factor)} ${smaller}`;
}

/** Algún precio (mayor a 0) queda abajo del costo. */
export function hasPriceBelowCost(cost: number, prices: number[]): boolean {
  return prices.some(price => price > 0 && cost > price);
}
