// Pruebas del código automático de productos nuevos (diciembre 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/utils/productCode.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { nextProductCode, DEFAULT_PRODUCT_CODE } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

test('sigue la serie con más productos, con el número siguiente al más alto', () => {
  assert.equal(nextProductCode(['WP7', 'WP888', 'WP2341', 'WP1714', 'GEN-01226', 'GEN-00719']), 'WP2342');
});

test('respeta los ceros a la izquierda de la serie', () => {
  assert.equal(nextProductCode(['GEN-00719', 'GEN-01226', 'GEN-00763', 'WP7']), 'GEN-01227');
});

test('ignora códigos de barras y códigos con fecha (PROD-1734567890123)', () => {
  assert.equal(nextProductCode(['7501234567890', 'PROD-1734567890123', 'PROD-1734567890999', 'WP10']), 'WP11');
});

test('sin productos todavía, usa un código inicial', () => {
  assert.equal(nextProductCode([]), DEFAULT_PRODUCT_CODE);
  assert.equal(nextProductCode(['', 'ABC']), DEFAULT_PRODUCT_CODE);
});
