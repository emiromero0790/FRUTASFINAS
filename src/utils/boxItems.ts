// Productos que se venden por caja (presentación CAJA en el catálogo).
//
// En un producto CAJA sin tara la cantidad del renglón son cajas, así que al
// cambiarla desde la nota las cajas la siguen: media caja cuenta como una caja
// (igual que en la pantalla de tara, donde las cajas son enteras). En los que
// llevan tara la cantidad son kilos y las cajas no se tocan.

const round3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;

/** La presentación del producto es CAJA (sin importar mayúsculas). */
export function isBoxUnit(unit: string | null | undefined): boolean {
  return String(unit || '').trim().toUpperCase() === 'CAJA';
}

/** Las cajas del renglón siguen a la cantidad. */
export function boxesFollowQuantity(
  product: { unit?: string | null; tara?: boolean | null } | null | undefined,
  item: { tara?: number | null }
): boolean {
  if (!product || !isBoxUnit(product.unit)) return false;
  // Con tara la cantidad son kilos: en el producto o en lo que se capturó.
  if (product.tara === true) return false;
  return !((Number(item.tara) || 0) > 0);
}

/** Cajas enteras para una cantidad: 0.5 → 1, 2 → 2, 2.5 → 3. */
export function boxesForQuantity(quantity: number): number {
  const q = round3(quantity);
  return q > 0 ? Math.ceil(q) : 0;
}

export interface CapturedTara {
  /** Kilos de tara de todo el renglón. */
  tara: number;
  /** Cajas del renglón. */
  cajas: number;
}

/**
 * Tara que se usó en un renglón. Solo se guardan los kilos y las cajas, no el
 * nombre: si exactamente una tara del catálogo pesa lo mismo por caja, es esa;
 * si no, se muestra como "TARA CAPTURADA" con su peso por caja.
 */
export function capturedTaraFor<T extends { id: string; nombre: string; peso: number }>(
  captured: CapturedTara,
  taras: T[]
): { id: string; nombre: string; peso: number } | null {
  const kilos = Number(captured.tara) || 0;
  if (kilos <= 0) return null;
  const cajas = Math.max(1, Number(captured.cajas) || 0);
  const porCaja = round3(kilos / cajas);
  const iguales = taras.filter(t =>
    !String(t.nombre || '').trim().toUpperCase().startsWith('SIN TARA') &&
    Math.abs((Number(t.peso) || 0) - porCaja) < 0.0005
  );
  if (iguales.length === 1) return iguales[0];
  return { id: 'tara-capturada', nombre: 'TARA CAPTURADA', peso: porCaja };
}
