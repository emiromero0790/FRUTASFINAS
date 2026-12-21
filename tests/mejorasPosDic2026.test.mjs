// Pruebas: mejoras del punto de venta pedidas el 18 dic 2026.
//  1. Buscador y cantidad propios de cada nota.
//  2. Buscador de clientes que encuentra "jos torres" → JOSÉ TORRES.
//  3. Aviso "El cliente tiene un precio asignado diferente" al cambiar de cliente.
//  4. Historial de ventas a crédito liquidadas en Abonar a Crédito.
//  5. Reimprimir el ticket de un vale por devolución.
//  6. Persona en los gastos de caja: "ALMUERZOS-EMILIANO".
//  7. Sin recuadro CRÉDITO para Cliente General.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

/** Carga un archivo .ts de src/utils; `deps` reemplaza sus imports relativos. */
async function loadTs(path, deps = {}) {
  let { outputText } = ts.transpileModule(await read(path), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
  });
  for (const [from, url] of Object.entries(deps)) {
    outputText = outputText.replaceAll(`'${from}'`, `'${url}'`).replaceAll(`"${from}"`, `"${url}"`);
  }
  // Las comillas también se codifican: la dirección puede ir dentro de un import '...'.
  const url = `data:text/javascript,${encodeURIComponent(outputText).replace(/'/g, '%27')}`;
  return { module: await import(url), url };
}

const { module: textSearch, url: textSearchUrl } = await loadTs('src/utils/textSearch.ts');
const { matchesSearchWords, normalizeSearchText } = textSearch;
const { clientChangeAltersPrices } = (await loadTs('src/utils/priceLevel.ts')).module;
const { expenseConceptWithPerson } = (await loadTs('src/utils/expenseConcept.ts')).module;
const { url: moneyUrl } = await loadTs('src/utils/money.ts');
const { valeReprintLines, valeTicketLineText } = (await loadTs('src/utils/valeTicket.ts', { './money': moneyUrl })).module;
const creditHistory = (await loadTs('src/utils/creditHistory.ts', { './textSearch': textSearchUrl })).module;

test('buscador de clientes: palabras incompletas, en otro orden y sin acentos', () => {
  assert.equal(normalizeSearchText('  José   PEÑA '), 'jose pena');
  assert.ok(matchesSearchWords('JOSÉ TORRES', 'jos torres'));
  assert.ok(matchesSearchWords('JOSE TORRES', 'torres jos'));
  assert.ok(matchesSearchWords('JOSÉ TORRES', 'JOSE'));
  assert.ok(matchesSearchWords('MARÍA PEÑA', 'maria pena'));
  assert.ok(!matchesSearchWords('JOSE TORRES', 'jos lopez'));
  assert.ok(matchesSearchWords('JOSE TORRES', '   '), 'sin texto se ven todos');
  // Nombre o RFC.
  assert.ok(matchesSearchWords(['JOSE TORRES', 'TOJO800101AAA'], 'tojo800'));
  assert.ok(matchesSearchWords(['JOSE TORRES', null], 'torres'));
});

test('los buscadores de clientes del POS usan la búsqueda por palabras', async () => {
  const files = {
    'src/components/POS/POSOrderPanel.tsx': 'matchesSearchWords([c.name, c.rfc], searchClient)',
    'src/components/POS/POSCreditPaymentsModal.tsx': 'matchesSearchWords(client.client_name, searchTerm)',
    'src/components/POS/POSClientesCreditoModal.tsx': 'matchesSearchWords(c.nombre, searchTerm)',
    'src/components/POS/POSAdvancesModal.tsx': 'matchesSearchWords(client.name, clientSearchTerm)',
    'src/components/POS/POSValesModal.tsx': 'matchesSearchWords(vale.cliente, searchTerm)'
  };
  for (const [file, call] of Object.entries(files)) {
    assert.ok((await read(file)).includes(call), file);
  }
});

test('cada nota guarda su propio buscador de productos y cantidad', async () => {
  const layout = await read('src/components/POS/POSLayout.tsx');
  assert.ok(layout.includes('productInputByTab.current[previousTabId] = { searchTerm, quantity };'));
  assert.ok(layout.includes("setSearchTerm(saved?.searchTerm ?? '');"));
  assert.ok(layout.includes('setQuantity(saved?.quantity ?? 1);'));
  assert.ok(layout.includes('tabSignal={tabInputSignal}'));
  const panel = await read('src/components/POS/POSProductPanel.tsx');
  assert.ok(panel.includes('}, [tabSignal]);'), 'el campo de cantidad muestra la de la nota');
});

