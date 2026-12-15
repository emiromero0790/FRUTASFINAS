/**
 * Formats a date string or Date object to the Mexico City locale (es-MX),
 * correctly handling date-only strings (YYYY-MM-DD) which JavaScript
 * would otherwise parse as UTC midnight — causing an off-by-one day error
 * for users in UTC-6 (America/Mexico_City).
 */
export const formatDateMX = (dateInput: string | Date | null | undefined): string => {
  if (!dateInput) return '—';

  let date: Date;
  if (typeof dateInput === 'string') {
    // Date-only strings (e.g. "2026-05-01") are parsed by JS as UTC midnight.
    // In UTC-6 this renders as Apr 30. Fix by constructing with local components.
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
      const [y, m, d] = dateInput.split('-').map(Number);
      date = new Date(y, m - 1, d, 12, 0, 0);
    } else {
      date = new Date(dateInput);
    }
  } else {
    date = dateInput;
  }

  return date.toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City' });
};

export const getMexicoCityDate = (): Date => {
  const now = new Date();
  const mexicoTime = new Date(now.toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
  return mexicoTime;
};

export const getMexicoCityDateString = (): string => {
  const mexicoDate = getMexicoCityDate();
  const year = mexicoDate.getFullYear();
  const month = String(mexicoDate.getMonth() + 1).padStart(2, '0');
  const day = String(mexicoDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** Día local (YYYY-MM-DD) de un Date. No usar toISOString() para esto: da el
 *  día en hora UTC y después de las 6 pm de México regresa el día siguiente. */
export const toDateString = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Día en hora de México (YYYY-MM-DD) de una fecha guardada en UTC. */
export const toMexicoDateString = (value: string | Date): string =>
  new Date(value).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

export const getMexicoCityISOString = (): string => {
  const mexicoDate = getMexicoCityDate();
  return mexicoDate.toISOString();
};

export const isSameDayMexico = (date1: Date | string, date2: Date | string): boolean => {
  const d1 = typeof date1 === 'string' ? new Date(date1) : date1;
  const d2 = typeof date2 === 'string' ? new Date(date2) : date2;
  
  const d1Mexico = new Date(d1.toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
  const d2Mexico = new Date(d2.toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
  
  return d1Mexico.getFullYear() === d2Mexico.getFullYear() &&
         d1Mexico.getMonth() === d2Mexico.getMonth() &&
         d1Mexico.getDate() === d2Mexico.getDate();
};

export const getStartOfDayMexico = (): Date => {
  const mexicoDate = getMexicoCityDate();
  mexicoDate.setHours(0, 0, 0, 0);
  return mexicoDate;
};

export const getEndOfDayMexico = (): Date => {
  const mexicoDate = getMexicoCityDate();
  mexicoDate.setHours(23, 59, 59, 999);
  return mexicoDate;
};
