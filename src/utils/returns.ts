export interface ReturnableItem {
  product_id?: string | null;
  product_name: string;
  quantity: number;
}

export interface ReturnRecord {
  /** Productos guardados en el vale (columna vales_devolucion.productos). */
  productos?: ReturnableItem[] | null;
  /** Texto de una devolución en efectivo: "... Productos: 1 x AJO, 2 x NUEZ". */
  texto?: string | null;
  importe: number;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const keyOf = (item: ReturnableItem) => item.product_id || item.product_name.trim().toUpperCase();
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Lee las cantidades devueltas del texto de una devolución en efectivo. Busca
 *  cada producto por su nombre porque los nombres pueden llevar comas. */
export function parseReturnedText(text: string, items: ReturnableItem[]): Map<string, number> {
  const found = new Map<string, number>();
  let rest = (text.split(/Productos:/i)[1] || '').toUpperCase();
  // Primero los nombres largos: "AJO MORADO" no debe contar como "AJO".
  for (const item of [...items].sort((a, b) => b.product_name.length - a.product_name.length)) {
    const pattern = new RegExp(`(?:^|,)\\s*([\\d.]+)\\s*X\\s+${escapeRegExp(item.product_name.trim().toUpperCase())}\\s*(?=,|$)`);
    const match = rest.match(pattern);
    if (!match) continue;
    found.set(keyOf(item), (found.get(keyOf(item)) || 0) + (parseFloat(match[1]) || 0));
    rest = rest.replace(match[0], '');
  }
  return found;
}

export interface ReturnSummary {
  /** Cantidad ya devuelta de cada renglón, en el mismo orden que los artículos. */
  returned: number[];
  /** Cantidad que todavía se puede devolver de cada renglón. */
  available: number[];
  /** Importe de devoluciones antiguas que no dicen qué producto se devolvió. */
  unassignedAmount: number;
}

/** Reparte las devoluciones anteriores de una venta entre sus renglones. */
export function summarizeReturns(items: ReturnableItem[], records: ReturnRecord[]): ReturnSummary {
  const pending = new Map<string, number>();
  let unassignedAmount = 0;

  for (const record of records) {
    const quantities = record.productos?.length
      ? record.productos.reduce((map, p) => {
          const match = items.find(i => keyOf(i) === keyOf(p))
            || items.find(i => i.product_name.trim().toUpperCase() === p.product_name.trim().toUpperCase());
          if (match) map.set(keyOf(match), (map.get(keyOf(match)) || 0) + Number(p.quantity || 0));
          return map;
        }, new Map<string, number>())
      : record.texto ? parseReturnedText(record.texto, items) : new Map<string, number>();

    if (quantities.size === 0) unassignedAmount += Number(record.importe || 0);
    quantities.forEach((qty, key) => pending.set(key, (pending.get(key) || 0) + qty));
  }

  const returned = items.map(item => {
    const key = keyOf(item);
    const qty = Math.min(Number(item.quantity), pending.get(key) || 0);
    pending.set(key, (pending.get(key) || 0) - qty);
    return round3(qty);
  });

  return {
    returned,
    available: items.map((item, i) => round3(Math.max(0, Number(item.quantity) - returned[i]))),
    unassignedAmount: Math.round(unassignedAmount * 100) / 100
  };
}
