interface SaleArchive {
  original_sale_id: string | null;
  deletion_type: string | null;
  deleted_at: string | null;
}

// An in-place edit only changes the sale amount; it does not undo its payment.
// If the sale is later removed, the latest archive for that ID represents the
// removal. Earlier in-place edits must never be subtracted a second time.
export function effectiveDeletedSales<T extends SaleArchive>(
  archives: T[],
  liveSaleIds: Set<string>
): T[] {
  const removedIds = new Set<string>();
  return [...archives]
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