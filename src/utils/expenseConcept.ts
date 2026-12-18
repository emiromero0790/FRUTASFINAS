/** Concepto de un gasto de caja con la persona que lo hizo: "ALMUERZOS" y
 *  "Emiliano" → "ALMUERZOS-EMILIANO". Sin persona queda solo el concepto. */
export function expenseConceptWithPerson(concept: string, person: string | null | undefined): string {
  const name = String(person ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  return name ? `${concept}-${name}` : concept;
}
