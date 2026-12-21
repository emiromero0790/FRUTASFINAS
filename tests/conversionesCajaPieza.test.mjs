// Pruebas: caja y pieza con un solo inventario (21 dic 2026). La base de datos
// mueve la existencia del producto ligado; Compras enseña y guarda los precios
// de las dos presentaciones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const transpile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText;
const toUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;

const {
  linkedPresentation,
  linkedQuantity,
  linkedUnitCost,
  equivalenceLabel,
  hasPriceBelowCost
} = await import(toUrl(transpile(await read('src/utils/productConversions.ts'))));

const compras = await read('src/pages/Almacen/ListadoCompras.tsx');
const sql = await read('sql/conversiones_caja_pieza.sql');
const deshacer = await read('sql/conversiones_caja_pieza_deshacer.sql');

const row = { larger_product_id: 'caja', smaller_product_id: 'pieza', factor: '12.0000' };

test('desde la caja, la pieza ligada vale 12 por caja', () => {
  assert.deepEqual(linkedPresentation(row, 'caja'), { partnerId: 'pieza', perUnit: 12, isLarger: true, factor: 12 });
});

test('desde la pieza, la caja ligada vale 1/12 por pieza', () => {
  const link = linkedPresentation(row, 'pieza');
  assert.equal(link.partnerId, 'caja');
  assert.equal(link.isLarger, false);
  assert.equal(link.factor, 12);
  assert.ok(Math.abs(link.perUnit - 1 / 12) < 1e-12);
});

test('sin liga, con otro producto o con un factor que no sirve no hay presentación ligada', () => {
  assert.equal(linkedPresentation(null, 'caja'), null);
  assert.equal(linkedPresentation(row, 'otro'), null);
  assert.equal(linkedPresentation(row, ''), null);
  assert.equal(linkedPresentation({ ...row, factor: 0 }, 'caja'), null);
  assert.equal(linkedPresentation({ ...row, factor: 'x' }, 'caja'), null);
  assert.equal(linkedPresentation({ ...row, smaller_product_id: 'caja' }, 'caja'), null);
});

test('cantidad y costo del producto ligado', () => {
  assert.equal(linkedQuantity(2, 12), 24);
  assert.equal(linkedQuantity(6, 1 / 12), 0.5);
  assert.equal(linkedQuantity(1, 1 / 7), 0.143);
  assert.equal(linkedUnitCost(120, 12), 10);
  assert.equal(linkedUnitCost(10, 1 / 12), 120);
  assert.equal(linkedUnitCost(100, 0), 0);
});

test('la equivalencia se escribe siempre de la caja a la pieza', () => {
  assert.equal(equivalenceLabel(linkedPresentation(row, 'caja'), 'CAJA', 'PZ'), '1 CAJA = 12 PZ');
  assert.equal(equivalenceLabel(linkedPresentation(row, 'pieza'), 'PZ', 'CAJA'), '1 CAJA = 12 PZ');
  assert.equal(equivalenceLabel(linkedPresentation({ ...row, factor: 7 }, 'pieza'), 'PIEZA', 'PAQUETE'), '1 PAQUETE = 7 PIEZA');
});

test('aviso de precio abajo del costo (los precios en 0 no cuentan)', () => {
  assert.equal(hasPriceBelowCost(10, [12, 11, 0, 0, 0]), false);
  assert.equal(hasPriceBelowCost(10, [12, 9, 0, 0, 0]), true);
});

test('Compras trae la presentación ligada del producto escogido y no falla sin la tabla', () => {
  assert.match(compras, /from\('product_conversions'\)/);
  assert.match(compras, /\[newDetalle\.product_id\]\);/);
  assert.match(compras, /No se pudo leer la presentación ligada/);
});

test('Compras guarda los precios del ligado al dar de alta y al editar, y avisa si falla', () => {
  const llamadas = compras.match(/await guardarPreciosLigado\(existingProduct\.id\)/g) || [];
  assert.equal(llamadas.length, 2);
  assert.match(compras, /if \(errorLigado\) pendientes\.push\(errorLigado\)/);
  assert.match(compras, /No se pudieron guardar \$\{errorLigado\}/);
  // Solo precios y costo: la existencia del ligado la mueve la base de datos.
  const guardar = compras.slice(compras.indexOf('const guardarPreciosLigado'), compras.indexOf('const guardarPreciosLigado') + 900);
  assert.doesNotMatch(guardar, /stock/);
  assert.match(guardar, /ligado\.forProductId !== productId/);
});

