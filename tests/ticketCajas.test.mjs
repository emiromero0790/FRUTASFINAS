// Pruebas de cajas, tara y renglones de productos del ticket (diciembre 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/utils/ticketItems.ts', import.meta.url), 'utf8');
const transpile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText;
const toUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;
const moneyUrl = toUrl(transpile(await readFile(new URL('../src/utils/money.ts', import.meta.url), 'utf8')));
const t = await import(toUrl(transpile(source).replace("from './money'", `from '${moneyUrl}'`)));

test('kilos con los decimales necesarios, como el ticket anterior', () => {
  assert.equal(t.formatKg(123), '123.0');
  assert.equal(t.formatKg(12.5), '12.5');
  assert.equal(t.formatKg(10.125), '10.125');
  assert.equal(t.formatKg(0), '0.0');
});

test('peso bruto = neto + tara; sin tara, bruto y neto son la cantidad', () => {
  assert.deepEqual(t.itemWeights({ product_name: 'PRUEBA QA', quantity: 110.5, unit_price: 34, total: 3757, tara: 12.5, cajas: 5 }),
    { bruto: 123, tara: 12.5, neto: 110.5 });
  assert.deepEqual(t.itemWeights({ product_name: 'PRUEBA QA', quantity: 3.4, unit_price: 78, total: 265.2 }),
    { bruto: 3.4, tara: 0, neto: 3.4 });
});

test('dos capturas del mismo producto suman cajas y tara', () => {
  assert.deepEqual(t.addTara({ tara: 5, cajas: 2 }, { tara: 7.5, cajas: 3 }), { tara: 12.5, cajas: 5 });
  assert.deepEqual(t.addTara(undefined, { tara: 0, cajas: 0 }), {});
  assert.deepEqual(t.addTara({ tara: 2.5, cajas: 1 }, undefined), { tara: 2.5, cajas: 1 });
});

test('cajas del pedido: solo las capturadas con tara', () => {
  assert.equal(t.orderBoxes([{ cajas: 5 }, {}, { cajas: 3 }]), 8);
  assert.equal(t.orderBoxes([]), 0);
});

test('renglones del ticket: nombre con cajas, luego P.BRUTO TARA P.NETO P.U. TOTAL', () => {
  const text = t.ticketItemsText([
    { product_name: 'PRUEBA QA MANZANA GRANEL', quantity: 110.5, unit_price: 34, total: 3757, tara: 12.5, cajas: 5 },
    { product_name: 'PRUEBA QA ALFAJOR', quantity: 3.4, unit_price: 78, total: 265.2 }
  ]);
  const lines = text.split('\n');
  assert.deepEqual(lines[0].trim().split(/\s+/), ['P.BRUTO', 'TARA', 'P.NETO', 'P.U.', 'TOTAL']);
  assert.equal(lines[1], '5 Cj - PRUEBA QA MANZANA GRANEL');
  assert.deepEqual(lines[2].trim().split(/\s+/), ['123.0', '12.5', '110.5', '$34.00', '$3,757.00']);
  assert.equal(lines[3], 'PRUEBA QA ALFAJOR');
  assert.deepEqual(lines[4].trim().split(/\s+/), ['3.4', '0.0', '3.4', '$78.00', '$265.20']);
  assert.equal(lines[5], 'CAJAS: 5');
  // Cabe en el papel de 80 mm y las columnas quedan alineadas.
  for (const line of lines) assert.ok(line.length <= t.TICKET_WIDTH, line);
  assert.equal(lines[2].length, lines[0].length);
  // El lector de tickets busca "TOTAL:"; el encabezado no debe confundirlo.
  assert.ok(!lines[0].includes('TOTAL:'));
});

test('el pagaré se acomoda en renglones del ancho del ticket sin cortar palabras', () => {
  const { wrapText, TICKET_WIDTH } = t;
  const texto = 'DEBO Y PAGARE INCONDICIONALMENTE EN EL LUGAR DE EXPEDICION ESTE PAGARE A LA ORDEN DE CESAR DURAN NIETO, LA CANTIDAD DE $1500.00 (MIL QUINIENTOS PESOS 00/100 M.N.).';
  const renglones = wrapText(texto);
  assert.ok(renglones.every(r => r.length <= TICKET_WIDTH));
  assert.equal(renglones.join(' '), texto);
  assert.ok(renglones.length <= 4);
});

