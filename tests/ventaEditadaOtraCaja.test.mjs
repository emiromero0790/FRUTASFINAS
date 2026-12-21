// Pruebas: una venta cobrada en una caja que otra persona edita y cobra en su
// caja (21 dic 2026). La original se resta de la caja donde se cobró y la venta
// nueva queda en la caja de quien la cobra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const transpile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText;
const toUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;

const creditHistoryUrl = toUrl(transpile(await read('src/utils/creditHistory.ts'))
  .replace("from './textSearch'", `from '${toUrl(transpile(await read('src/utils/textSearch.ts')))}'`));
const { pickChargePayment, pickRegisterAt } = await import(toUrl(
  transpile(await read('src/utils/chargeRegister.ts')).replace("from './creditHistory'", `from '${creditHistoryUrl}'`)
));

const saleRemoval = await read('src/utils/saleRemoval.ts');
const usePOS = await read('src/hooks/usePOS.ts');

test('el cobro es el primer pago, sin contar abonos ni vales posteriores', () => {
  const pagos = [
    { created_by: 'miriam', created_at: '2026-12-21T12:00:00Z', reference: 'ABN-111111', payment_method: 'cash' },
    { created_by: 'silvia', created_at: '2026-12-21T10:43:00Z', reference: 'PAY-222222', payment_method: 'cash' },
    { created_by: 'silvia', created_at: '2026-12-21T10:43:01Z', reference: 'PAY-222222', payment_method: 'card' },
    { created_by: 'lupita', created_at: '2026-12-21T09:00:00Z', reference: 'VAL-846152', payment_method: 'vale' }
  ];
  assert.equal(pickChargePayment(pagos).created_by, 'silvia');
  assert.equal(pickChargePayment([{ created_by: 'x', created_at: '2026-12-21T09:00:00Z', reference: 'ABN-1' }]), null);
  assert.equal(pickChargePayment([]), null, 'crédito sin pagos');
});

test('la caja es la que esa persona tenía abierta al cobrar', () => {
  const cajas = [
    { id: 'ayer', opened_at: '2026-12-20T09:00:00Z', closed_at: '2026-12-20T20:00:00Z' },
    { id: 'hoy', opened_at: '2026-12-21T09:00:00Z', closed_at: '2026-12-21T20:00:00Z' },
    { id: 'tarde', opened_at: '2026-12-21T21:00:00Z', closed_at: null }
  ];
  assert.equal(pickRegisterAt(cajas, '2026-12-21T10:43:00Z').id, 'hoy');
  assert.equal(pickRegisterAt(cajas, '2026-12-21T22:00:00Z').id, 'tarde', 'caja todavía abierta');
  assert.equal(pickRegisterAt(cajas, '2026-12-21T20:30:00Z'), null, 'sin caja abierta');
});

test('al editar, la original se resta de la caja donde se cobró', () => {
  assert.match(saleRemoval, /options\.type === 'edited' && wasCharged\s*\?\s*\(await chargeRegisterId\(sale, payments \|\| \[\]\)\) \|\| options\.cajaId\s*:\s*options\.cajaId/);
  assert.match(saleRemoval, /caja_id: archiveCajaId/);
  assert.match(saleRemoval, /select\('amount, payment_method, reference, created_by, created_at'\)/);
  // Al cancelar se sigue usando la caja de quien cancela (de ahí sale el dinero).
  assert.match(saleRemoval, /: options\.cajaId;/);
});

test('al cobrar, la venta queda en la caja de quien cobra', () => {
  const from = usePOS.indexOf('const processPayment = async');
  assert.ok(from >= 0, 'processPayment existe');
  const body = usePOS.slice(from);
  assert.match(body, /const chargedRegister = cashRegister\?\.id \? \{ caja_id: cashRegister\.id \} : \{\};/);
  const updates = body.match(/\.\.\.chargedRegister/g) || [];
  assert.equal(updates.length, 6, 'las seis formas de cobro guardan la caja');
});
