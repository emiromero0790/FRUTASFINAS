// Pruebas: la cantidad del POS llega al peso de la tara, tenga o no tara (diciembre 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/components/POS/POSTaraModal.tsx', import.meta.url), 'utf8');

test('la cantidad escrita llega al peso también en productos con tara', () => {
  // Al agregar un producto (sin renglón que revisar) el peso es la cantidad escrita.
  const pesoInicial = source.slice(source.indexOf('const [pesoBruto, setPesoBruto]'), source.indexOf('const [cajasText'));
  assert.match(
    pesoInicial,
    /if \(edit\) return [^\n]+\n\s+return quantity > 0 \? quantity : 0;/,
    'el peso empieza con la cantidad escrita, sin depender de si el producto tiene tara'
  );
  assert.ok(!source.includes('useState(sinTaraPorDefecto && quantity > 0'), 'ya no solo sin tara');
});

test('Enter en el número de tara no cobra: solo escoge la tara y pasa al peso', () => {
  assert.ok(source.includes("if (e.key === 'Enter' && e.target === taraInputRef.current) return;"));
});
