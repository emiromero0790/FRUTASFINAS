/** Enter en un campo de monto del modal de pago: cobra la venta sin usar el
 *  mouse, pero solo cuando lo capturado (un solo método o mixto) ya cubre lo
 *  que falta por pagar, igual que cuando se habilita el botón "Confirmar Pago". */
export interface EnterToChargeInput {
  key: string;
  /** El teclado está escribiendo un carácter compuesto (acentos, etc.). */
  isComposing?: boolean;
  /** La tecla se quedó presionada: no se cobra dos veces. */
  repeat?: boolean;
  /** Lo capturado ya es igual o mayor a lo que falta por pagar. */
  paymentComplete: boolean;
  /** Ya hay un cobro en curso. */
  isProcessingPayment: boolean;
  /** Hay otra ventana encima (autorización de crédito, stock o permisos). */
  otherModalOpen?: boolean;
}

export function shouldChargeOnEnter(input: EnterToChargeInput): boolean {
  return (
    input.key === 'Enter' &&
    !input.isComposing &&
    !input.repeat &&
    input.paymentComplete &&
    !input.isProcessingPayment &&
    !input.otherModalOpen
  );
}

/** Mismo criterio que el botón "Confirmar Pago" (tolerancia de 1 centavo). */
export function paymentCoversAmount(entered: number, amountDue: number): boolean {
  return entered >= amountDue - 0.01;
}
