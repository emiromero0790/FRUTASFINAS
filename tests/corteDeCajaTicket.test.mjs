// Pruebas: el pre-corte y el corte de caja se imprimen como ticket de texto
// compacto (21 dic 2026): sin renglones vacíos, sin secciones en cero, del
// ancho del papel y con comas en los importes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const transpile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText;
const toUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;
const moneyUrl = toUrl(transpile(await read('src/utils/money.ts')));
const ticketItemsUrl = toUrl(transpile(await read('src/utils/ticketItems.ts'))
  .replace("from './money'", `from '${moneyUrl}'`));
const { cashCutTicketText, amountLine, activeTime } = await import(toUrl(transpile(await read('src/utils/cashCutTicket.ts'))
  .replace("from './ticketItems'", `from '${ticketItemsUrl}'`)
  .replace("from './money'", `from '${moneyUrl}'`)));
const { TICKET_WIDTH } = await import(ticketItemsUrl);

const cashModal = await read('src/components/POS/POSCashModal.tsx');
const cutsModal = await read('src/components/POS/POSCashCutsModal.tsx');

const base = {
  cajero: 'CAJERA PRUEBA QA', cajaId: 'A1B2C3', fecha: '21/12/2026', hora: '14:10',
  horaApertura: '03:08', tiempoActivo: '11h 2m', apertura: 2000,
  totalVentas: 15000, efectivo: 10000, tarjeta: 0, transferencia: 0, credito: 5000, cheque: 0,
  abonos: 0, abonosEfectivo: 0, anticipos: 0, salidas: 100, esperado: 11900,
  movimientos: [{ cargo: 'GASTO PRUEBA QA', monto: 100 }, { cargo: 'INGRESO PRUEBA', monto: -50 }],
  ventas: [
    { id: 'x-aaaaaa', client_name: 'CLIENTE PRUEBA QA', total: 10000, status: 'paid' },
    { id: 'x-bbbbbb', client_name: 'OTRO CLIENTE PRUEBA QA CON NOMBRE MUY LARGO', total: 5000, status: 'pending' }
  ]
};

test('pre-corte: compacto y sin secciones en cero', () => {
  const text = cashCutTicketText({ ...base, kind: 'PRE CORTE DE CAJA' });
  const lines = text.split('\n');
  assert.ok(lines.every(l => l.trim() !== ''), 'sin renglones vacíos');
  assert.ok(lines.every(l => l.length <= TICKET_WIDTH), 'cabe en el papel');
  assert.ok(!/TARJETA|TRANSFERENCIA|CHEQUE|ABONOS/.test(text), 'no imprime formas de pago en cero');
  assert.match(text, /CREDITO\s+5,000\.00/);
  assert.match(text, /= ESPERADO\s+11,900\.00/);
  assert.match(text, /PRE-CORTE: NO ES EL CORTE OFICIAL/);
  assert.doesNotMatch(text, /CONTADO|DIFERENCIA/);
  assert.match(text, /#AAAAAA CLIENTE PRUEBA QA\s+10,000\.00$/m);
  assert.match(text, /#BBBBBB .+ 5,000\.00 CR$/m, 'venta a crédito marcada');
  assert.match(text, /GASTO PRUEBA QA\s+-100\.00/);
  assert.match(text, /INGRESO PRUEBA\s+\+50\.00/);
});

test('corte: lleva lo contado y la diferencia', () => {
  const text = cashCutTicketText({ ...base, kind: 'CORTE DE CAJA', contado: 11850 });
  assert.match(text, /CORTE DE CAJA/);
  assert.match(text, /CONTADO\s+11,850\.00/);
  assert.match(text, /DIFERENCIA\s+-50\.00/);
  assert.doesNotMatch(text, /PRE-CORTE/);
});

test('renglón con importe a la derecha y tiempo activo', () => {
  assert.equal(amountLine('TOTAL', '1,000.00').length, TICKET_WIDTH);
  assert.ok(amountLine('X'.repeat(80), '1,000.00').endsWith(' 1,000.00'));
  assert.equal(activeTime('2026-12-21T09:00:00Z', new Date('2026-12-21T20:02:00Z')), '11h 2m');
});

test('las pantallas imprimen el ticket de texto y no una página web', () => {
  assert.doesNotMatch(cashModal, /window\.open\(/);
  assert.match(cashModal, /onClick=\{handlePreCut\}/);
  // El corte se arma antes de cerrar y se imprime solo si la caja se cerró.
  const close = cashModal.slice(cashModal.indexOf('const handleCloseRegister = async'));
  const buildAt = close.indexOf("buildCashCutText('CORTE DE CAJA', closingAmount)");
  const closeAt = close.indexOf('await onCloseRegister(closingAmount);');
  const printAt = close.indexOf('downloadTicketText(corteText');
  assert.ok(buildAt >= 0 && closeAt > buildAt && printAt > closeAt);
  const preCut = cutsModal.slice(cutsModal.indexOf('const handlePreCutPreview = async'), cutsModal.indexOf('const downloadPreCutTicket'));
  assert.doesNotMatch(preCut, /window\.open\(/);
  assert.match(preCut, /downloadTicketText\(preCutText/);
});
