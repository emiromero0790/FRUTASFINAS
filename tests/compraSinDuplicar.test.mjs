// Pruebas: una compra entra al producto escogido y no crea duplicados (diciembre 2026).
//
// El 18 dic 2026 una compra de CIRUELA PASA SIN HUESO creó otro producto con el
// mismo código: se buscaba el producto por nombre y, como la caja y el kilo se
// llaman igual, la búsqueda fallaba y se daba de alta uno nuevo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/utils/inventoryRules.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { purchaseProductTarget, escapeLikePattern } = await import(
  `data:text/javascript,${encodeURIComponent(outputText)}`
);

const productos = [
  { id: 'kg', name: 'CIRUELA PASA SIN HUESO' },
  { id: 'caja', name: 'CIRUELA PASA SIN HUESO' },
  { id: 'otro', name: 'ZARZAMORA' }
];

test('con un producto escogido de la lista, la compra entra a ese producto', () => {
  assert.deepEqual(
    purchaseProductTarget('caja', 'CIRUELA PASA SIN HUESO', productos),
    { kind: 'existing', productId: 'caja' }
  );
});

test('si se escribe un nombre que ya existe sin escogerlo, no se crea otro', () => {
  assert.deepEqual(
    purchaseProductTarget('', 'CIRUELA PASA SIN HUESO', productos),
    { kind: 'choose', matches: 2 }
  );
  // Sin importar mayúsculas ni espacios de más.
  assert.deepEqual(
    purchaseProductTarget('', '  zarzamora ', productos),
    { kind: 'choose', matches: 1 }
  );
});

test('un nombre que no existe crea un producto nuevo', () => {
  assert.deepEqual(purchaseProductTarget('', 'CIRUELA PASA 5KG', productos), { kind: 'new' });
  assert.deepEqual(purchaseProductTarget(null, 'MANGO ATAULFO', []), { kind: 'new' });
});

test('al buscar un nombre exacto, % y _ cuentan como letras', () => {
  assert.equal(escapeLikePattern('MIEL 100%'), 'MIEL 100\\%');
  assert.equal(escapeLikePattern('UVA_ROJA'), 'UVA\\_ROJA');
  assert.equal(escapeLikePattern('A\\B'), 'A\\\\B');
  assert.equal(escapeLikePattern('CIRUELA PASA SIN HUESO'), 'CIRUELA PASA SIN HUESO');
});

test('el modal de compra ya no busca el producto por nombre', async () => {
  const page = await readFile(new URL('../src/pages/Almacen/ListadoCompras.tsx', import.meta.url), 'utf8');
  assert.ok(!page.includes(".ilike('name', newDetalle.producto)"), 'no debe buscar por nombre');
  assert.ok(page.includes(".eq('id', target.productId)"), 'alta: usa el producto escogido');
  assert.ok(page.includes(".eq('id', originalItem.product_id)"), 'editar: usa el producto de la compra');
});
