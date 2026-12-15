interface SaleArchive {
  original_sale_id: string | null;
  deletion_type: string | null;
  deleted_at: string | null;
  total?: number | null;
  payment_method?: string | null;
  status?: string | null;
}

// Un pedido guardado nunca pasó por la caja: al eliminarlo no hay venta ni
// efectivo que restar.
const wasNeverCharged = (archive: SaleArchive): boolean =>
  archive.status === 'saved' || archive.status === 'draft';

// Encode mixed payment breakdown into payment_method string (e.g. "mixed|cash=217.80|card=200.00|transfer=200.00")
// so cash register reports can subtract exact per-method amounts even after payments rows are deleted.
export function encodeMixedPaymentMethod(pmTotals: Record<string, number>): string {
  const parts: string[] = [];
  const cash = Number(pmTotals.cash || 0);
  const card = Number(pmTotals.card || 0);
  const transfer = Number(pmTotals.transfer || 0);
  if (cash > 0) parts.push(`cash=${cash.toFixed(2)}`);
  if (card > 0) parts.push(`card=${card.toFixed(2)}`);
  if (transfer > 0) parts.push(`transfer=${transfer.toFixed(2)}`);
  return parts.length > 0 ? `mixed|${parts.join('|')}` : 'mixed';
}

/** Forma de pago que se guarda al cancelar una venta: cuánto entró por cada medio,
 *  para que el corte reste exactamente eso. Una venta de $1,000 con $300 en
 *  efectivo y $700 a crédito resta $300 del efectivo, no $1,000. */
export function archivePaymentMethod(
  payments: { payment_method?: string | null; amount?: number | string | null }[],
  sale: { total?: number | string | null; remaining_balance?: number | string | null; payment_method?: string | null }
): string | null {
  const totals: Record<string, number> = {};
  for (const p of payments) {
    if (!p.payment_method) continue;
    totals[p.payment_method] = (totals[p.payment_method] || 0) + Number(p.amount || 0);
  }
  if (Object.values(totals).some(v => v > 0)) return encodeMixedPaymentMethod(totals);
  const fullCredit = Number(sale.remaining_balance || 0) >= Number(sale.total || 0) - 0.004;
  return fullCredit ? 'credit' : (sale.payment_method || null);
}

// Summarize deleted sales totals (total, cash, card, transfer) using effectiveDeletedSales.
export function summarizeDeletedSales<T extends SaleArchive>(
  archives: T[],
  liveSaleIds: Set<string>
): { total: number; cash: number; card: number; transfer: number } {
  let total = 0;
  let cash = 0;
  let card = 0;
  let transfer = 0;

  for (const d of effectiveDeletedSales(archives, liveSaleIds)) {
    const amt = Number(d.total || 0);
    total += amt;
    const rawPm = (d.payment_method || '').toLowerCase();
    if (rawPm === 'cash') {
      cash += amt;
    } else if (rawPm === 'card') {
      card += amt;
    } else if (rawPm === 'transfer') {
      transfer += amt;
    } else if (rawPm.startsWith('mixed|')) {
      for (const token of rawPm.split('|').slice(1)) {
        const [k, v] = token.split('=');
        const parsed = parseFloat(v || '0') || 0;
        if (k === 'cash') cash += parsed;
        else if (k === 'card') card += parsed;
        else if (k === 'transfer') transfer += parsed;
      }
    }
  }

  return {
    total: parseFloat(total.toFixed(2)),
    cash: parseFloat(cash.toFixed(2)),
    card: parseFloat(card.toFixed(2)),
    transfer: parseFloat(transfer.toFixed(2))
  };
}

// An in-place edit only changes the sale amount; it does not undo its payment.
// If the sale is later removed, the latest archive for that ID represents the
// removal. Earlier in-place edits must never be subtracted a second time.
export function effectiveDeletedSales<T extends SaleArchive>(
  archives: T[],
  liveSaleIds: Set<string>
): T[] {
  const removedIds = new Set<string>();
  return archives
    .filter(archive => !wasNeverCharged(archive))
    .sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''))
    .filter(archive => {
      const saleId = archive.original_sale_id;
      if (!saleId) return true;
      if (archive.deletion_type === 'edited' && liveSaleIds.has(saleId)) return false;
      if (removedIds.has(saleId)) return false;
      removedIds.add(saleId);
      return true;
    });
}