/**
 * Genera el diccionario inglés sin conexión (D-152) desde Open English WordNet 2024
 * (CC BY 4.0). No hace falta en cada compilación: el resultado va en el repositorio.
 *
 *   curl -LO https://en-word.net/static/english-wordnet-2024.xml.gz
 *   node scripts/generar-diccionario.mjs english-wordnet-2024.xml.gz
 *
 * Resultado: src/renderer/public/dict/en/NNN.txt (palabras en orden, una por línea) e
 * index.json (la primera palabra de cada archivo): para buscar basta con leer uno.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const SHA256 = 'e1f633b0a93758cae34ea27c44c4dad310a8af2467b155f99dd6673af697e875'
const OUT = join(import.meta.dirname, '../src/renderer/public/dict/en')
const BLOCK = 96 * 1024
const MAX_SENSES = 10
const MAX_SYNONYMS = 6

const raw = readFileSync(process.argv[2])
if (createHash('sha256').update(raw).digest('hex') !== SHA256)
  throw new Error('El archivo no es Open English WordNet 2024 (la huella no coincide)')
const xml = gunzipSync(raw).toString('utf8')

const text = (s) =>
  s
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
const attr = (s, name) => {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(s)
  return m ? text(m[1]) : null
}

/** Sinónimos: las palabras que comparten significado. */
const lemmaOf = new Map()
const entries = []
for (const m of xml.matchAll(/<LexicalEntry id="([^"]+)">([\s\S]*?)<\/LexicalEntry>/g)) {
  const body = m[2]
  const lemma = attr(/<Lemma [^>]*>/.exec(body)[0], 'writtenForm')
  lemmaOf.set(m[1], lemma)
  entries.push({
    lemma,
    pos: attr(/<Lemma [^>]*>/.exec(body)[0], 'partOfSpeech'),
    ipa: /<Pronunciation[^>]*>([^<]+)</.exec(body)?.[1]?.trim() ?? null,
    forms: [...body.matchAll(/<Form writtenForm="([^"]+)"/g)].map((f) => text(f[1])),
    senses: [...body.matchAll(/<Sense [^>]*synset="([^"]+)"/g)].map((s) => s[1]),
  })
}
const synsets = new Map()
for (const m of xml.matchAll(/<Synset ([^>]*)>([\s\S]*?)<\/Synset>/g))
  synsets.set(attr(m[1], 'id'), {
    members: (attr(m[1], 'members') ?? '').split(' '),
    definition: text(/<Definition>([\s\S]*?)<\/Definition>/.exec(m[2])?.[1] ?? ''),
    example: text(/<Example[^>]*>([\s\S]*?)<\/Example>/.exec(m[2])?.[1] ?? ''),
  })

/** palabra → { e: entradas, f: de qué palabras es una forma irregular } */
const words = new Map()
const at = (w) => {
  const key = w.toLowerCase()
  if (!words.has(key)) words.set(key, { e: [], f: [] })
  return words.get(key)
}
for (const e of entries) {
  // En el libro se toca una palabra: las expresiones de varias no se encontrarían.
  if (/[\s_]/.test(e.lemma)) continue
  const senses = e.senses.slice(0, MAX_SENSES).map((id) => {
    const s = synsets.get(id)
    const synonyms = s.members
      .map((x) => lemmaOf.get(x))
      .filter((x) => x && x.toLowerCase() !== e.lemma.toLowerCase())
      .slice(0, MAX_SYNONYMS)
    return synonyms.length
      ? [s.definition, s.example, synonyms]
      : s.example
        ? [s.definition, s.example]
        : [s.definition]
  })
  if (!senses.length) continue
  at(e.lemma).e.push([e.lemma, e.pos, e.ipa ?? '', senses])
  for (const f of e.forms)
    if (f.toLowerCase() !== e.lemma.toLowerCase()) {
      const x = at(f).f
      if (!x.includes(e.lemma)) x.push(e.lemma)
    }
}

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const index = []
let lines = []
let size = 0
const flush = () => {
  if (!lines.length) return
  writeFileSync(join(OUT, `${String(index.length - 1).padStart(3, '0')}.txt`), lines.join('\n'))
  lines = []
  size = 0
}
// Orden por código de letra: el mismo que usa la app para comparar.
for (const key of [...words.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
  const w = words.get(key)
  const line = `${key}\t${JSON.stringify(w.f.length ? [w.e, w.f] : [w.e])}`
  if (size > BLOCK) flush()
  if (!lines.length) index.push(key)
  lines.push(line)
  size += Buffer.byteLength(line) + 1
}
flush()
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index))
console.log(`${words.size} palabras en ${index.length} archivos`)
