// Pruebas: el punto de venta baja solo lo que cambió en vez de bajar otra vez
// el catálogo, los clientes y las ventas completos (22 dic 2026). Supabase avisó
// que el plan gratis se pasó del límite de datos transferidos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const transpile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText;
const toUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;

const { latestTimestamp, changedSince, mergeById, mergeRecent, OVERLAP_MS } =
  await import(toUrl(transpile(await read('src/utils/incrementalSync.ts'))));

test('la fecha más reciente se compara como fecha, no como texto', () => {
  const rows = [
    { updated_at: '2026-12-21T22:05:00.5+00:00' },
    { updated_at: '2026-12-21T22:05:00+00:00' },
    { updated_at: '2026-12-21T16:06:00-06:00' }, // 22:06 UTC, la más nueva
    { updated_at: null }
  ];
  assert.equal(latestTimestamp(rows), '2026-12-21T16:06:00-06:00');
  assert.equal(latestTimestamp([], '2026-12-21T10:00:00+00:00'), '2026-12-21T10:00:00+00:00');
  assert.equal(latestTimestamp([{ updated_at: '2026-12-21T09:00:00+00:00' }], '2026-12-21T10:00:00+00:00'), '2026-12-21T10:00:00+00:00');
  assert.equal(latestTimestamp(null), null);
  assert.equal(latestTimestamp([{ created_at: '2026-12-21T09:00:00+00:00' }], null, 'created_at'), '2026-12-21T09:00:00+00:00');
});

test('se piden cambios desde 5 minutos antes de lo último que se vio', () => {
  assert.equal(OVERLAP_MS, 5 * 60 * 1000);
  assert.equal(changedSince('2026-12-21T22:05:00+00:00'), '2026-12-21T22:00:00.000Z');
  assert.equal(changedSince(null), null);
  assert.equal(changedSince('no es fecha'), null);
});

test('mezclar: reemplaza en su lugar, quita las que ya no van y mete las nuevas en orden', () => {
  const byName = (a, b) => a.name.localeCompare(b.name, 'es');
  const current = [
    { id: 'a', name: 'AGUACATE', stock: 5, status: 'active' },
    { id: 'c', name: 'CEBOLLA', stock: 2, status: 'active' },
    { id: 'z', name: 'ZARZAMORA', stock: 1, status: 'active' }
  ];
  const changed = [
    { id: 'c', name: 'CEBOLLA', stock: 1, status: 'active' },      // vendió 1
    { id: 'z', name: 'ZARZAMORA', stock: 0, status: 'disabled' },  // la dieron de baja
    { id: 'b', name: 'BLUEBERRY', stock: 9, status: 'active' },    // nuevo
    { id: 'x', name: 'XOCONOSTLE', stock: 0, status: 'disabled' }  // nuevo pero inactivo
  ];
  const merged = mergeById(current, changed, p => p.status === 'active', byName);
  assert.deepEqual(merged.map(p => `${p.id}:${p.stock}`), ['a:5', 'b:9', 'c:1']);
  assert.equal(current.length, 3, 'no cambia la lista original');
  assert.deepEqual(mergeById(current, []), current);
});

const sale = (id, minute) => ({ id, created_at: `2026-12-21T22:${String(minute).padStart(2, '0')}:00+00:00` });

test('ventas recientes: se agregan arriba y se actualizan sin bajar todo', () => {
  const current = [sale('s3', 30), sale('s2', 20), sale('s1', 10)];
  const recent = [sale('s4', 40), { ...sale('s3', 30), status: 'paid' }];
  const merged = mergeRecent(current, recent, 2);
  assert.deepEqual(merged.map(s => s.id), ['s4', 's3', 's2', 's1']);
  assert.equal(merged[1].status, 'paid');
});

test('ventas recientes: la que se canceló dentro del tramo reciente se quita', () => {
  const current = [sale('s4', 40), sale('s3', 30), sale('s2', 20), sale('s1', 10)];
  // s3 se canceló en otra caja: las 2 más recientes ahora son s4 y s2.
  const merged = mergeRecent(current, [sale('s4', 40), sale('s2', 20)], 2);
  assert.deepEqual(merged.map(s => s.id), ['s4', 's2', 's1']);
});