test('cambiar de cliente pregunta solo si cambia algún precio', () => {
  const products = [
    { id: 'mango', prices: { price1: 30, price2: 28, price3: 28, price4: 25, price5: 20 } },
    { id: 'uva', prices: { price1: 50, price2: 45, price3: 40, price4: 40, price5: 35 } }
  ];
  const items = [
    { product_id: 'mango', unit_price: 30 },
    { product_id: 'uva', unit_price: 50 }
  ];
  assert.equal(clientChangeAltersPrices(items, products, 1), false, 'mismos precios: no pregunta');
  assert.equal(clientChangeAltersPrices(items, products, 2), true);
  assert.equal(clientChangeAltersPrices([], products, 5), false, 'nota vacía: no pregunta');
  // Un precio editado a mano también cuenta como diferente.
  assert.equal(clientChangeAltersPrices([{ product_id: 'mango', unit_price: 29 }], products, 1), true);
  // Producto que ya no está en el catálogo: se queda con su precio.
  assert.equal(clientChangeAltersPrices([{ product_id: 'otro', unit_price: 10 }], products, 3), false);
});

test('el aviso de cambio de cliente dice el texto pedido con Sí y No', async () => {
  const panel = await read('src/components/POS/POSOrderPanel.tsx');
  assert.ok(panel.includes('El cliente tiene un precio asignado diferente, ¿recalcular pedido actual?'));
  assert.match(panel, /applyClientChange\(pendingClientChange, 'keep'\)}[^<]*>\s*No\s*<\/button>/);
  assert.match(panel, /applyClientChange\(pendingClientChange, 'recalculate'\)}[^<]*>\s*Sí\s*<\/button>/);
  // Sí a la izquierda: va antes que No.
  assert.ok(
    panel.indexOf("applyClientChange(pendingClientChange, 'recalculate')}")
      < panel.indexOf("applyClientChange(pendingClientChange, 'keep')}"),
    'el botón Sí va primero'
  );
  assert.ok(panel.includes('clientChangeAltersPrices(order.items, products, targetPriceLevel)'));
});

test('historial: qué pagos cuentan como abono a una venta a crédito', () => {
  const { isCreditSettlementPayment } = creditHistory;
  assert.ok(isCreditSettlementPayment({ reference: 'ABN-1A2B3C', payment_method: 'cash' }));
  assert.ok(isCreditSettlementPayment({ reference: 'ABN-1A2B3C', payment_method: 'anticipo' }));
  assert.ok(isCreditSettlementPayment({ reference: 'DEV-99', payment_method: 'devolucion' }));
  assert.ok(isCreditSettlementPayment({ reference: 'VAL-1234', payment_method: 'vale' }));
  // Venta normal cobrada en caja o pagada con vales en el punto de venta.
  assert.ok(!isCreditSettlementPayment({ reference: 'PAY-123456', payment_method: 'cash' }));
  assert.ok(!isCreditSettlementPayment({ reference: 'VAL-1234', payment_method: 'vales' }));
  assert.ok(!isCreditSettlementPayment({ reference: null, payment_method: 'transfer' }));
  // El filtro de la consulta pide lo mismo.
  assert.equal(
    creditHistory.CREDIT_SETTLEMENT_PAYMENTS_FILTER,
    'reference.like.ABN-*,reference.like.DEV-*,payment_method.in.(devolucion,vale)'
  );
});

test('historial: filtro Liquidadas / Pendientes / Todas y búsqueda por cliente o folio', () => {
  const { filterCreditHistory, lastPaymentAt, paymentMethodLabel } = creditHistory;
  const rows = [
    { id: 'aaaa-000001', client_name: 'JOSÉ TORRES', date: '2026-12-01', created_at: '2026-12-01T10:00:00Z', total: 100, amount_paid: 100, balance: 0, state: 'liquidada', payments: [] },
    { id: 'aaaa-000002', client_name: 'JOSE TORRES', date: '2026-12-10', created_at: '2026-12-10T10:00:00Z', total: 50, amount_paid: 0, balance: 50, state: 'pendiente', payments: [] },
    { id: 'aaaa-0000ab', client_name: 'MARIA LOPEZ', date: '2026-12-05', created_at: '2026-12-05T10:00:00Z', total: 80, amount_paid: 20, balance: 60, state: 'parcial', payments: [] }
  ];
  assert.deepEqual(filterCreditHistory(rows, 'liquidadas', '').map(r => r.id), ['aaaa-000001']);
  assert.deepEqual(filterCreditHistory(rows, 'pendientes', '').map(r => r.id), ['aaaa-000002', 'aaaa-0000ab']);
  // Todas, de la más reciente a la más antigua.
  assert.deepEqual(filterCreditHistory(rows, 'todas', '').map(r => r.id), ['aaaa-000002', 'aaaa-0000ab', 'aaaa-000001']);
  // Un cliente: sus liquidadas y pendientes.
  assert.deepEqual(filterCreditHistory(rows, 'todas', 'jos torres').map(r => r.id), ['aaaa-000002', 'aaaa-000001']);
  // Por folio (los últimos caracteres, con o sin #).
  assert.deepEqual(filterCreditHistory(rows, 'todas', '#0000AB').map(r => r.id), ['aaaa-0000ab']);

  assert.equal(lastPaymentAt([
    { amount: 10, created_at: '2026-12-02T10:00:00Z' },
    { amount: 10, created_at: '2026-12-09T18:30:00Z' },
    { amount: 10, date: '2026-12-05' }
  ]), '2026-12-09T18:30:00Z');
  assert.equal(lastPaymentAt([]), null);
  assert.equal(paymentMethodLabel('cash'), 'Efectivo');
  assert.equal(paymentMethodLabel('devolucion'), 'Devolución');
});

