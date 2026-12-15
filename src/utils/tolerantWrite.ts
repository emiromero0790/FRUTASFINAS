/** La columna todavía no existe: falta correr el script de /sql. */
export const isMissingColumnError = (error: any): boolean =>
  !!error && (error.code === 'PGRST204' || error.code === '42703');

/** Ejecuta una escritura con columnas nuevas y, si la base de datos todavía no
 *  las tiene, la repite sin ellas para no detener la venta. */
export async function writeWithOptional(
  run: (extra: Record<string, any>) => PromiseLike<any>,
  optional: Record<string, any>
): Promise<{ data: any; error: any }> {
  const first = await run(optional);
  if (!isMissingColumnError(first?.error)) return first;
  console.warn('Faltan columnas en la base de datos; se guarda sin ellas:', Object.keys(optional).join(', '));
  return run({});
}
