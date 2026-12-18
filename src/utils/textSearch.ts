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
  const words = searchWords(query);
  if (words.length === 0) return true;
  return containsAllWords(normalizeSearchText((Array.isArray(texts) ? texts : [texts]).join(' ')), words);
}

/** Palabras de una búsqueda, ya normalizadas: "Man  GOL" → ["man", "gol"]. */
export function searchWords(query: string | null | undefined): string[] {
  return normalizeSearchText(query).split(' ').filter(Boolean);
}

/** true si el texto (ya normalizado con normalizeSearchText) contiene cada palabra.
 *  Para listas grandes: el texto de cada registro se normaliza una sola vez. */
export function containsAllWords(normalizedText: string, words: string[]): boolean {
  return words.every(word => normalizedText.includes(word));
}
