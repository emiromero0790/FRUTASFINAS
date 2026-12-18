// Pruebas: el buscador de productos del punto de venta es igual de flexible que
// el de clientes (18 dic 2026): "man gol" encuentra MANDARINA GOLDEN BEE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(await read('src/utils/textSearch.ts'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { normalizeSearchText, searchWords, containsAllWords, matchesSearchWords } =
  await import(`data:text/javascript,${encodeURIComponent(outputText).replace(/'/g, '%27')}`);

// Igual que el buscador: nombre, código y línea en un solo texto.
const productText = p => normalizeSearchText([p.name, p.code, p.line].filter(Boolean).join(' '));
const catalogo = [
  { name: 'MANDARINA GOLDEN BEE', code: 'WP2403', line: 'OTROS' },
  { name: 'MANZ. GOLDEN 100 FLAVOR', code: 'WP1096', line: 'MANZANAS' },
  { name: 'MANGO ATAULFO', code: 'WP500', line: 'OTROS' },
  { name: 'PIÑA MIEL', code: 'WP77', line: 'OTROS' }
];
const buscar = query => {
  const words = searchWords(query);
  return catalogo.filter(p => containsAllWords(productText(p), words)).map(p => p.name);
};

test('palabras incompletas y en cualquier orden', () => {
  assert.deepEqual(buscar('man gol'), ['MANDARINA GOLDEN BEE', 'MANZ. GOLDEN 100 FLAVOR']);
  assert.deepEqual(buscar('mand gol'), ['MANDARINA GOLDEN BEE']);
  assert.deepEqual(buscar('gol mand'), ['MANDARINA GOLDEN BEE']);
  assert.deepEqual(buscar('golden flavor'), ['MANZ. GOLDEN 100 FLAVOR']);
});

test('sin acentos, mayúsculas ni espacios de más', () => {
  assert.deepEqual(buscar('pina'), ['PIÑA MIEL']);
  assert.deepEqual(buscar('  PIÑA   miel '), ['PIÑA MIEL']);
});

test('también busca por código y línea; vacío muestra todo', () => {
  assert.deepEqual(buscar('wp2403'), ['MANDARINA GOLDEN BEE']);
  assert.deepEqual(buscar('manzanas'), ['MANZ. GOLDEN 100 FLAVOR']);
  assert.equal(buscar('').length, catalogo.length);
  assert.deepEqual(buscar('man xyz'), []);
});

test('searchWords y matchesSearchWords siguen dando lo mismo que antes', () => {
  assert.deepEqual(searchWords('  Man  GOL '), ['man', 'gol']);
  assert.ok(matchesSearchWords('JOSÉ TORRES', 'jos torres'));
  assert.ok(matchesSearchWords(['MANDARINA GOLDEN BEE', 'WP2403'], 'man gol'));
  assert.ok(!matchesSearchWords('MANGO ATAULFO', 'man gol'));
});

test('el buscador del punto de venta usa la búsqueda flexible', async () => {
  const panel = await read('src/components/POS/POSProductPanel.tsx');
  assert.ok(panel.includes('containsAllWords(productSearchText.get(product.id)'), 'filtra con containsAllWords');
  assert.ok(panel.includes('[product.name, product.code, product.line]'), 'busca en nombre, código y línea');
  assert.ok(!panel.includes('product.name.toLowerCase().includes(searchTerm'), 'ya no exige el texto exacto');
});
