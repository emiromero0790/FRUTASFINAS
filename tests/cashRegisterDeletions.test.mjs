import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/utils/cashRegisterDeletions.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { effectiveDeletedSales, encodeMixedPaymentMethod, summarizeDeletedSales } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

const archive = (type, date, total, saleId = 'sale-1') => ({
  original_sale_id: saleId,
  deletion_type: type,
  deleted_at: date,
  total
});

test('an in-place edit does not subtract a payment while the sale is active', () => {
  const edits = [
    archive('edited', '2026-09-01T10:00:00Z', 50),
    archive('edited', '2026-09-01T11:00:00Z', 40)
  ];
  assert.deepEqual(effectiveDeletedSales(edits, new Set(['sale-1'])), []);
  // Opening 100 + sale payment 50 + advance 100 + credit payment 25.
  assert.equal(100 + 175 - 0, 275);
});

test('a later deletion subtracts the sale once, not all prior edits', () => {
  const history = [
    archive('edited', '2026-09-01T10:00:00Z', 50),
    archive('edited', '2026-09-01T11:00:00Z', 40),
    archive('deleted', '2026-09-01T12:00:00Z', 30)
  ];
  assert.deepEqual(effectiveDeletedSales(history, new Set()).map(s => s.total), [30]);
});

test('an edit that deletes the original sale still counts as a removal', () => {
  assert.deepEqual(
    effectiveDeletedSales([archive('edited', '2026-09-01T10:00:00Z', 50)], new Set())
      .map(s => s.total),
    [50]
  );
});

test('summarizeDeletedSales subtracts exact cash/card/transfer from mixed deleted sales', () => {
  const mixedPm = encodeMixedPaymentMethod({ cash: 217.8, card: 200, transfer: 200 });
  assert.equal(mixedPm, 'mixed|cash=217.80|card=200.00|transfer=200.00');
  const archives = [
    { ...archive('deleted', '2026-12-14T10:00:00Z', 617.8, 'sale-mix'), payment_method: mixedPm },
    { ...archive('deleted', '2026-12-14T10:05:00Z', 80, 'sale-cash'), payment_method: 'cash' },
    { ...archive('edited', '2026-12-14T10:10:00Z', 200, 'sale-edit'), payment_method: 'cash' }
  ];
  assert.deepEqual(summarizeDeletedSales(archives, new Set()), {
    total: 897.8,
    cash: 497.8,
    card: 200,
    transfer: 200
  });
});