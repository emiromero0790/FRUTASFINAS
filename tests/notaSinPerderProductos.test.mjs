// Pruebas: una nota guardada no pierde sus productos si falla el cobro (18 dic 2026).
// El pedido C0C0CC quedó vacío: al cobrar se borraron sus productos y al volver a
// escribirlos la base rechazó uno que se había unificado (ya no existía).
//  - Antes de escribir, se revisa que cada producto siga en el catálogo y se avisa cuál falta.
//  - Los renglones nuevos se escriben antes de borrar los anteriores.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const toDataUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;

async function transpile(path) {
  return ts.transpileModule(await read(path), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
  }).outputText;
}

// ids.ts usa el paquete uuid: se apunta a su ruta completa para cargarlo desde data:.
const idsCode = (await transpile('src/utils/ids.ts')).replaceAll("'uuid'", `'${import.meta.resolve('uuid')}'`);
const idsUrl = toDataUrl(idsCode);
const missingCode = (await transpile('src/utils/missingProducts.ts')).replaceAll("'./ids'", `'${idsUrl}'`);
const { orderProductIds, missingProductNames, missingProductsMessage } = await import(toDataUrl(missingCode));

const PLATANO_VIEJO = '6494aacc-8ff9-4172-ab1b-369bf9d25b7a';
const GRANADA = 'f20e1e6d-12c8-4aa5-94cf-338144ccb7ff';
const KIWI = 'ab0c3177-a292-47c3-8dcc-78fd552223e2';
const nota = [
  { product_id: GRANADA, product_name: 'GRANADA COLOMBIANA KGR' },
  { product_id: PLATANO_VIEJO, product_name: 'PLATANO MACHO' },
  { product_id: KIWI, product_name: 'KIWI LOVE' },
  { product_id: PLATANO_VIEJO, product_name: 'PLATANO MACHO' }, // segundo renglón del mismo producto
  { product_id: 'temp-123', product_name: 'SIN ID VALIDO' }
];

test('productos de la nota: sin repetir y solo identificadores válidos', () => {
  assert.deepEqual(orderProductIds(nota), [GRANADA, PLATANO_VIEJO, KIWI]);
  assert.deepEqual(orderProductIds([]), []);
});

test('se detecta el producto que ya no existe en el catálogo', () => {
  assert.deepEqual(missingProductNames(nota, [GRANADA, KIWI]), ['PLATANO MACHO']);
  assert.deepEqual(missingProductNames(nota, [GRANADA, KIWI, PLATANO_VIEJO]), []);
  const aviso = missingProductsMessage(['PLATANO MACHO']);
  assert.match(aviso, /PLATANO MACHO/);
  assert.match(aviso, /vuelva a agregarlos/);
  assert.match(aviso, /La nota no se modificó/);
});

test('saveOrder revisa el catálogo antes de escribir', async () => {
  const pos = await read('src/hooks/usePOS.ts');
  const save = pos.slice(pos.indexOf('const saveOrder = async ('), pos.indexOf('const processOfflineSale = async ('));
  const checkAt = save.indexOf('missingProductNames(order.items');
  assert.ok(checkAt > 0, 'saveOrder busca productos faltantes');
  assert.ok(checkAt < save.indexOf("supabase.from('sales').insert("), 'antes de crear la venta');
  assert.ok(checkAt < save.indexOf('await insertItems('), 'antes de escribir renglones');
  assert.ok(save.includes('throw new Error(missingProductsMessage(missing))'), 'avisa cuáles faltan');
});

test('saveOrder escribe los renglones nuevos antes de borrar los anteriores', async () => {
  const pos = await read('src/hooks/usePOS.ts');
  const save = pos.slice(pos.indexOf('const saveOrder = async ('), pos.indexOf('const processOfflineSale = async ('));
  const existing = save.slice(save.indexOf('// For existing orders, update items only'));
  const insertAt = existing.indexOf('await insertItems(order.id, newItemIds)');
  const deleteOldAt = existing.indexOf(".in('id', previousIds)");
  assert.ok(insertAt > 0, 'escribe los renglones nuevos con identificador propio');
  assert.ok(deleteOldAt > insertAt, 'borra los anteriores después');
  assert.ok(!/\.delete\(\)\s*\.eq\('sale_id', order\.id\)/.test(save), 'ya no borra todos los renglones de golpe');
  assert.ok(existing.includes("await supabase.from('sale_items').delete().in('id', newItemIds);"),
    'si no se pueden borrar los anteriores, quita los nuevos para no duplicar');
});

test('el aviso de error al guardar muestra el motivo', async () => {
  const layout = await read('src/components/POS/POSLayout.tsx');
  assert.ok(!layout.includes("alert('Error al guardar el pedido');"));
  assert.equal(layout.split("alert('Error al guardar el pedido' + (err instanceof Error && err.message").length - 1, 2);
  const pos = await read('src/hooks/usePOS.ts');
  assert.ok(pos.includes("throw new Error(message || 'Error saving order');"));
});
