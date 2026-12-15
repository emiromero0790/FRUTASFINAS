/** Escribe una celda de CSV: respeta el cero, las comas y las comillas. */
export const csvCell = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  const text = String(value).replace(/\r?\n/g, ' ');
  return /[",;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Arma el CSV con marca BOM para que Excel muestre bien los acentos. */
export const toCsv = (rows: unknown[][]): string =>
  '﻿' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');

/** 5949.000000001 → 5949; quita los decimales de sobra sin agregar ceros. */
export const trimNumber = (value: number, decimals = 3): number => {
  const factor = 10 ** decimals;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
};
