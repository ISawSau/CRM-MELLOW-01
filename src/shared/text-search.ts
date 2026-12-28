/**
 * Búsqueda dentro de un libro (D-137): sin mayúsculas ni tildes, y sin que importen los
 * saltos de línea. Recibe el texto en trozos (los nodos de un capítulo o las líneas de una
 * página de PDF) y dice en qué trozo y en qué letra empieza y acaba cada resultado.
 */

/** Letras de contexto a cada lado de un resultado. */
const CONTEXT = 60

export interface TextMatch {
  /** [trozo, letra] donde empieza y donde acaba (sin incluirla). */
  start: [number, number]
  end: [number, number]
  pre: string
  match: string
  post: string
}

/** Una letra sin tilde ni mayúscula; siempre una (si no, se deja como está). */
function foldChar(c: string): string {
  if (c >= 'a' && c <= 'z') return c
  const f = c.normalize('NFD').charAt(0).toLowerCase()
  return f.length === 1 ? f : c
}

const isSpace = (c: string) => /\s/.test(c)
/** Guion opcional de fin de línea y marcas invisibles: no cuentan. */
const isInvisible = (c: string) => {
  const n = c.charCodeAt(0)
  return (
    n === 0xad ||
    (n >= 0x200b && n <= 0x200d) ||
    n === 0xfeff ||
    // Tildes sueltas, que van detrás de su letra.
    (n >= 0x300 && n <= 0x36f) ||
    (n >= 0x1ab0 && n <= 0x1aff) ||
    (n >= 0x20d0 && n <= 0x20ff) ||
    (n >= 0xfe20 && n <= 0xfe2f)
  )
}

export function foldQuery(q: string): string {
  return [...q.trim()]
    .filter((c) => !isInvisible(c))
    .map((c) => (isSpace(c) ? ' ' : foldChar(c)))
    .join('')
    .replace(/ +/g, ' ')
}

export function findText(parts: readonly string[], query: string, limit = 200): TextMatch[] {
  const needle = foldQuery(query)
  if (!needle || limit <= 0) return []
  let hay = ''
  let shown = ''
  // Por cada letra de `hay`, de qué trozo y de qué posición sale.
  const part: number[] = []
  const at: number[] = []
  let out: string[] = []
  let real: string[] = []
  for (let p = 0; p < parts.length; p++) {
    const s = parts[p]!
    for (let i = 0; i < s.length; i++) {
      const c = s[i]!
      if (isInvisible(c)) continue
      const space = isSpace(c)
      // Varios espacios o saltos seguidos cuentan como uno.
      if (space && (out.at(-1) ?? hay.at(-1)) === ' ') continue
      out.push(space ? ' ' : foldChar(c))
      real.push(space ? ' ' : c)
      part.push(p)
      at.push(i)
    }
    if (out.length > 4096 || p === parts.length - 1) {
      hay += out.join('')
      shown += real.join('')
      out = []
      real = []
    }
  }
  const found: TextMatch[] = []
  for (
    let i = hay.indexOf(needle);
    i >= 0 && found.length < limit;
    i = hay.indexOf(needle, i + needle.length)
  ) {
    const last = i + needle.length - 1
    found.push({
      start: [part[i]!, at[i]!],
      end: [part[last]!, at[last]! + 1],
      pre: (i > CONTEXT ? '…' : '') + shown.slice(Math.max(0, i - CONTEXT), i).trimStart(),
      match: shown.slice(i, last + 1),
      post:
        shown.slice(last + 1, last + 1 + CONTEXT).trimEnd() +
        (last + 1 + CONTEXT < shown.length ? '…' : ''),
    })
  }
  return found
}

/**
 * Parte un párrafo en frases para la voz. Los trozos muy largos se cortan por comas o
 * espacios: hay voces que se callan a mitad de un texto largo.
 */
export function speechChunks(text: string, max = 220): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  const out: string[] = []
  for (const s of clean.match(/[^.!?…]+[.!?…]*[»”"')\]]*\s*/g) ?? []) {
    let rest = s.trim()
    while (rest.length > max) {
      const head = rest.slice(0, max)
      const cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': '))
      const n = cut > max / 3 ? cut + 1 : Math.max(head.lastIndexOf(' '), 0) || max
      out.push(rest.slice(0, n).trim())
      rest = rest.slice(n).trim()
    }
    if (rest) out.push(rest)
  }
  return out
}
