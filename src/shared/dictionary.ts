import { z } from 'zod'

/** Diccionario del lector (D-152): inglés sin conexión y el resto, en internet. */

export interface DictSense {
  definition: string
  example: string | null
  synonyms: string[]
}
export interface DictEntry {
  /** La palabra de la que es la definición: «run» si se ha tocado «ran». */
  word: string
  /** noun, verb… (o lo que diga la fuente). */
  pos: string
  ipa: string | null
  senses: DictSense[]
}
export interface OnlineResult {
  status: 'ok' | 'none' | 'error'
  entries: DictEntry[]
  /** Traducciones al español de una palabra inglesa. */
  translations: string[]
  /** La página de Wiktionary de donde sale. */
  url: string | null
}

export const DICT_LANGS = ['en', 'es'] as const
export type DictLang = (typeof DICT_LANGS)[number]
export const onlineQuerySchema = z.object({
  word: z.string().trim().min(1).max(80),
  lang: z.enum(DICT_LANGS),
})

// --- La palabra que se ha tocado --------------------------------------------------------

// Sin \p{L}: el Node de Android no lo tiene. Incluye tildes sueltas, ligaduras y el guion
// invisible con el que muchos libros marcan por dónde se parte una palabra.
const LETTER =
  /[0-9A-Za-z\u00ad\u00aa\u00b5\u00ba\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u1fff\ufb00-\ufb06]/
const JOINER = /['’‐‑-]/

/** De dónde a dónde va la palabra que hay en la posición `at` (null: no hay ninguna). */
export function wordAt(text: string, at: number): [start: number, end: number] | null {
  const letter = (i: number) => i >= 0 && i < text.length && LETTER.test(text[i]!)
  // Un guion o apóstrofo solo es parte de la palabra entre dos letras.
  const inside = (i: number) =>
    letter(i) || (JOINER.test(text[i] ?? '') && letter(i - 1) && letter(i + 1))
  // El toque puede caer justo detrás de la última letra.
  const from = inside(at) ? at : inside(at - 1) ? at - 1 : -1
  if (from < 0) return null
  let start = from
  let end = from + 1
  while (inside(start - 1)) start--
  while (inside(end)) end++
  return [start, end]
}

/** Como se busca: sin guiones invisibles, con apóstrofo recto y sin nada alrededor. */
export function cleanWord(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/\u00ad/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/[‐‑]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[^0-9A-Za-z\u00c0-\u1fff]+|[^0-9A-Za-z\u00c0-\u1fff]+$/g, '')
}

// --- Inglés sin conexión ------------------------------------------------------------------

/** n nombre, v verbo, a y s adjetivo, r adverbio (los de WordNet). */
const POS: Record<string, string> = {
  n: 'noun',
  v: 'verb',
  a: 'adjective',
  s: 'adjective',
  r: 'adverb',
}
type RawEntry = [
  word: string,
  pos: string,
  ipa: string,
  senses: [definition: string, example?: string, synonyms?: string[]][],
]

