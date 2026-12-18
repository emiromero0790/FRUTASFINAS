/** Texto para comparar en búsquedas: sin acentos, en minúsculas y con un solo
 *  espacio entre palabras. "  José  Peña " → "jose pena". */
export function normalizeSearchText(text: string | null | undefined): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** true si cada palabra buscada aparece en alguno de los textos, aunque esté
 *  incompleta, en otro orden o sin acentos: "jos torres" encuentra "JOSÉ TORRES".
 *  Sin palabras buscadas, todo coincide. */
export function matchesSearchWords(
  texts: string | null | undefined | Array<string | null | undefined>,
  query: string | null | undefined
): boolean {
  const words = normalizeSearchText(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const target = normalizeSearchText((Array.isArray(texts) ? texts : [texts]).join(' '));
  return words.every(word => target.includes(word));
}
