/**
 * Nombre del producto con su presentación, para distinguir la caja de la pieza
 * cuando se llaman igual: "ZARZAMORA (CAJA)", "ZARZAMORA (PIEZA)".
 */
export function productNameWithUnit(product: { name?: string | null; unit?: string | null }): string {
  const name = String(product.name || '').trim();
  const unit = String(product.unit || '').trim();
  return unit ? `${name} (${unit})` : name;
}