test('Abonar a Crédito tiene la pestaña Historial', async () => {
  const modal = await read('src/components/POS/POSCreditPaymentsModal.tsx');
  assert.ok(modal.includes('.or(CREDIT_SETTLEMENT_PAYMENTS_FILTER)'));
  assert.ok(modal.includes(".eq('status', 'paid')"));
  assert.ok(modal.includes('Historial (liquidadas y pendientes)'));
  assert.ok(modal.includes("{listTab === 'historial' && ("));
});

test('reimpresión del vale: productos guardados con el precio de la venta origen', () => {
  const productos = [
    { product_id: 'mango', product_name: 'MANGO', quantity: 2 },
    { product_id: 'uva', product_name: 'UVA', quantity: 1 },
    { product_id: 'pina', product_name: 'PIÑA', quantity: 0 }
  ];
  const saleItems = [
    { product_id: 'mango', price: 35 },
    { product_id: 'uva', price: 40 },
    { product_id: 'uva', price: 42 }
  ];
  const lines = valeReprintLines(productos, saleItems);
  assert.deepEqual(lines, [
    { quantity: 2, product_name: 'MANGO', price: 35 },
    // Dos precios distintos en la venta: no se adivina.
    { quantity: 1, product_name: 'UVA', price: undefined }
  ]);
  assert.equal(valeTicketLineText(lines[0]), '  2 x MANGO @ $35.00 = $70.00');
  assert.equal(valeTicketLineText(lines[1]), '  1 x UVA');
  // Sin venta origen se imprime sin precios.
  assert.deepEqual(valeReprintLines(productos, null).map(l => l.price), [undefined, undefined]);
  assert.deepEqual(valeReprintLines(null, saleItems), []);
});

test('cada vale tiene botón de impresora para reimprimir', async () => {
  const modal = await read('src/components/POS/POSValesModal.tsx');
  assert.ok(modal.includes('onClick={() => handleReprintVale(vale)}'));
  assert.ok(modal.includes('<Printer size={15} />'));
  assert.ok(modal.includes('*** REIMPRESION - NO ES EL TICKET ORIGINAL ***'));
  assert.ok(modal.includes('Reimpresion_vale_devolucion_'));
});

test('gasto con persona: ALMUERZOS-EMILIANO', async () => {
  assert.equal(expenseConceptWithPerson('ALMUERZOS', 'Emiliano'), 'ALMUERZOS-EMILIANO');
  assert.equal(expenseConceptWithPerson('ALMUERZOS', '  juan   pérez '), 'ALMUERZOS-JUAN PÉREZ');
  assert.equal(expenseConceptWithPerson('ALMUERZOS', ''), 'ALMUERZOS', 'la persona es opcional');
  assert.equal(expenseConceptWithPerson('ALMUERZOS', null), 'ALMUERZOS');
  const modal = await read('src/components/POS/POSCashMovementsModal.tsx');
  assert.ok(modal.includes('cargoFinal = expenseConceptWithPerson(newMovement.categoria_gasto, newMovement.persona_gasto);'));
  // En el Registro de Gastos del ERP la categoría sigue siendo solo el concepto.
  assert.ok(modal.includes("? (newMovement.categoria_gasto || 'Gasto de Caja')"));
});

test('Cliente General no ve el recuadro CRÉDITO al cobrar', async () => {
  const modal = await read('src/components/POS/POSPaymentModal.tsx');
  assert.ok(modal.includes("const isGeneralClientSale = !order.client_id || order.client_id === 'general'"));
  assert.ok(modal.includes("|| client?.id === 'general' || client?.name === 'Cliente General';"));
  const box = modal.indexOf('{!isGeneralClientSale && (');
  const label = modal.indexOf('>CRÉDITO</span>');
  assert.ok(box > 0 && label > box, 'el recuadro CRÉDITO está dentro de la condición');
  assert.ok(modal.slice(box, label).split('\n').length < 30, 'la condición envuelve ese recuadro');
});
