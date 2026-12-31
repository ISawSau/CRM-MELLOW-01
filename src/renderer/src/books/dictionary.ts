import { lookupOffline, type DictEntry } from '@shared/dictionary'

/** El diccionario inglés que va con la app (D-152): se lee solo el trozo que hace falta. */
const DIR = './dict/en'
const KEEP = 12
let index: Promise<string[]> | null = null
const blocks = new Map<number, Promise<string>>()

async function file(name: string): Promise<Response> {
  const res = await fetch(`${DIR}/${name}`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res
}

function load(n: number): Promise<string> {
  const old = blocks.get(n)
  if (old) return old
  const p = file(`${String(n).padStart(3, '0')}.txt`).then((r) => r.text())
  if (blocks.size >= KEEP) blocks.delete(blocks.keys().next().value!)
  blocks.set(n, p)
  p.catch(() => blocks.delete(n))
  return p
}

export async function searchEnglish(word: string): Promise<DictEntry[]> {
  index ??= file('index.json').then((r) => r.json() as Promise<string[]>)
  index.catch(() => (index = null))
  return lookupOffline(word, await index, load)
}