test('el aviso de costo revisa también los precios del ligado', () => {
  assert.match(compras, /hasPriceBelowCost\(linkedUnitCost\(newDetalle\.costo_unitario, ligado\.link\.perUnit\), preciosLigado\)/);
});

test('el SQL liga 34 parejas y deja fuera las que tienen duda', () => {
  const parejas = sql.match(/^\s+\('[A-Z0-9-]+',\s+'[A-Z0-9-]+',\s+\d+\)/gm) || [];
  assert.equal(parejas.length, 34);
  const codigos = parejas.flatMap(p => p.match(/'([A-Z0-9-]+)'/g));
  assert.equal(new Set(codigos).size, 68);
  for (const fuera of ['GEN-00401', 'GEN-00408', 'WP1675', 'GEN-00061', 'WP2315']) {
    assert.ok(!sql.includes(`'${fuera}'`), fuera);
  }
  assert.ok(!/FRESA/.test(sql));
});

test('el SQL respalda antes de ligar, usa RLS y calcula con el total', () => {
  assert.ok(sql.indexOf('respaldo_existencias_conversiones_dic2026') < sql.indexOf('insert into public.product_conversions'));
  assert.match(sql, /alter table public\.respaldo_existencias_conversiones_dic2026 enable row level security/);
  assert.match(sql, /alter table public\.product_conversions enable row level security/);
  assert.match(sql, /round\(coalesce\(p_new, 0\) \* p_per_unit, 3\) - round\(coalesce\(p_old, 0\) \* p_per_unit, 3\)/);
  assert.match(sql, /pg_trigger_depth\(\) > 1/);
  assert.match(deshacer, /drop table if exists public\.product_conversions/);
});

test('el SQL de la segunda parte liga 7 parejas confirmadas, desactiva 6 repetidos y respalda antes', async () => {
  const sql2 = await read('sql/conversiones_caja_pieza_2.sql');
  const parejas = sql2.match(/^\s+\('[A-Z0-9-]+',\s+'[A-Z0-9-]+',\s+\d+\)/gm) || [];
  assert.equal(parejas.length, 7);
  assert.match(sql2, /\('GEN-00003', 'GEN-00004', 20\)/); // plátano costillón: 20 kg
  const desactivar = sql2.slice(sql2.indexOf('insert into tmp_desactivar'), sql2.indexOf('-- Respaldo'));
  assert.equal((desactivar.match(/\('[A-Z0-9-]+'\)/g) || []).length, 6);
  assert.ok(!desactivar.includes("'GEN-00401'") && !desactivar.includes("'GEN-00061'"));
  assert.ok(!/PLATANO MACHO'|GEN-00001/.test(sql2.replace(/--.*$/gm, '')));
  const respaldo = sql2.indexOf('respaldo_productos_conversiones2_dic2026');
  assert.ok(respaldo < sql2.indexOf("update public.products set status = 'disabled'"));
  assert.ok(respaldo < sql2.indexOf('insert into public.product_conversions'));
  assert.match(sql2, /alter table public\.respaldo_productos_conversiones2_dic2026 enable row level security/);
});

test('el ajuste por conteo respalda antes, apaga la liga solo mientras corrige y la vuelve a prender', async () => {
  const sql3 = await read('sql/ajuste_conteo_caja_pieza_dic2026.sql');
  const filas = sql3.slice(sql3.indexOf('insert into tmp_conteo'), sql3.indexOf('-- Existencia nueva'));
  assert.equal((filas.match(/\('[A-Z0-9-]+', (\d+|null)\)/g) || []).length, 12);
  const respaldo = sql3.indexOf('create table if not exists public.respaldo_existencias_conteo_dic2026');
  const apagar = sql3.indexOf('disable trigger trg_sync_conversion_product_stock');
  assert.ok(respaldo > 0 && respaldo < apagar);
  assert.ok(apagar < sql3.indexOf('update public.products p set stock'));
  assert.ok(sql3.indexOf('enable trigger trg_sync_conversion_product_stock') > sql3.indexOf('update public.stock_almacenes s set stock'));
  assert.ok(sql3.indexOf('enable trigger trg_sync_conversion_warehouse_stock') < sql3.lastIndexOf('commit;'));
  assert.match(sql3, /alter table public\.respaldo_existencias_conteo_dic2026 enable row level security/);
});
