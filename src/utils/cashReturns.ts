// Devoluciones en efectivo en el historial de "Vales por Devolución".
//
// Una devolución en efectivo no crea un vale: se guarda como movimiento de caja
// con cargo "DEVOLUCION EFECTIVO: <cliente> - <productos>" y descripción
// "Devolución en efectivo. Venta: <folio>. [Abono: $X.] Productos: <productos>".
// Aquí se convierte ese movimiento en un renglón del historial.

export const CASH_RETURN_PREFIX = 'DEVOLUCION EFECTIVO:';

export interface CashReturnMovement {
  id: string;
  cargo?: string | null;
  descripcion?: string | null;
  monto?: number | string | null;
  fecha?: string | null;
  created_at?: string | null;
  usuario?: string | null;
}

export interface CashReturnRow {
  id: string;
  folio_vale: string;
  folio_remision: string;
  fecha_expedicion: string;
  cliente: string;
  /** Total devuelto: lo entregado en efectivo más lo que se abonó a la deuda. */
  importe: number;
  disponible: number;
  estatus: 'EFECTIVO';
  tipo: string;
  factura: string;
  descripcion_devolucion: string;
  /** Efectivo entregado al cliente. */
  efectivo: number;
  /** Parte que bajó la deuda de una venta a crédito. */
  abono: number;
  created_at?: string;
  esEfectivo: true;
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export function isCashReturnMovement(movement: Pick<CashReturnMovement, 'cargo'>): boolean {
  return String(movement.cargo || '').toUpperCase().startsWith(CASH_RETURN_PREFIX);
}

/** Convierte el movimiento de caja de una devolución en efectivo en un renglón del historial. */
export function cashReturnRow(movement: CashReturnMovement): CashReturnRow {
  const cargo = String(movement.cargo || '');
  const descripcion = String(movement.descripcion || '');
  const productos = (descripcion.match(/Productos:\s*([\s\S]*)$/)?.[1] || '').trim();
  let cliente = cargo.slice(CASH_RETURN_PREFIX.length).trim();
  if (productos && cliente.endsWith(` - ${productos}`)) {
    cliente = cliente.slice(0, -(` - ${productos}`.length)).trim();
  } else if (cliente.includes(' - ')) {
    cliente = cliente.slice(0, cliente.lastIndexOf(' - ')).trim();
  }
  const efectivo = round2(Number(movement.monto) || 0);
  const abono = round2(parseFloat(descripcion.match(/Abono: \$([\d,.]+)/)?.[1]?.replace(/,/g, '') || '0'));
  return {
    id: `efectivo-${movement.id}`,
    folio_vale: 'EFECTIVO',
    folio_remision: descripcion.match(/Venta:\s*([0-9A-Fa-f]+)/)?.[1]?.toUpperCase() || 'N/A',
    fecha_expedicion: movement.fecha || (movement.created_at || '').slice(0, 10),
    cliente: cliente || 'Sin cliente',
    importe: round2(efectivo + abono),
    disponible: 0,
    estatus: 'EFECTIVO',
    tipo: abono > 0 ? 'Efectivo + abono' : 'Efectivo',
    factura: '',
    descripcion_devolucion: productos,
    efectivo,
    abono,
    created_at: movement.created_at || undefined,
    esEfectivo: true
  };
}
