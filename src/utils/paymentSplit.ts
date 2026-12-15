const cents = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export interface TenderInput {
  total: number;
  /** Efectivo que entrega el cliente. */
  cash: number;
  /** Tarjeta, transferencia, cheque y anticipos: nunca generan cambio. */
  exact: number;
  /** Saldo de los vales elegidos. Lo que no se use se queda en el vale. */
  vales: number;
}

export interface TenderResult {
  valeApplied: number;
  valeRemaining: number;
  /** Efectivo que se queda en la caja. */
  cashApplied: number;
  /** Cambio que se entrega: solo puede salir del efectivo. */
  change: number;
  /** Lo que todavía falta pagar. */
  missing: number;
  /** Tarjeta, transferencia, cheque o anticipo mayores al total. */
  exactExceedsTotal: boolean;
}

/** Reparte un cobro: primero lo exacto, luego el vale y al final el efectivo. */
export function splitTender({ total, cash, exact, vales }: TenderInput): TenderResult {
  const due = cents(total);
  const exactApplied = Math.min(cents(exact), due);
  const valeApplied = Math.min(cents(vales), cents(due - exactApplied));
  const cashNeeded = cents(due - exactApplied - valeApplied);
  const cashApplied = Math.min(cents(cash), cashNeeded);
  return {
    valeApplied,
    valeRemaining: cents(vales - valeApplied),
    cashApplied,
    change: cents(Math.max(0, cash - cashNeeded)),
    missing: cents(Math.max(0, cashNeeded - cash)),
    exactExceedsTotal: cents(exact) > due
  };
}

export interface MethodAmount { method: string; amount: number; }
export interface AllocationTarget { id: string; amount: number; }

/** Reparte las formas de pago entre las ventas abonadas para guardar en cada
 *  venta cuánto se pagó con cada forma. */
export function allocateByMethod(targets: AllocationTarget[], methods: MethodAmount[]) {
  const pending = methods.filter(m => m.amount > 0.004).map(m => ({ ...m, amount: cents(m.amount) }));
  const rows: { id: string; method: string; amount: number }[] = [];
  for (const target of targets) {
    let need = cents(target.amount);
    for (const method of pending) {
      if (need <= 0.004) break;
      const used = Math.min(method.amount, need);
      if (used <= 0.004) continue;
      rows.push({ id: target.id, method: method.method, amount: used });
      method.amount = cents(method.amount - used);
      need = cents(need - used);
    }
  }
  return rows;
}