test('la vista de ventas canceladas lee los productos del ticket nuevo', () => {
  const texto = t.ticketItemsText([
    { product_name: 'MANZANA DELICIA', quantity: 110.5, unit_price: 34, total: 3757, tara: 12.5, cajas: 5 },
    { product_name: 'ALFAJOR', quantity: 3.4, unit_price: 78, total: 265.2 },
  ]);
  const lineas = ['CLIENTE: PRUEBA QA', '-----', ...texto.split('\n'), '-----', 'SUBTOTAL: $4022.20'];
  assert.deepEqual(t.parseTicketItemLines(lineas), [
    { qty: '110.5', name: '5 Cj - MANZANA DELICIA', unitPrice: '34.00', total: '3,757.00' },
    { qty: '3.4', name: 'ALFAJOR', unitPrice: '78.00', total: '265.20' },
  ]);
  assert.deepEqual(t.parseTicketItemLines(['CANT.   PRODUCTO', '1.000 AJO $ 95.00 $ 95.00']), []);
});

test('títulos centrados en el ancho del ticket', () => {
  const titulo = t.centerText('COMPROBANTE DE MOVIMIENTO');
  assert.equal(titulo.trim(), 'COMPROBANTE DE MOVIMIENTO');
  assert.ok(titulo.length <= t.TICKET_WIDTH);
  assert.ok(Math.abs((titulo.length - titulo.trim().length) - (t.TICKET_WIDTH - titulo.length)) <= 1);
});

test('ticket compacto: sin renglones vacíos, líneas del ancho del ticket y mismos datos', () => {
  const original = [
    '', '================================================', '               FRUTAS FINAS DURAN',
    '================================================', '', 'FOLIO VALE: VAL-0001', 'EFECTIVO EN CAJA: $500.00', '',
    '------------------------', '', '------------------------', '   123.0    12.5    110.5    $34.00   $3757.00',
    '             $1,500.00', '      Documento sin valor fiscal', '', '', '', '', '________________________________', 'FIRMA', '',
  ].join('\n') + '\n\x0C';
  const compacto = t.compactTicket(original).split('\n');
  const W = t.TICKET_WIDTH;
  assert.deepEqual(compacto, [
    '='.repeat(W), t.centerText('FRUTAS FINAS DURAN'), '='.repeat(W),
    'FOLIO VALE: VAL-0001', 'EFECTIVO EN CAJA: $500.00', '-'.repeat(W),
    '   123.0    12.5    110.5    $34.00   $3757.00', t.centerText('$1,500.00'), '      Documento sin valor fiscal',
    '', '', '________________________________', 'FIRMA', '\x0C',
  ]);
});

test('ticket compacto: el segundo renglón de una dirección no se centra', () => {
  const linea = '           MORELIA, MICHOACAN CP 58118';
  assert.equal(t.compactTicket(`DIRECCION: PEPINO 18-19\n${linea}`).split('\n')[1], linea);
});

test('importes con comas; si no caben en su columna, van sin comas', () => {
  const [, numeros] = t.ticketItemLines({ product_name: 'PRUEBA QA', quantity: 10, unit_price: 1940, total: 19400 });
  assert.deepEqual(numeros.trim().split(/\s+/), ['10.0', '0.0', '10.0', '$1,940.00', '$19,400.00']);
  assert.ok(numeros.length <= t.TICKET_WIDTH);
  const [, grande] = t.ticketItemLines({ product_name: 'PRUEBA QA', quantity: 1, unit_price: 150000, total: 150000 });
  assert.deepEqual(grande.trim().split(/\s+/), ['1.0', '0.0', '1.0', '$150000.00', '$150000.00']);
  // El lector de tickets entiende los dos formatos.
  assert.deepEqual(t.parseTicketItemLines(['P.BRUTO TARA P.NETO P.U. TOTAL', 'PRUEBA QA', numeros]),
    [{ qty: '10.0', name: 'PRUEBA QA', unitPrice: '1,940.00', total: '19,400.00' }]);
});
