// Pruebas: al cobrar se revisa la existencia real en la base, solo de los
// productos del pedido, para que dos cajas no vendan lo mismo en los segundos
// en que la pantalla aún no se actualiza (22 dic 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const transpile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText;
const toUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;

const { findStockIssues, stockLookup } = await import(toUrl(transpile(await read('src/utils/stockCheck.ts'))));

const items = [
  { product_id: 'zarza', product_name: 'ZARZAMORA', quantity: 2 },
  { product_id: 'blue', product_name: 'BLUEBERRY JUMBO', quantity: 5 }
];

test('otra caja ya vendió: la base manda aunque la caja todavía vea existencia', () => {
  const local = [{ id: 'zarza', stock: 2 }, { id: 'blue', stock: 240 }];
  // En la caja aún se ven 2 zarzamoras, pero en la base ya quedan 0.
  const current = new Map([['zarza', 0], ['blue', 240]]);
  assert.deepEqual(findStockIssues(items, stockLookup(current, local)), [
    { product_name: 'ZARZAMORA', required: 2, available: 0 }
  ]);
});

test('sin internet o si tarda, se usa la existencia de la caja', () => {
  const local = [{ id: 'zarza', stock: 2 }, { id: 'blue', stock: 3 }];
  assert.deepEqual(findStockIssues(items, stockLookup(null, local)), [
    { product_name: 'BLUEBERRY JUMBO', required: 5, available: 3 }
  ]);
});

test('producto que no se conoce en ningún lado no se revisa, igual que antes', () => {
  assert.deepEqual(findStockIssues(items, stockLookup(new Map(), [])), []);
  assert.deepEqual(findStockIssues([{ product_id: null, product_name: 'LIBRE', quantity: 9 }], () => 0), []);
});

test('al editar una venta cuenta lo que regresa de la venta original', () => {
  const current = new Map([['zarza', 0], ['blue', 0]]);
  const returns = { zarza: 2, blue: 4 };
  assert.deepEqual(findStockIssues(items, stockLookup(current), returns), [
    { product_name: 'BLUEBERRY JUMBO', required: 5, available: 4 }
  ]);
});

test('alcanza justo: no hay aviso', () => {
  assert.deepEqual(findStockIssues(items, stockLookup(new Map([['zarza', 2], ['blue', 5]]))), []);
});

test('la ventana de cobro pide a la base solo los productos del pedido, con límite de tiempo', async () => {
  const src = await read('src/components/POS/POSPaymentModal.tsx');
  assert.doesNotMatch(src, /useProducts/, 'ya no baja el catálogo completo al abrir');
  assert.match(src, /\.from\('products'\)\s*\.select\('id, stock'\)\s*\.in\('id', productIds\)/);
  assert.match(src, /setTimeout\(\(\) => controller\.abort\(\), 4000\)/);
  assert.match(src, /if \(productIds\.length === 0 \|\| !navigator\.onLine\) return null;/);
  assert.match(src, /findStockIssues\(items, stockLookup\(current, products\), order\.edit_of\?\.returns \|\| \{\}\)/);
  // El permiso para vender sin existencia sigue igual.
  assert.match(src, /hasPermission\('permiso_venta_sin_existencia'\)/);

  const layout = await read('src/components/POS/POSLayout.tsx');
  assert.match(layout, /beforeProcessPayment=\{ensureActiveOrderLock\}\s*products=\{products\}/);
});
