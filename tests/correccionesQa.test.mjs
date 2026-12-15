// Pruebas de las reglas de dinero e inventario corregidas en la revisión de diciembre 2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const load = async (file) => {
  const source = await readFile(new URL(`../src/utils/${file}`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
  });
  return import(`data:text/javascript,${encodeURIComponent(outputText)}`);
};

const { amountInWords } = await load('amountInWords.ts');
const { parseReturnedText, summarizeReturns } = await load('returns.ts');
const { splitTender, allocateByMethod } = await load('paymentSplit.ts');
const { resolvePriceLevel } = await load('priceLevel.ts');
const { csvCell, toCsv, trimNumber } = await load('csv.ts');
const { effectiveDeletedSales, summarizeDeletedSales, archivePaymentMethod } = await load('cashRegisterDeletions.ts');
const { advanceNetUse, activeAdvanceUses } = await load('advanceUsage.ts');

test('el pagaré escribe bien la cantidad con letra', () => {
  assert.equal(amountInWords(12345.6), 'DOCE MIL TRESCIENTOS CUARENTA Y CINCO PESOS 60/100 M.N.');
  assert.equal(amountInWords(1), 'UN PESO 00/100 M.N.');
  assert.equal(amountInWords(100), 'CIEN PESOS 00/100 M.N.');
  assert.equal(amountInWords(101), 'CIENTO UN PESOS 00/100 M.N.');
  assert.equal(amountInWords(21000), 'VEINTIUN MIL PESOS 00/100 M.N.');
  assert.equal(amountInWords(1500000), 'UN MILLON QUINIENTOS MIL PESOS 00/100 M.N.');
  assert.equal(amountInWords(0.5), 'CERO PESOS 50/100 M.N.');
});

test('no se puede devolver dos veces lo mismo (P0-3)', () => {
  const items = [
    { product_id: 'a', product_name: 'AJO', quantity: 5 },
    { product_id: 'b', product_name: 'AJO MORADO', quantity: 2 },
    { product_id: 'c', product_name: 'NUEZ, MITAD', quantity: 1 }
  ];
  const fromText = parseReturnedText('Devolución en efectivo. Venta: X. Productos: 2 x AJO MORADO, 1 x NUEZ, MITAD, 3 x AJO', items);
  assert.equal(fromText.get('a'), 3);
  assert.equal(fromText.get('b'), 2);
  assert.equal(fromText.get('c'), 1);

  const summary = summarizeReturns(items, [
    { productos: [{ product_id: 'a', product_name: 'AJO', quantity: 4 }], importe: 40 },
    { texto: 'Productos: 1 x AJO', importe: 10 },
    { texto: 'Devolución antigua sin detalle', importe: 25 }
  ]);
  assert.deepEqual(summary.returned, [5, 0, 0]);
  assert.deepEqual(summary.available, [0, 2, 1]);
  assert.equal(summary.unassignedAmount, 25);
});

test('el cambio sale solo del efectivo y el sobrante del vale se queda en el vale (P0-8)', () => {
  // Debe 100: vale de 150 → usa 100, quedan 50 en el vale, sin cambio en efectivo.
  assert.deepEqual(splitTender({ total: 100, cash: 0, exact: 0, vales: 150 }), {
    valeApplied: 100, valeRemaining: 50, cashApplied: 0, change: 0, missing: 0, exactExceedsTotal: false
  });
  // Debe 100: tarjeta 30, vale 50 y paga 50 en efectivo → cambio 30.
  assert.deepEqual(splitTender({ total: 100, cash: 50, exact: 30, vales: 50 }), {
    valeApplied: 50, valeRemaining: 0, cashApplied: 20, change: 30, missing: 0, exactExceedsTotal: false
  });
  assert.equal(splitTender({ total: 100, cash: 10, exact: 0, vales: 0 }).missing, 90);
  assert.equal(splitTender({ total: 100, cash: 0, exact: 120, vales: 0 }).exactExceedsTotal, true);
});

test('un abono a varias ventas guarda cuánto se pagó con cada forma', () => {
  const rows = allocateByMethod(
    [{ id: 'v1', amount: 70 }, { id: 'v2', amount: 50 }],
    [{ method: 'vale', amount: 30 }, { method: 'cash', amount: 90 }]
  );
  assert.deepEqual(rows, [
    { id: 'v1', method: 'vale', amount: 30 },
    { id: 'v1', method: 'cash', amount: 40 },
    { id: 'v2', method: 'cash', amount: 50 }
  ]);
});

test('el nivel de precio se conserva o se deduce del precio cobrado', () => {
  assert.equal(resolvePriceLevel(80, [100, 90, 80, 70, 60], 4), 4);
  assert.equal(resolvePriceLevel(80, [100, 90, 80, 70, 60]), 3);
  assert.equal(resolvePriceLevel(85, [100, 90, 80, 70, 60]), null);
});

test('el CSV respeta ceros, comas y acentos', () => {
  assert.equal(csvCell(0), '0');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell('NUEZ, MITAD'), '"NUEZ, MITAD"');
  assert.equal(csvCell('dice "hola"'), '"dice ""hola"""');
  assert.equal(toCsv([['a', 0], ['b', 1.5]]), '﻿a,0\r\nb,1.5');
  assert.equal(trimNumber(5949.000000001), 5949);
  assert.equal(trimNumber(0.1 + 0.2), 0.3);
});

