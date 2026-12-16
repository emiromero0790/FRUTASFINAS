// Quién aparece en las listas de Chofer y Vendedor del POS.

export type StaffRole = 'CHOFER' | 'VENDEDOR';

/** Empleados con ese puesto. Mientras nadie tenga el puesto, se muestran todos
 *  (así el POS sigue funcionando antes de asignar puestos en Empleados). */
export function staffForRole<T extends { puesto?: string | null }>(employees: T[], role: StaffRole): T[] {
  const matching = employees.filter(e => (e.puesto || '').trim().toUpperCase() === role);
  return matching.length > 0 ? matching : employees;
}

/** Nombre con que se guarda en el pedido y se imprime en el ticket. */
export function staffName(e: { nombre: string; apellido_paterno: string }): string {
  return `${e.nombre} ${e.apellido_paterno}`;
}
