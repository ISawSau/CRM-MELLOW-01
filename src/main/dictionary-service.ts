import {
  onlineQuerySchema,
  parseOnline,
  type DictLang,
  type OnlineResult,
} from '@shared/dictionary'
import type { FetchLike } from './sync/remote'

const API = 'https://freedictionaryapi.com/api/v1/entries'
const KEEP = 300

/**
 * Lo que no está en el diccionario sin conexión se pide a FreeDictionaryAPI.com (D-152):
 * gratis, sin clave y 1.000 consultas por hora. Solo viaja la palabra. Lo ya buscado se
 * recuerda mientras la app está abierta, sin guardarlo en ningún sitio.
 */
export class DictionaryService {
  private readonly known = new Map<string, OnlineResult>()

  constructor(
    /** Null: sin internet (desarrollo y tests). */
    private readonly baseUrl: string | null | undefined,
    private readonly http: FetchLike = fetch,
  ) {}

  async online(query: { word: string; lang: DictLang }): Promise<OnlineResult> {
    const { word, lang } = onlineQuerySchema.parse(query)
    const failed: OnlineResult = { status: 'error', entries: [], translations: [], url: null }
    if (this.baseUrl === null) return failed
    let last = failed
    // Tal cual y, si no está, en minúsculas (principio de frase).
    for (const w of new Set([word, word.toLowerCase()])) {
      last = await this.one(w, lang).catch(() => failed)
      if (last.status !== 'none') break
    }
    return last
  }

  private async one(word: string, lang: DictLang): Promise<OnlineResult> {
    const key = `${lang}:${word}`
    const old = this.known.get(key)
    if (old) return old
    const url = `${API}/${lang}/${encodeURIComponent(word)}?translations=${lang === 'en'}`
    const res = await this.http(
      this.baseUrl ? `${this.baseUrl}/?u=${encodeURIComponent(url)}` : url,
      { headers: { 'User-Agent': 'MellowReader' }, signal: AbortSignal.timeout(12_000) },
    )
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const r = parseOnline(JSON.parse(await res.text()))
    if (this.known.size >= KEEP) this.known.delete(this.known.keys().next().value!)
    this.known.set(key, r)
    return r
  }
}