test('un pedido guardado que se elimina no se resta del corte (N2)', () => {
  const rows = [
    { original_sale_id: 's1', deletion_type: 'deleted', deleted_at: '2026-12-01T10:00:00Z', total: 500, status: 'saved', payment_method: 'cash' },
    { original_sale_id: 's2', deletion_type: 'deleted', deleted_at: '2026-12-01T11:00:00Z', total: 200, status: 'paid', payment_method: 'cash' }
  ];
  assert.deepEqual(effectiveDeletedSales(rows, new Set()).map(r => r.original_sale_id), ['s2']);
  const summary = summarizeDeletedSales(rows, new Set());
  assert.equal(summary.cash, 200);
  assert.equal(summary.total, 200);
});

test('cancelar una venta mixta con crédito resta del corte solo el efectivo cobrado', () => {
  const sale = { total: 1000, remaining_balance: 700, payment_method: null };
  const method = archivePaymentMethod([{ payment_method: 'cash', amount: 300 }], sale);
  assert.equal(method, 'mixed|cash=300.00');
  const summary = summarizeDeletedSales([
    { original_sale_id: 's1', deletion_type: 'deleted', deleted_at: '2026-12-14T18:00:00Z', total: 1000, status: 'pending', payment_method: method }
  ], new Set());
  assert.equal(summary.cash, 300);
  assert.equal(summary.total, 1000);
  // Pagada con vale: el vale no es dinero de la caja.
  assert.equal(archivePaymentMethod([{ payment_method: 'vales', amount: 50 }], { total: 50, remaining_balance: 0 }), 'mixed');
  // Crédito completo sin pagos.
  assert.equal(archivePaymentMethod([], { total: 500, remaining_balance: 500 }), 'credit');
});

test('a cada anticipo le regresa solo lo que usó la venta, una sola vez', () => {
  const desc = 'Anticipo|TOTAL:500|USO:abc123:2026-12-14:120.00|USO:zzz999:2026-12-14:40.00';
  assert.equal(advanceNetUse(desc, 'abc123'), 120);
  assert.equal(advanceNetUse(desc, 'ABC123'), 120);
  assert.equal(advanceNetUse(desc + '|USO:REV-abc123:2026-12-14:-120.00', 'abc123'), 0);
  assert.equal(advanceNetUse(desc, 'nada00'), 0);
});

test('el detalle lee la observación del ticket de contado (OBS:) y del de crédito', async () => {
  const source = (await readFile(new URL('../src/utils/ticketParser.ts', import.meta.url), 'utf8'))
    .replace("import { supabase } from '../lib/supabase';", 'const supabase = null;');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
  });
  const { parseTicketContent } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);
  assert.equal(parseTicketContent('TOTAL: $20.00\nOBS: PRUEBA QA 3 efectivo\nRUTA: Centro').observations, 'PRUEBA QA 3 efectivo');
  assert.equal(parseTicketContent('OBSERVACIONES: entregar temprano').observations, 'entregar temprano');
  assert.equal(parseTicketContent('OBS: ninguna').observations || '', '');
});

test('el detalle toma el monto del anticipo o del vale, no los números del folio', async () => {
  const source = (await readFile(new URL('../src/utils/ticketParser.ts', import.meta.url), 'utf8'))
    .replace("import { supabase } from '../lib/supabase';", 'const supabase = null;');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
  });
  const { parseTicketContent } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);
  const anticipo = 'METODO DE PAGO: ANTICIPO\nANTICIPOS APLICADOS:\n  ANT-8DA5CE: $20.00\nTOTAL ANTICIPOS: $20.00 (ya ingresado)\n'
    + 'ANTICIPO: ANT-8DA5CE\nSALDO ANT: $20.00\nAPLICADO: $20.00\nSALDO DESP: $0.00';
  assert.equal(parseTicketContent(anticipo).anticipoAmount, 20);
  assert.equal(parseTicketContent('ANTICIPO: ANT-8DA5CE\nSALDO ANT: $50.00\nAPLICADO: $35.50').anticipoAmount, 35.5);
  assert.equal(parseTicketContent('VALE: VAL-123456\nVALE ANTES: $100.00\nVALE DESPUES: $80.00').valeAmount, 20);
  assert.equal(parseTicketContent('TOTAL VALES: $1,250.00 (no afecta caja)\nVALE: VAL-9').valeAmount, 1250);
});

test('un anticipo cuya venta se canceló ya no cuenta ese uso', () => {
  const uso = (saleId, amount) => ({ saleId, amount });
  assert.equal(activeAdvanceUses([uso('80d3eb', 20), uso('REV-80d3eb', -20)]), 0);
  assert.equal(activeAdvanceUses([uso('80d3eb', 20), uso('REV-80d3eb', -20), uso('aa11bb', 5)]), 1);
  assert.equal(activeAdvanceUses([uso('ABONO', 10), uso('cc22dd', 3)]), 2);
});
