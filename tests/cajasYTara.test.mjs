// Pruebas: productos de presentación CAJA (21 dic 2026). Al cambiar la
// cantidad desde la nota, las cajas siguen a la cantidad; y el botón de tara
// abre la pantalla de tara con lo que se capturó en el renglón.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const transpile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText;
const toUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;

const { isBoxUnit, boxesFollowQuantity, boxesForQuantity, capturedTaraFor } =
  await import(toUrl(transpile(await read('src/utils/boxItems.ts'))));

const usePOS = await read('src/hooks/usePOS.ts');
const layout = await read('src/components/POS/POSLayout.tsx');
const panel = await read('src/components/POS/POSOrderPanel.tsx');
const taraModal = await read('src/components/POS/POSTaraModal.tsx');

test('la presentación CAJA se reconoce sin importar mayúsculas', () => {
  assert.equal(isBoxUnit('CAJA'), true);
  assert.equal(isBoxUnit('Caja'), true);
  assert.equal(isBoxUnit(' caja '), true);
  assert.equal(isBoxUnit('KILOGRAMO'), false);
  assert.equal(isBoxUnit('PIEZA'), false);
  assert.equal(isBoxUnit(null), false);
});

test('las cajas siguen a la cantidad solo en productos CAJA sin tara', () => {
  assert.equal(boxesFollowQuantity({ unit: 'CAJA', tara: false }, {}), true);
  assert.equal(boxesFollowQuantity({ unit: 'Caja' }, { tara: 0 }), true);
  // Con tara la cantidad son kilos.
  assert.equal(boxesFollowQuantity({ unit: 'CAJA', tara: true }, {}), false);
  assert.equal(boxesFollowQuantity({ unit: 'CAJA', tara: false }, { tara: 2 }), false);
  assert.equal(boxesFollowQuantity({ unit: 'KILOGRAMO', tara: false }, {}), false);
  assert.equal(boxesFollowQuantity(undefined, {}), false, 'producto que no se encontró');
});

test('media caja cuenta como una caja', () => {
  assert.equal(boxesForQuantity(0.5), 1);
  assert.equal(boxesForQuantity(1), 1);
  assert.equal(boxesForQuantity(1.5), 2);
  assert.equal(boxesForQuantity(3), 3);
  assert.equal(boxesForQuantity(3.0000001), 3, 'sin errores de decimales');
  assert.equal(boxesForQuantity(0), 0);
});

test('la tara capturada se reconoce por su peso por caja', () => {
  const taras = [
    { id: 's', nombre: 'SIN TARA/VENTA POR PIEZA', peso: 0 },
    { id: 'a', nombre: 'CAJA MADERA', peso: 2 },
    { id: 'b', nombre: 'REJA', peso: 1.5 },
    { id: 'c', nombre: 'ARPILLA', peso: 1.5 }
  ];
  assert.equal(capturedTaraFor({ tara: 6, cajas: 3 }, taras).nombre, 'CAJA MADERA');
  // Dos taras pesan 1.5: no se adivina cuál fue.
  const dudosa = capturedTaraFor({ tara: 3, cajas: 2 }, taras);
  assert.equal(dudosa.nombre, 'TARA CAPTURADA');
  assert.equal(dudosa.peso, 1.5);
  assert.equal(capturedTaraFor({ tara: 0, cajas: 4 }, taras), null, 'sin tara');
  assert.equal(capturedTaraFor({ tara: 2.4, cajas: 0 }, []).peso, 2.4);
});

test('al cambiar la cantidad desde la nota se actualizan las cajas', () => {
  const from = usePOS.indexOf('const updateItemQuantity');
  const to = usePOS.indexOf('const updateItemTara');
  assert.ok(from > 0 && to > from);
  const fn = usePOS.slice(from, to);
  assert.match(fn, /boxesFollowQuantity\(product, item\)/);
  assert.match(fn, /cajas: boxesForQuantity\(newQuantity\)/);
});

test('el botón de tara corrige peso, tara y cajas sin cambiar el precio', () => {
  const from = usePOS.indexOf('const updateItemTara');
  const fn = usePOS.slice(from, usePOS.indexOf('// Update item price and level', from));
  assert.match(fn, /availableFor\(order, product\)/, 'revisa el stock');
  assert.match(fn, /total: newQuantity \* i\.unit_price/, 'conserva el precio');
  assert.match(fn, /addTara\(undefined, taraInfo\)/);
  assert.match(panel, /onEditTara\(item\)/);
  assert.match(layout, /onEditTara=\{setTaraEditItem\}/);
  assert.match(layout, /updateItemTara\(currentOrder, taraEditItem\.id, finalQuantity, taraInfo\)/);
  // La pantalla abre con lo capturado: peso bruto = neto + tara, y su precio.
  assert.match(taraModal, /edit\.quantity \+ \(edit\.tara \|\| 0\)/);
  assert.match(taraModal, /const precioKilo = edit \? edit\.unitPrice/);
});
