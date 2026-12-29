import type { BookSection } from './reader-messages'

/** Buscar en todos los libros a la vez (D-147). */

export interface LibraryHit {
  /** Capítulo (o página del PDF). */
  section: number
  label: string | null
  /** Qué resultado es dentro de esa parte (0, 1…): con eso el lector va al sitio exacto. */
  nth: number
  pre: string
  match: string
  post: string
}

export interface LibraryResult {
  recordId: string
  title: string
  author: string | null
  pdf: boolean
  hits: LibraryHit[]
  /** Cuántos hay en el libro (se enseñan los primeros). */
  total: number
}

const CONTEXT = 70
export const HITS_PER_BOOK = 20

const FOLD: [RegExp, string][] = [
  [/[àáâãäåā]/g, 'a'],
  [/[èéêëē]/g, 'e'],
  [/[ìíîïī]/g, 'i'],
  [/[òóôõöō]/g, 'o'],
  [/[ùúûüū]/g, 'u'],
  [/ñ/g, 'n'],
  [/ç/g, 'c'],
  [/[’‘]/g, "'"],
  [/[“”«»]/g, '"'],
]

/**
 * Deja el texto listo para guardar: con las letras acentuadas en una sola pieza, sin guiones
 * invisibles y con un espacio donde haya varios. Así buscar es comparar letra a letra.
 */
export function tidyText(s: string): string {
  // Componer tildes es lento en el móvil (sin ICU) y casi ningún libro lo necesita.
  return (/[\u0300-\u036f]/.test(s) ? s.normalize('NFC') : s)
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Palabras de un texto ya limpio: lo que hay entre espacios, si lleva alguna letra o cifra. */
export function countWords(s: string): number {
  let n = 0
  for (const w of s.split(' ')) if (/[0-9A-Za-z\u00c0-\u1fff\u2c00-\ud7ff]/.test(w)) n++
  return n
}

/** Sin mayúsculas ni tildes, y con las mismas letras en los mismos sitios. */
function fold(s: string): string {
  let low = s.toLowerCase()
  // Alguna letra rara cambia de largo al pasarla a minúsculas: esa se queda como está.
  if (low.length !== s.length)
    low = [...s].map((c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join('')
  for (const [re, c] of FOLD) low = low.replace(re, c)
  return low
}

export function searchSections(
  sections: readonly BookSection[],
  query: string,
): { hits: LibraryHit[]; total: number } {
  const needle = fold(tidyText(query))
  const hits: LibraryHit[] = []
  let total = 0
  if (needle.length < 2) return { hits, total }
  for (const [section, label, text] of sections) {
    const hay = fold(text)
    let nth = 0
    for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) {
      if (hits.length < HITS_PER_BOOK) {
        const end = i + needle.length
        hits.push({
          section,
          label,
          nth,
          pre: (i > CONTEXT ? '…' : '') + text.slice(Math.max(0, i - CONTEXT), i),
          match: text.slice(i, end),
          post: text.slice(end, end + CONTEXT) + (end + CONTEXT < text.length ? '…' : ''),
        })
      }
      nth++
      total++
    }
  }
  return { hits, total }
}
