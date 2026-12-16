// Pruebas de las listas de Chofer y Vendedor del POS (diciembre 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/utils/staffRoles.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { staffForRole, staffName } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

const empleados = [
  { nombre: 'PRUEBA', apellido_paterno: 'QA UNO', puesto: 'VENDEDOR' },
  { nombre: 'PRUEBA', apellido_paterno: 'QA DOS', puesto: 'CHOFER' },
  { nombre: 'PRUEBA', apellido_paterno: 'QA TRES', puesto: 'DIRECTOR' },
  { nombre: 'PRUEBA', apellido_paterno: 'QA CUATRO', puesto: ' vendedor ' }
];

test('cada lista muestra solo a los empleados con su puesto', () => {
  assert.deepEqual(staffForRole(empleados, 'VENDEDOR').map(staffName), ['PRUEBA QA UNO', 'PRUEBA QA CUATRO']);
  assert.deepEqual(staffForRole(empleados, 'CHOFER').map(staffName), ['PRUEBA QA DOS']);
});

test('mientras nadie tenga el puesto, la lista muestra a todos', () => {
  const sinPuestos = [{ nombre: 'PRUEBA', apellido_paterno: 'QA', puesto: 'DIRECTOR' }, { nombre: 'X', apellido_paterno: 'Y' }];
  assert.equal(staffForRole(sinPuestos, 'VENDEDOR').length, 2);
  assert.equal(staffForRole([], 'CHOFER').length, 0);
});
