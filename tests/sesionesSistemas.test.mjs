// Pruebas de las sesiones separadas del ERP y el POS (diciembre 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/utils/appSystem.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { systemForPath, resolvePageSystem, authStorageKey } =
  await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

const URL_SUPABASE = 'https://qihyadwezpghlqqizcyp.supabase.co';

test('cada ruta pertenece a un sistema; el inicio de sesión y la raíz sirven para los dos', () => {
  assert.equal(systemForPath('/pos'), 'POS');
  assert.equal(systemForPath('/header-only'), 'POS');
  assert.equal(systemForPath('/ejecutivo/dashboard'), 'ERP');
  assert.equal(systemForPath('/almacen/ajustes'), 'ERP');
  assert.equal(systemForPath('/login'), null);
  assert.equal(systemForPath('/'), null);
});

test('la ruta manda; en el inicio de sesión manda lo que eligió la pestaña', () => {
  assert.equal(resolvePageSystem('/pos', 'ERP'), 'POS');
  assert.equal(resolvePageSystem('/almacen/ajustes', 'POS'), 'ERP');
  assert.equal(resolvePageSystem('/login', 'POS'), 'POS');
  assert.equal(resolvePageSystem('/login', null), 'ERP');
  assert.equal(resolvePageSystem('/login', null, 'POS'), 'POS');
  assert.equal(resolvePageSystem('/', 'cualquier cosa'), 'ERP');
});

test('el POS conserva la llave de sesión de siempre y el ERP usa otra', () => {
  assert.equal(authStorageKey(URL_SUPABASE, 'POS'), 'sb-qihyadwezpghlqqizcyp-auth-token');
  assert.equal(authStorageKey(URL_SUPABASE, 'ERP'), 'sb-qihyadwezpghlqqizcyp-auth-token-erp');
});
