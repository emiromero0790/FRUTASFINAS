// Pruebas de un producto en varios renglones del pedido (diciembre 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/utils/orderLines.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { mergeByProduct, quantityInOrder, distributionPerLine } =
  await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

const pedido = [
  { id: 'a', product_id: 'AJO', product_name: 'AJO', quantity: 10 },
  { id: 'b', product_id: 'NUEZ', product_name: 'NUEZ', quantity: 2.5 },
  { id: 'c', product_id: 'AJO', product_name: 'AJO', quantity: 5 },
];

test('el inventario se calcula con la suma de los renglones del producto', () => {
  assert.deepEqual(mergeByProduct(pedido).map(i => [i.product_id, i.quantity]), [['AJO', 15], ['NUEZ', 2.5]]);
});

test('cantidad del producto en el pedido, con y sin el renglón que se edita', () => {
  assert.equal(quantityInOrder(pedido, 'AJO'), 15);
  assert.equal(quantityInOrder(pedido, 'AJO', 'c'), 10);
  assert.equal(quantityInOrder(pedido, 'MANGO'), 0);
});

test('venta sin conexión: el almacén se descuenta una sola vez aunque haya 2 renglones', () => {
  const reparto = {
    AJO: [{ warehouse_id: 'BODEGA_OFFLINE', warehouse_name: 'BODEGA', quantity: 15 }],
    NUEZ: [{ warehouse_id: 'BODEGA_OFFLINE', warehouse_name: 'BODEGA', quantity: 2.5 }],
  };
  const porRenglon = distributionPerLine(pedido, reparto);
  // La función de Supabase aplica el reparto en cada renglón del producto.
  const descontadoAjo = pedido.filter(i => i.product_id === 'AJO')
    .reduce(sum => sum + porRenglon.AJO[0].quantity, 0);
  assert.equal(descontadoAjo, 15);
  assert.equal(porRenglon.NUEZ[0].quantity, 2.5);
});
