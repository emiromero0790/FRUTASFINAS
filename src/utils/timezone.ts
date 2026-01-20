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
