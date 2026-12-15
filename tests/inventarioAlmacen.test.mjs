// Pruebas de las reglas de Almacén: ajustes, compras y traspasos (diciembre 2026).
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

const {
  totalAfterAdjustment,
  purchaseReference,
  warehouseFromPurchaseReference,
  warehouseFromExpenseDescription,
  suggestedPrices,
  priceWithTax,
  transferMovements
} = await load('inventoryRules.ts');

test('un ajuste suma lo que hay en los demás almacenes al total', () => {
  // 10 en BODEGA y 5 en FRIJOL; BODEGA queda en 8 → total 13, no 8.
  assert.equal(totalAfterAdjustment(8, [5]), 13);
  // Con un solo almacén, el total es lo ajustado.
  assert.equal(totalAfterAdjustment(8, []), 8);
  assert.equal(totalAfterAdjustment(0.25, [0.1]), 0.35);
  assert.equal(totalAfterAdjustment(-3, [2]), 2);
});

test('la referencia de una compra guarda el almacén y se puede leer de vuelta', () => {
  const ref = purchaseReference('BODEGA', '428f6dd1-9674-4e4a-b455-9696f7f4dc2f');
  assert.equal(ref, 'COMPRA-BODEGA-f4dc2f');
  assert.equal(warehouseFromPurchaseReference(ref), 'BODEGA');
  // Referencias anteriores (COMPRA-ALMACÉN-número) también se leen.
  assert.equal(warehouseFromPurchaseReference('COMPRA-FRIJOL-662721'), 'FRIJOL');
  assert.equal(warehouseFromPurchaseReference('COMPRA-BODEGA NORTE-662721'), 'BODEGA NORTE');
  assert.equal(warehouseFromPurchaseReference('PRUEBA QA ENTRADA'), null);
  assert.equal(warehouseFromPurchaseReference(null), null);
});

test('el almacén también se lee de la descripción del gasto de la compra', () => {
  const desc = 'Compra de 10 PIEZA de AJO del proveedor X. Almacén de destino: BODEGA. Costo unitario: $1.00. Ref: COMPRA-BODEGA-f4dc2f';
  assert.equal(warehouseFromExpenseDescription(desc), 'BODEGA');
  assert.equal(warehouseFromExpenseDescription('Gasto de luz'), null);
});

test('los precios sugeridos solo dependen del costo', () => {
  const p = suggestedPrices(45);
  assert.equal(Number(p.precio1.toFixed(2)), 58.5);
  assert.equal(Number(p.precio2.toFixed(2)), 64.35);
  assert.equal(Number(p.precio5.toFixed(2)), 81.9);
});

test('el precio con IVA sale del precio 1 y se redondea a centavos', () => {
  assert.equal(priceWithTax(1.3, 16), 1.51);
  assert.equal(priceWithTax(6.5, 16), 7.54);
  assert.equal(priceWithTax(0, 16), 0);
});

test('un traspaso deja salida y entrada con el nombre del producto', () => {
  const [salida, entrada] = transferMovements({
    transferId: '1ca10f1b-755a-4039-ab40-6e99c76c8707',
    productId: 'p1',
    productName: 'AJO',
    quantity: 3,
    date: '2026-12-14',
    fromWarehouse: 'BODEGA',
    toWarehouse: 'FRIJOL',
    userName: 'Administrador',
    userId: 'u1'
  });
  assert.equal(salida.type, 'salida');
  assert.equal(entrada.type, 'entrada');
  assert.equal(salida.product_name, 'AJO');
  assert.equal(salida.quantity, entrada.quantity);
  assert.equal(salida.reference, 'TRASPASO-6c8707 SALE DE BODEGA');
  assert.equal(entrada.reference, 'TRASPASO-6c8707 ENTRA A FRIJOL');
  // En el Kardex se anulan: la existencia total no cambia.
  const neto = (entrada.type === 'entrada' ? entrada.quantity : 0) - (salida.type === 'salida' ? salida.quantity : 0);
  assert.equal(neto, 0);
});
