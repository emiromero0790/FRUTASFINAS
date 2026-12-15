/** Lo que una venta usó de un anticipo, ya restado lo que se le devolvió antes.
 *  El anticipo guarda sus usos en la descripción como |USO:folio:fecha:monto y las
 *  devoluciones como |USO:REV-folio:fecha:-monto. */
export function advanceNetUse(description: string, folio: string): number {
  const key = folio.toLowerCase();
  let net = 0;
  for (const m of description.matchAll(/\|USO:([^:|]+):[^:|]+:(-?[\d.]+)/g)) {
    const who = m[1].toLowerCase();
    if (who === key || who === `rev-${key}`) net += parseFloat(m[2]) || 0;
  }
  return Math.round(net * 100) / 100;
}
