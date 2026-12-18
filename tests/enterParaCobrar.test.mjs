// Pruebas: en el modal de pago, Enter cobra la venta sin usar el mouse cuando
// lo capturado (un solo método o mixto) ya es igual o mayor a lo que falta por
// pagar (18 dic 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(await read('src/utils/enterToCharge.ts'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { shouldChargeOnEnter, paymentCoversAmount } =
  await import(`data:text/javascript,${encodeURIComponent(outputText).replace(/'/g, '%27')}`);

const paymentModal = await read('src/components/POS/POSPaymentModal.tsx');

const listo = { key: 'Enter', paymentComplete: true, isProcessingPayment: false };

test('monto igual o mayor: un solo método o mixto', () => {
  // Total $1,000: efectivo exacto, efectivo de más (cambio) y mixto.
  assert.equal(paymentCoversAmount(1000, 1000), true);
  assert.equal(paymentCoversAmount(1200, 1000), true);
  assert.equal(paymentCoversAmount(600 + 400, 1000), true);
  assert.equal(paymentCoversAmount(500 + 300 + 199.995, 1000), true, 'tolerancia de un centavo');
  // Falta dinero: no cobra.
  assert.equal(paymentCoversAmount(999.5, 1000), false);
  assert.equal(paymentCoversAmount(0, 1000), false);
});

test('Enter cobra solo cuando ya está completo', () => {
  assert.equal(shouldChargeOnEnter(listo), true);
  assert.equal(shouldChargeOnEnter({ ...listo, paymentComplete: false }), false, 'falta dinero');
  assert.equal(shouldChargeOnEnter({ ...listo, key: 'a' }), false, 'otra tecla');
  assert.equal(shouldChargeOnEnter({ ...listo, isProcessingPayment: true }), false, 'cobro en curso');
  assert.equal(shouldChargeOnEnter({ ...listo, repeat: true }), false, 'tecla sostenida');
  assert.equal(shouldChargeOnEnter({ ...listo, isComposing: true }), false, 'escribiendo acento');
  assert.equal(shouldChargeOnEnter({ ...listo, otherModalOpen: true }), false, 'otra ventana encima');
});

test('el modal usa el mismo criterio que el botón Confirmar Pago', () => {
  assert.match(paymentModal, /const paymentComplete = paymentCoversAmount\(totalUnifiedPaymentsForValidation, actualAmountToPay\);/);
  assert.match(paymentModal, /disabled=\{\s*isProcessingPayment \|\|\s*!paymentComplete\s*\}/);
  const from = paymentModal.indexOf('const handleAmountKeyDown = ');
  const to = paymentModal.indexOf('const handleConfirm = ', from);
  assert.ok(from >= 0 && to > from, 'handleAmountKeyDown existe antes de handleConfirm');
  const handler = paymentModal.slice(from, to);
  assert.match(handler, /shouldChargeOnEnter\(\{/);
  assert.match(handler, /paymentComplete,/);
  assert.match(handler, /isProcessingPayment,/);
  assert.match(handler, /showCreditAuthModal \|\| showStockValidation \|\| showPermissionModal/);
  assert.match(handler, /handleConfirm\(\);/, 'cobra igual que el botón');
});

test('Enter funciona en efectivo, tarjeta, transferencia, cheque y la casilla de crédito', () => {
  for (const field of ['efectivo', 'tarjeta', 'transferencia', 'cheque']) {
    assert.match(
      paymentModal,
      new RegExp(`value=\\{unifiedPayments\\.${field} \\|\\| ''\\}\\s*onKeyDown=\\{handleAmountKeyDown\\}`),
      field
    );
  }
  assert.match(paymentModal, /checked=\{unifiedPayments\.credito > 0\}\s*onKeyDown=\{handleAmountKeyDown\}/);
});