/** En qué archivo está una palabra: el último que empieza en ella o antes. */
export function blockOf(index: readonly string[], key: string): number {
  let lo = 0
  let hi = index.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (index[mid]! <= key) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function findInBlock(
  block: string,
  key: string,
): { entries: DictEntry[]; formOf: string[] } | null {
  const mark = `${key}\t`
  const at = block.startsWith(mark) ? 0 : block.indexOf(`\n${mark}`) + 1
  if (at === 0 && !block.startsWith(mark)) return null
  const end = block.indexOf('\n', at)
  const [raw, formOf = []] = JSON.parse(
    block.slice(at + mark.length, end < 0 ? undefined : end),
  ) as [RawEntry[], string[]?]
  return {
    formOf,
    entries: raw.map(([word, pos, ipa, senses]) => ({
      word,
      pos: POS[pos] ?? pos,
      ipa: ipa || null,
      senses: senses.map(([definition, example, synonyms]) => ({
        definition,
        example: example || null,
        synonyms: synonyms ?? [],
      })),
    })),
  }
}

/** De qué palabra puede ser una forma regular, por orden, y qué tiene que ser esa palabra. */
export function baseForms(w: string): { word: string; pos: string[] }[] {
  const out: { word: string; pos: string[] }[] = []
  const add = (word: string, pos: string[]) => {
    if (word.length >= 2) out.push({ word, pos })
  }
  const strip = (n: number) => w.slice(0, -n)
  /** hop|ing, hopp|ing, hop|e|ing: la raíz, sin la letra doble o con una «e». */
  const stem = (s: string, pos: string[]) => {
    const double = /([b-df-hj-np-tv-z])\1$/.test(s)
    // Consonante, vocal y consonante sin doblar (hoping, using): casi siempre falta una «e».
    const silent = /(^|[^aeiou])[aeiouy][b-df-hj-np-tvz]$/.test(s) || /[aeiou][sz]$|[cv]$/.test(s)
    if (silent) add(`${s}e`, pos)
    add(s, pos)
    if (double) add(s.slice(0, -1), pos)
    if (!silent) add(`${s}e`, pos)
  }
  const V = ['verb']
  const NV = ['noun', 'verb']
  const A = ['adjective', 'adverb']
  if (w.endsWith("'s") || w.endsWith("s'")) add(w.endsWith("'s") ? strip(2) : strip(1), ['noun'])
  if (/ies$/.test(w)) add(`${strip(3)}y`, NV)
  if (/[^s]s$/.test(w)) add(strip(1), NV)
  if (/(s|x|z|ch|sh|o)es$/.test(w)) add(strip(2), NV)
  if (/ied$/.test(w)) add(`${strip(3)}y`, V)
  else if (/ed$/.test(w)) stem(strip(2), V)
  if (/ing$/.test(w)) stem(strip(3), V)
  if (/ier$/.test(w)) add(`${strip(3)}y`, A)
  else if (/er$/.test(w)) stem(strip(2), A)
  if (/iest$/.test(w)) add(`${strip(4)}y`, A)
  else if (/est$/.test(w)) stem(strip(3), A)
  return out
}

/** Busca una palabra inglesa; `load` lee un archivo del diccionario. */
export async function lookupOffline(
  word: string,
  index: readonly string[],
  load: (block: number) => Promise<string>,
): Promise<DictEntry[]> {
  const find = async (w: string) => {
    const key = w.toLowerCase()
    return findInBlock(await load(blockOf(index, key)), key)
  }
  const key = word.toLowerCase()
  const own = await find(key)
  const out = [...(own?.entries ?? [])]
  // «Polish» y «polish» van juntas: primero la que está escrita igual.
  out.sort((a, b) => Number(b.word === word) - Number(a.word === word))
  const seen = new Set([key])
  for (const base of own?.formOf ?? []) {
    seen.add(base.toLowerCase())
    out.push(...((await find(base))?.entries ?? []))
  }
  // «agreed» está como adjetivo, pero también es de «agree»: se añade el verbo detrás.
  const onlyVerb = !!own?.entries.length
  if (onlyVerb && (own.entries.some((e) => e.pos === 'verb') || !/(ed|ing)$/.test(key))) return out
  // Las formas regulares (walked, boxes) no vienen en la lista: se deducen.
  for (const { word: w, pos } of baseForms(key)) {
    if (seen.has(w)) continue
    const entries =
      (await find(w))?.entries.filter((e) => (onlyVerb ? e.pos === 'verb' : pos.includes(e.pos))) ??
      []
    if (!entries.length) continue
    out.push(...entries)
    break
  }
  return out
}

// --- En internet: FreeDictionaryAPI.com (datos de Wiktionary, CC BY-SA 4.0) -----------------

interface ApiSense {
  definition: string
  examples?: string[] | undefined
  synonyms?: string[] | undefined
  translations?: { language: { code: string }; word: string }[] | undefined
  subsenses?: ApiSense[] | undefined
}
const apiSense: z.ZodType<ApiSense> = z.lazy(() =>
  z.object({
    definition: z.string(),
    examples: z.array(z.string()).optional(),
    synonyms: z.array(z.string()).optional(),
    translations: z
      .array(z.object({ language: z.object({ code: z.string() }), word: z.string() }))
      .optional(),
    subsenses: z.array(apiSense).optional(),
  }),
)
const apiSchema = z.object({
  word: z.string(),
  entries: z.array(
    z.object({
      partOfSpeech: z.string(),
      pronunciations: z.array(z.object({ type: z.string(), text: z.string() })).optional(),
      senses: z.array(apiSense),
    }),
  ),
  source: z.object({ url: z.string() }),
})

const MAX_ONLINE_SENSES = 8
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

export function parseOnline(json: unknown): OnlineResult {
  const r = apiSchema.parse(json)
  const translations = new Set<string>()
  const entries = r.entries.flatMap((e): DictEntry[] => {
    const senses = e.senses.filter((s) => s.definition.trim())
    for (const s of senses)
      for (const t of s.translations ?? [])
        if (t.language.code === 'es') translations.add(clip(t.word, 60))
    if (!senses.length) return []
    return [
      {
        word: r.word,
        pos: clip(e.partOfSpeech, 40),
        ipa: e.pronunciations?.find((p) => p.type === 'ipa')?.text ?? null,
        senses: senses.slice(0, MAX_ONLINE_SENSES).map((s) => ({
          definition: clip(s.definition, 600),
          example: s.examples?.[0] ? clip(s.examples[0], 300) : null,
          synonyms: (s.synonyms ?? []).slice(0, 6),
        })),
      },
    ]
  })
  return {
    status: entries.length ? 'ok' : 'none',
    entries,
    translations: [...translations].slice(0, 10),
    url: /^https:\/\/[a-z]+\.wiktionary\.org\//.test(r.source.url) ? r.source.url : null,
  }
}
