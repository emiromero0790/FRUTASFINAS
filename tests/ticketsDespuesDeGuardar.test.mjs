// Pruebas: tickets impresos sin venta registrada (18 dic 2026).
//  - Los tickets se imprimen solo cuando la venta ya quedó guardada.
//  - No se pide dos veces la contraseña de administrador por crédito excedido.
//  - Las notas recuperadas al recargar (Ctrl+Shift+R) se vuelven a apartar y no
//    muestran el aviso rojo "No se puede confirmar el bloqueo de este pedido".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const paymentModal = await read('src/components/POS/POSPaymentModal.tsx');
const layout = await read('src/components/POS/POSLayout.tsx');
const tabs = await read('src/hooks/usePOSTabs.ts');

/** Cuerpo de la función `name` (de su declaración a la siguiente función del mismo nivel). */
function functionBody(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `no se encontró ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.ok(to > from, `no se encontró ${end} después de ${start}`);
  return source.slice(from, to);
}

test('cobro: los tickets se imprimen después de guardar la venta', () => {
  const processPayment = functionBody(paymentModal, 'const processPayment = async', 'const generateAndDownloadTicket = ');
  const confirmAt = processPayment.indexOf('const charged = await onConfirm(paymentData);');
  const printAt = processPayment.indexOf('printTicketDownloads(ticketDownloads);');
  assert.ok(confirmAt >= 0, 'processPayment espera a onConfirm');
  assert.ok(printAt > confirmAt, 'los tickets se imprimen después de onConfirm');
  // Solo se imprime si la venta quedó cobrada.
  const chargedBlock = processPayment.slice(processPayment.indexOf('if (charged === true) {'));
  assert.ok(chargedBlock.indexOf('printTicketDownloads(ticketDownloads);') < chargedBlock.indexOf('}'),
    'la impresión está dentro de if (charged === true)');
});

test('cobro: ningún ticket se descarga antes de tiempo', () => {
  // La única descarga es la de downloadTicketFile; los generadores solo arman la lista.
  const clicks = paymentModal.split('a.click()').length - 1;
  assert.equal(clicks, 1, 'solo hay una descarga de archivo en la ventana de cobro');
  const downloader = functionBody(paymentModal, 'function downloadTicketFile(', 'function printTicketDownloads(');
  assert.ok(downloader.includes('a.click()'), 'la descarga está en downloadTicketFile');

  const single = functionBody(paymentModal, 'const generateAndDownloadTicket = ', 'const generateCreditTickets = ');
  assert.ok(single.includes('downloads.push('), 'el ticket normal se agrega a la lista');
  const credit = functionBody(paymentModal, 'const generateCreditTickets = ', 'const handleCreditAuth = ');
  assert.equal(credit.split('downloads.push(').length - 1, 2, 'crédito: copia del cliente y copia de caja');
  assert.ok(credit.includes('delayMs: 2000'), 'la copia de caja sale 2 segundos después');
});

test('crédito excedido: la contraseña se pide una sola vez, en la ventana de cobro', () => {
  const onConfirm = functionBody(layout, 'onConfirm={(paymentData) => {', 'return handlePayOrder(paymentData);');
  assert.ok(!onConfirm.includes('setShowCreditAuthModal(true)'), 'POSLayout ya no abre otra autorización');
  assert.ok(!onConfirm.includes('credit_limit'), 'POSLayout ya no revisa el límite otra vez');
  // La ventana de cobro sí revisa el límite y pide contraseña.
  assert.ok(paymentModal.includes("setCreditAuthReason('exceeded');"));
  const auth = functionBody(paymentModal, 'const handleCreditAuth = () => {', '};');
  assert.ok(auth.includes('processPayment()'), 'con la contraseña correcta se cobra');
});

test('notas recuperadas al recargar se vuelven a apartar', () => {
  assert.ok(tabs.includes('relockAfterReload?: boolean;'));
  assert.ok(tabs.includes("relockAfterReload: !t.order.id.startsWith('temp-')"),
    'al recargar se marcan las notas guardadas');
  const renew = functionBody(tabs, 'const renew = async () => {', 'const interval = setInterval(');
  assert.ok(renew.includes('(await createLock(tab.order.id)).acquired'), 'se aparta de nuevo con createLock');
  assert.ok(renew.includes('await extendLock(tab.order.id)'), 'las demás solo se renuevan');
  assert.ok(renew.includes('relockAfterReload: false'), 'se aparta una sola vez');
  assert.ok(renew.includes('isLocked: t.isLocked || !retained'), 'si otra caja la tiene, se pausa como antes');
  assert.ok(tabs.includes('const firstRenew = setTimeout(() => void renew(), 3000);'));
  assert.ok(tabs.includes('clearTimeout(firstRenew);'));
  assert.ok(tabs.includes('}, [extendLock, createLock]);'));
});
