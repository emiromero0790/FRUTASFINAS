// Pruebas: la caja tiene en memoria solo las ventas de hoy (y los pedidos
// guardados); la ventana de Pedidos pide los días anteriores solo cuando
// escogen Semana, Mes, Todo o Rango (26 dic 2026, para bajar el consumo de
// datos de Supabase).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const transpile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText;
const toUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;

const { localDateString, dayBefore, olderOrdersRange, combineOrders } =
  await import(toUrl(transpile(await read('src/utils/ordersRange.ts'))));

const day = (y, m, d, h = 0) => new Date(y, m - 1, d, h);

test('fechas locales y día anterior, también al cambiar de mes y de año', () => {
  assert.equal(localDateString(day(2026, 12, 26, 23)), '2026-12-26');
  assert.equal(dayBefore('2026-12-26'), '2026-12-25');
  assert.equal(dayBefore('2026-12-01'), '2026-11-30');
  assert.equal(dayBefore('2027-01-01'), '2026-12-31');
  assert.equal(dayBefore('2028-03-01'), '2028-02-29');
});

test('qué días anteriores pide cada filtro', () => {
  const since = '2026-12-26';
  // Hoy: nada que pedir.
  assert.equal(olderOrdersRange({ start: day(2026, 12, 26), end: day(2026, 12, 26, 23) }, since), null);
  // Semana (desde el domingo 20): del 20 al 25.
  assert.deepEqual(olderOrdersRange({ start: day(2026, 12, 20), end: day(2026, 12, 26, 23) }, since), { from: '2026-12-20', to: '2026-12-25' });
  // Todo: todo lo anterior a hoy.
  assert.deepEqual(olderOrdersRange(null, since), { from: null, to: '2026-12-25' });
  // Rango viejo: solo esos días.
  assert.deepEqual(olderOrdersRange({ start: day(2026, 12, 1), end: day(2026, 12, 5, 23) }, since), { from: '2026-12-01', to: '2026-12-05' });
  // Rango al revés: nada.
  assert.equal(olderOrdersRange({ start: day(2026, 12, 10), end: day(2026, 12, 5, 23) }, since), null);
  // Primer día del mes: "Mes" no pide nada.
  assert.equal(olderOrdersRange({ start: day(2027, 1, 1), end: day(2027, 1, 1, 23) }, '2027-01-01'), null);
});

test('juntar ventas: sin repetir (gana la de la caja) y la más nueva primero', () => {
  const caja = [
    { id: 'hoy', created_at: '2026-12-26T16:00:00Z', v: 'caja' },
    { id: 'guardado', created_at: '2026-12-23T15:00:00Z', v: 'caja' }
  ];
  const older = [
    { id: 'guardado', created_at: '2026-12-23T15:00:00Z', v: 'base' },
    { id: 'ayer', created_at: '2026-12-25T20:00:00Z', v: 'base' }
  ];
  const all = combineOrders(caja, older);
  assert.deepEqual(all.map(o => o.id), ['hoy', 'ayer', 'guardado']);
  assert.equal(all.find(o => o.id === 'guardado').v, 'caja');
});

test('pedir página por página: junta todas y no repite si se recorren', async () => {
  const src = transpile(await read('src/utils/posOrders.ts'))
    .replace(/^import .*$/gm, '')
    .replace('export const toPOSOrder', 'const toPOSOrder');
  const { fetchAllPages } = await import(toUrl(src));
  const rows = Array.from({ length: 5 }, (_, i) => ({ id: 'v' + i }));
  const calls = [];
  const got = await fetchAllPages(async (from, to) => {
    calls.push([from, to]);
    // En la segunda página entra una venta nueva y todo se recorre uno.
    const data = from === 0 ? rows.slice(0, 2) : [{ id: 'v1' }, ...rows.slice(2, 3)];
    return { data: from >= 4 ? [] : data, error: null };
  }, 2);
  assert.deepEqual(calls, [[0, 1], [2, 3], [4, 5]]);
  assert.deepEqual(got.map(r => r.id), ['v0', 'v1', 'v2']);
  await assert.rejects(fetchAllPages(async () => ({ data: null, error: new Error('sin conexión') })), /sin conexión/);
});

test('la caja baja las ventas de hoy y los pedidos guardados, página por página', async () => {
  const src = await read('src/hooks/usePOS.ts');
  assert.match(src, /\.or\(ordersWindowFilter\(since\)\)/);
  assert.match(src, /fetchAllPages<any>\(\(from, to\) => supabase\s*\.from\('sales'\)/);
  const helpers = await read('src/utils/posOrders.ts');
  assert.match(helpers, /`date\.gte\.\$\{sinceDate\},status\.in\.\(saved,draft\)`/);
});

test('las pestañas ya no abren una segunda copia del punto de venta', async () => {
  const src = await read('src/hooks/usePOSTabs.ts');
  assert.doesNotMatch(src, /usePOS\(\)/);
  assert.doesNotMatch(src, /from '\.\/usePOS'/);
  assert.match(src, /newPOSOrder\(user\?\.id, clientName, clientId\)/);
});

test('la ventana de Pedidos abre en Hoy y pide los días anteriores por fecha de venta', async () => {
  const src = await read('src/components/POS/POSOrdersModal.tsx');
  assert.match(src, /useState<DateFilter>\('hoy'\)/);
  assert.match(src, /\.lte\('date', olderRange\.to\)/);
  assert.match(src, /query\.gte\('date', olderRange\.from\)/);
  assert.match(src, /combineOrders\(cajaOrders, olderOrders\)/);
  const layout = await read('src/components/POS/POSLayout.tsx');
  assert.match(layout, /ordersSince=\{ordersSince\}/);
});
