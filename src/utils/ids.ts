import { v4 as uuidv4 } from 'uuid';

/** Identificador único generado en el equipo. Al usarlo como id del registro,
 *  la base de datos rechaza el segundo intento de una misma operación. */
export const newId = (): string => uuidv4();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** Folio visible de una venta: los últimos 6 caracteres de su identificador.
 *  Es el mismo en el ticket, Mis Pedidos, Remisiones y el ERP. */
export const saleFolio = (id: string | null | undefined): string => (id || '').slice(-6).toUpperCase();