test('ventas recientes: si llegaron menos que el límite, ya son todas', () => {
  const current = [sale('s2', 20), sale('s1', 10)];
  assert.deepEqual(mergeRecent(current, [sale('s2', 20)], 30).map(s => s.id), ['s2']);
  assert.deepEqual(mergeRecent(current, [], 30), []);
});

test('ventas recientes: lo más viejo que el tramo reciente se queda', () => {
  const current = [sale('s3', 30), sale('s2', 20), sale('s1', 10)];
  const merged = mergeRecent(current, [sale('s5', 50), sale('s4', 40)], 2);
  assert.deepEqual(merged.map(s => s.id), ['s5', 's4', 's3', 's2', 's1']);
});

test('la revisión de cambios ya no hace una prueba de conexión extra y se pausa con la ventana oculta', async () => {
  const src = await read('src/hooks/useAutoSync.ts');
  assert.doesNotMatch(src, /from\('users'\)/);
  assert.match(src, /document\.visibilityState === 'hidden'/);
  assert.match(src, /visibilitychange/);
  assert.match(src, /onDataUpdateRef\.current\(changedTables\)/);
  assert.match(src, /if \(checkingRef\.current\) return;/);
  assert.match(src, /count: 'exact', head: true/, 'sigue notando ventas canceladas en otra caja');
});

test('el inicio de sesión ya no revisa la tabla de usuarios cada 10 segundos', async () => {
  const src = await read('src/context/AuthContext.tsx');
  assert.doesNotMatch(src, /useAutoSync/);
});

test('la caja actualiza solo lo que cambió y baja todas las ventas solo con la ventana de pedidos', async () => {
  const layout = await read('src/components/POS/POSLayout.tsx');
  assert.match(layout, /onDataUpdate: changed => refreshChanged\(changed, \{ fullOrders: showOrdersModalRef\.current \}\)/);
  assert.match(layout, /onOpenOrders=\{\(\) => \{ refreshChanged\(undefined, \{ fullOrders: true \}\); setShowOrdersModal\(true\); \}\}/);
  assert.match(layout, /onRefreshData=\{\(\) => refreshChanged\(\)\}/);
  assert.match(layout, /onPaymentProcessed=\{\(\) => refreshChanged\(\)\}/);
  assert.doesNotMatch(layout, /onDataUpdate: refetch/);

  const pos = await read('src/hooks/usePOS.ts');
  assert.match(pos, /await Promise\.all\(\[refreshChangedProducts\(\), refreshRecentOrders\(\)\]\);/);
  assert.doesNotMatch(pos, /await fetchProducts\(\);\n\s*await fetchOrders\(\);/);
  assert.match(pos, /\.gte\('updated_at', since\)/);
  assert.match(pos, /\.eq\('status', 'active'\)/);
  assert.match(pos, /\.limit\(RECENT_ORDERS\)/);
  // Si algo no cuadra, se baja la lista completa.
  assert.match(pos, /active\.count !== merged\.length\) return fetchProducts\(\)/);
  assert.match(pos, /total\.count !== merged\.length\) return fetchClients\(\)/);
  assert.match(pos, /rows\.length >= 1000\) return fetchProducts\(\)/);
});

test('la campanita del ERP cuenta los productos con poca existencia sin bajarlos', async () => {
  const src = await read('src/components/Layout/Header.tsx');
  assert.match(src, /select\('id', \{ count: 'exact', head: true \}\)\s*\.lt\('stock', 20\)/);
  assert.match(src, /\.from\('sales'\)\s*\.select\('total'\)\s*\.eq\('status', 'pending'\)/);
  assert.match(src, /\$\{lowStockCount\} productos con stock menor a 20 unidades/);
  assert.doesNotMatch(src, /products\.length/);
});

test('al regresar el internet la revisión de cambios se hace de inmediato', async () => {
  const src = await read('src/hooks/useAutoSync.ts');
  assert.match(src, /window\.addEventListener\('online', onOnline\)/);
  assert.match(src, /window\.removeEventListener\('online', onOnline\)/);
  assert.match(src, /if \(!navigator\.onLine\) return;/);
});
