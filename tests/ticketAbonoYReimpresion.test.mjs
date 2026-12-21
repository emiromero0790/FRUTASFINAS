// Pruebas (21 dic 2026):
//  - Reimprimir una venta a crédito saca las dos copias: cliente y caja (pagaré).
//  - El ticket de abono solo lleva lo esencial: folio, anterior, pago, saldo y
//    con qué pagó, como el "PAGO REMISIÓN CRÉDITO" de antes.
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
const { formatMoney, money, parseMoney } = await import(moneyUrl);
const { abonoTicketText, abonoTicketTotal } = await import(toUrl(transpile(await read('src/utils/abonoTicket.ts'))
  .replace("from './ticketItems'", `from '${ticketItemsUrl}'`)
  .replace("from './money'", `from '${moneyUrl}'`)));
const { TICKET_WIDTH } = await import(ticketItemsUrl);

const ordersModal = await read('src/components/POS/POSOrdersModal.tsx');

test('importes con comas y centavos', () => {
  assert.equal(formatMoney(1940), '1,940.00');
  assert.equal(formatMoney(10546), '10,546.00');
  assert.equal(formatMoney(1234567.891), '1,234,567.89');
  assert.equal(formatMoney(0), '0.00');
  assert.equal(formatMoney(-0.001), '0.00');
  assert.equal(money(6283.2), '$6,283.20');
  assert.equal(money(-5), '-$5.00');
  assert.equal(parseMoney('$10,546.00'), 10546);
});

test('ticket de abono como el de la foto', () => {
  const text = abonoTicketText({
    cajero: 'CAJERA PRUEBA QA',
    fecha: '21/12/2026',
    hora: '06:10 a.m.',
    cliente: 'CLIENTE PRUEBA QA',
    referencia: 'ABN-1A2B3C',
    rows: [{ folio: 'r28555', anterior: 6283.2, pago: 4000 }],
    pagos: [['SU PAGO EFECTIVO', 4000], ['SU PAGO TARJETA', 0], ['VALE', 0]],
    cambio: 0
  });
  const lines = text.split('\n');
  assert.ok(lines.includes('PAGO REMISION CREDITO'));
  assert.ok(lines.includes('CLIENTE PRUEBA QA'));
  const fila = lines.find(l => l.startsWith('R28555'));
  assert.ok(fila, 'renglón del folio');
  assert.match(fila, /6,283\.20\s+4,000\.00\s+2,283\.20$/);
  assert.ok(lines.some(l => l.trim() === 'SU PAGO EFECTIVO: 4,000.00'));
  assert.ok(!text.includes('TARJETA'), 'no imprime formas de pago en cero');
  assert.ok(!text.includes('DEUDAS PENDIENTES'), 'ya no lista otras deudas');
  assert.ok(lines.every(l => l.length <= TICKET_WIDTH), 'cabe en el papel');
  assert.ok(lines.every(l => l.trim() !== ''), 'sin renglones vacíos');
});

test('abono con vale y cambio', () => {
  const text = abonoTicketText({
    cajero: 'X', fecha: '21/12/2026', hora: '10:00', cliente: 'PRUEBA QA', referencia: 'ABN-000001',
    rows: [{ folio: 'abcdef', anterior: 1500, pago: 1500 }],
    pagos: [['SU PAGO EFECTIVO', 1000], ['VALE', 880]],
    cambio: 380,
    saldoVale: 0
  });
  assert.match(text, /VALE: 880\.00/);
  assert.match(text, /CAMBIO: 380\.00/);
  assert.match(text, /ABCDEF\s+1,500\.00\s+1,500\.00\s+0\.00/);
});

test('reimprimir crédito saca la copia del cliente y la del pagaré', () => {
  const from = ordersModal.indexOf('const handleReprintTicket = async');
  const body = ordersModal.slice(from, ordersModal.indexOf('const handleViewCancelledTicket', from));
  assert.match(body, /const creditFiles = \[`Ticket_Credito_Cliente_\$\{order\.id\}\.txt`, `Ticket_Credito_Caja_\$\{order\.id\}\.txt`\];/);
  assert.match(body, /setTimeout\(\(\) => saveReprint\(text, creditFiles\[index\]\), 2000\)/);
  // Solo si no es crédito se busca el ticket normal.
  assert.ok(body.indexOf('creditFiles') < body.indexOf('`Ticket_${order.id}.txt`'));
  assert.doesNotMatch(body, /break; \/\/ Stop after first ticket found/);
});

test('la lista de tickets de abono lee el monto del ticket nuevo y de los anteriores', () => {
  const texto = abonoTicketText({
    cajero: 'PRUEBA QA', fecha: '21/12/2026', hora: '10:00', cliente: 'PRUEBA QA', referencia: 'ABN-000001',
    rows: [{ folio: 'AAAAAA', anterior: 12500, pago: 10000 }, { folio: 'BBBBBB', anterior: 300, pago: 300 }],
    pagos: [['SU PAGO EFECTIVO', 10500]], cambio: 200
  });
  assert.equal(abonoTicketTotal(texto), 10300, 'suma la columna PAGO, sin el cambio');
  assert.equal(abonoTicketTotal('ABONO\nTOTAL ABONADO: $1,234.50\n'), 1234.5);
  assert.equal(abonoTicketTotal('otro ticket'), undefined);
});
