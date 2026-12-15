const UNITS = ['', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ',
  'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISEIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE',
  'VEINTE', 'VEINTIUNO', 'VEINTIDOS', 'VEINTITRES', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISEIS',
  'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
const TENS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const HUNDREDS = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS',
  'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

const below100 = (n: number): string => {
  if (n < 30) return UNITS[n];
  const unit = n % 10;
  return TENS[Math.floor(n / 10)] + (unit ? ` Y ${UNITS[unit]}` : '');
};

const below1000 = (n: number): string => {
  if (n === 100) return 'CIEN';
  return [HUNDREDS[Math.floor(n / 100)], below100(n % 100)].filter(Boolean).join(' ');
};

// Delante de MIL, MILLONES y PESOS se dice UN y VEINTIUN, no UNO.
const shortenOne = (text: string): string => text.replace(/UNO$/, 'UN');

const integerToWords = (n: number): string => {
  if (n === 0) return 'CERO';
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions) parts.push(millions === 1 ? 'UN MILLON' : `${shortenOne(integerToWords(millions))} MILLONES`);
  if (thousands) parts.push(thousands === 1 ? 'MIL' : `${shortenOne(below1000(thousands))} MIL`);
  if (rest) parts.push(below1000(rest));
  return parts.join(' ');
};

/** 12345.6 → "DOCE MIL TRESCIENTOS CUARENTA Y CINCO PESOS 60/100 M.N." */
export const amountInWords = (amount: number): string => {
  const cents = Math.round(Math.abs(amount) * 100);
  const integer = Math.floor(cents / 100);
  const words = shortenOne(integerToWords(integer));
  const currency = integer === 1 ? 'PESO' : integer >= 1_000_000 && integer % 1_000_000 === 0 ? 'DE PESOS' : 'PESOS';
  return `${words} ${currency} ${String(cents % 100).padStart(2, '0')}/100 M.N.`;
};
