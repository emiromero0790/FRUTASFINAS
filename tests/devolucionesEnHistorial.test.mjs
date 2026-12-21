// Pruebas: las devoluciones en efectivo aparecen en el historial de "Vales por
// Devolución" (21 dic 2026). Casos reales: abono en efectivo y luego devolución
// en efectivo (VERDURAS GARCIA y MIGUEL DIAZ). Los nombres aquí son de prueba.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(await read('src/utils/cashReturns.ts'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { cashReturnRow, isCashReturnMovement } =
  await import(`data:text/javascript,${encodeURIComponent(outputText).replace(/'/g, '%27')}`);
const modal = await read('src/components/POS/POSValesModal.tsx');

test('una devolución en efectivo se vuelve renglón del historial', () => {
  const row = cashReturnRow({
    id: 'm1',
    cargo: 'DEVOLUCION EFECTIVO: CLIENTE PRUEBA QA / SUCURSAL - 1 x PERA 80 N1',
    descripcion: 'Devolución en efectivo. Venta: AB37D5E3. Productos: 1 x PERA 80 N1',
    monto: '880.00',
    fecha: '2026-12-21',
    created_at: '2026-12-21T16:34:05Z'
  });
  assert.equal(row.cliente, 'CLIENTE PRUEBA QA / SUCURSAL');
  assert.equal(row.folio_remision, 'AB37D5E3');
  assert.equal(row.importe, 880);
  assert.equal(row.disponible, 0, 'no deja saldo como un vale');
  assert.equal(row.estatus, 'EFECTIVO');
  assert.equal(row.tipo, 'Efectivo');
  assert.equal(row.descripcion_devolucion, '1 x PERA 80 N1');
  assert.equal(row.esEfectivo, true);
});

test('en una venta a crédito cuenta también lo abonado a la deuda', () => {
  const row = cashReturnRow({
    id: 'm2',
    cargo: 'DEVOLUCION EFECTIVO: PRUEBA QA - 2 x KIWI, 1 x MANGO',
    descripcion: 'Devolución en efectivo. Venta: 07D4B19E. Abono: $1500.00. Productos: 2 x KIWI, 1 x MANGO',
    monto: 260,
    fecha: '2026-12-21'
  });
  assert.equal(row.efectivo, 260);
  assert.equal(row.abono, 1500);
  assert.equal(row.importe, 1760);
  assert.equal(row.tipo, 'Efectivo + abono');
  assert.equal(row.cliente, 'PRUEBA QA');
});

test('solo los movimientos de devolución en efectivo', () => {
  assert.equal(isCashReturnMovement({ cargo: 'DEVOLUCION EFECTIVO: X - 1 x Y' }), true);
  assert.equal(isCashReturnMovement({ cargo: 'Abono a Crédito' }), false);
});

test('el modal lee las devoluciones en efectivo no canceladas y no permite borrarlas ni reimprimirlas como vale', () => {
  assert.match(modal, /\.from\('cash_movements'\)\s*\.select\('id, cargo, descripcion, monto, fecha, created_at, usuario'\)\s*\.ilike\('cargo', `\$\{CASH_RETURN_PREFIX\}%`\)\s*\.neq\('estatus', false\)/);
  assert.match(modal, /\{!vale\.esEfectivo && \(<>/);
  assert.match(modal, /<option value="EFECTIVO">Devolución en efectivo<\/option>/);
});

test('un abono con efectivo y vale dice las dos formas de pago en Movimientos de Efectivo', async () => {
  const abonos = await read('src/components/POS/POSCreditPaymentsModal.tsx');
  assert.match(abonos, /\['Vale', tender\.valeApplied\]/);
  assert.match(abonos, /Efectivo\$\{otherMethods \? ` \$\$\{netCashReceived\.toFixed\(2\)\}\$\{otherMethods\}` : ''\}/);
  // El folio ABN- sigue al final: con él se cancela el abono desde Movimientos de Efectivo.
  assert.match(abonos, /: ''\} - \$\{reference\}`,/);
});
