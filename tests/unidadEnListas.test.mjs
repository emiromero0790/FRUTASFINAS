// Pruebas: en las listas de productos de Almacén se ve la presentación
// (CAJA, PIEZA, KILOGRAMO...) para distinguir la caja de la pieza (21 dic 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const transpile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
}).outputText;
const toUrl = code => `data:text/javascript,${encodeURIComponent(code).replace(/'/g, '%27')}`;

const { productNameWithUnit } = await import(toUrl(transpile(await read('src/utils/productLabel.ts'))));

test('el nombre lleva la presentación entre paréntesis', () => {
  assert.equal(productNameWithUnit({ name: 'BLUEBERRY JUMBO', unit: 'PIEZA' }), 'BLUEBERRY JUMBO (PIEZA)');
  assert.equal(productNameWithUnit({ name: 'BLUEBERRY JUMBO', unit: 'CAJA' }), 'BLUEBERRY JUMBO (CAJA)');
  assert.equal(productNameWithUnit({ name: ' PISTACHE ', unit: ' PAQUETE ' }), 'PISTACHE (PAQUETE)');
});

test('sin presentación queda solo el nombre', () => {
  assert.equal(productNameWithUnit({ name: 'NUEVO', unit: '' }), 'NUEVO');
  assert.equal(productNameWithUnit({ name: 'NUEVO', unit: null }), 'NUEVO');
  assert.equal(productNameWithUnit({ name: null, unit: null }), '');
});

test('Ajustes, Traspasos, Kardex y Compras enseñan la presentación en la lista', async () => {
  for (const [file, veces] of [
    ['src/pages/Almacen/Ajustes.tsx', 1],
    ['src/pages/Almacen/EstadoTraspaso.tsx', 2],
    ['src/pages/Almacen/Kardex.tsx', 1],
    ['src/pages/Almacen/ListadoCompras.tsx', 1]
  ]) {
    const src = await read(file);
    assert.equal((src.match(/productNameWithUnit\(product\)/g) || []).length, veces, file);
    assert.doesNotMatch(src, /label: `\$\{product\.name\} - /, file);
  }
});
