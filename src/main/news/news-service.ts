import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  classify,
  needsStatement,
  NEWS_SOURCES,
  newsHeadline,
  newsSettingsSchema,
  BOOK_AUTHORS,
  NEWS_SECTIONS,
  placeNews,
  plain,
  readDecision,
  titleDecision,
  type NewsItem,
  type NewsList,
  type NewsRow,
  type NewsSettings,
  type NewsSource,
} from '@shared/news'
import type { SqliteDb } from '../db/connection'
import type { FetchLike } from '../sync/remote'
import { CHANGES_KEY } from '../sync/sync-service'
import type { VaultService } from '../vault/vault-service'
import { parseRss } from './rss'

const SETTINGS_KEY = 'news.settings'
const OFFICIAL = new Set(NEWS_SOURCES.filter((s) => s.kind === 'oficial').map((s) => s.id))
const KEEP_DAYS = 60
/** Los institutos publican poco: lo suyo se guarda más. */
const KEEP_AUSTRIAN_DAYS = 180
const AUSTRIAN = new Set(NEWS_SOURCES.filter((s) => s.kind === 'austriaca').map((s) => s.id))
const keepDays = (source: string) => (AUSTRIAN.has(source) ? KEEP_AUSTRIAN_DAYS : KEEP_DAYS)
const BOOKS = 'libros'
const BOOKS_API = 'https://openlibrary.org/search.json'
const MAX_SHOWN = 200
const MAX_BYTES = 3_000_000
/** Sin pulsar «Actualizar», no se vuelve a mirar hasta pasado este rato. */
const MIN_GAP_MS = 20 * 60_000
const DAY = 86_400_000
/** El mismo peligro contado por varios medios avisa una vez en este rato. */
const SAME_STORY_MS = 12 * 3_600_000

const hash = (x: string) => createHash('sha256').update(x).digest('hex').slice(0, 32)

const booksSchema = z.object({
  docs: z.array(
    z.object({
      key: z.string().regex(/^\/works\/OL\d+W$/),
      title: z.string().min(1),
      first_publish_year: z.number().int().optional(),
      author_name: z.array(z.string()).optional(),
    }),
  ),
})

export interface NewsServiceOptions {
  now?: () => Date
  onChange?: () => void
  http?: FetchLike
  /** Servidor falso para los tests; null: no se sale a la red. */
  baseUrl?: string | null
}

/** Noticias (D-139): baja los canales RSS, guarda titulares y enlaces y los marca. */
export class NewsService {
  private checkedAt: number | null = null
  private failed: string[] = []
  /** Marca de cada canal ya guardado, para no bajarlo otra vez si no ha cambiado. */
  private readonly etags = new Map<string, string>()
  /** Marcas de lo que se está bajando: solo valen cuando ya está guardado. */
  private readonly fresh = new Map<string, string>()
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly vault: VaultService,
    private readonly o: NewsServiceOptions = {},
  ) {}

  private get db(): SqliteDb {
    return this.vault.sqlite
  }

  private now(): Date {
    return this.o.now?.() ?? new Date()
  }

  settings(): NewsSettings {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(SETTINGS_KEY) as
      { value: string } | undefined
    const p = newsSettingsSchema.safeParse(r ? JSON.parse(r.value) : {})
    return p.success ? p.data : newsSettingsSchema.parse({})
  }

  setSettings(s: NewsSettings): NewsSettings {
    const at = this.now().toISOString()
    const put = this.db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    const n = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(CHANGES_KEY) as
      { value: string } | undefined
    this.db.transaction(() => {
      put.run(SETTINGS_KEY, JSON.stringify(newsSettingsSchema.parse(s)), at)
      put.run(CHANGES_KEY, JSON.stringify((n ? Number(JSON.parse(n.value)) || 0 : 0) + 1), at)
    })()
    this.o.onChange?.()
    return this.settings()
  }

  /** De la más nueva a la más antigua. La marca se calcula al leer: mejorar una regla vale para todas. */
  list(): NewsList {
    const settings = this.settings()
    const off = new Set(settings.off)
    const rows = this.db
      .prepare(
        `SELECT id, source, title, url, published_at AS publishedAt, decision
         FROM news_items ORDER BY published_at DESC, id`,
      )
      .all() as NewsItem[]
    const seen = new Set<string>()
    const count = new Map<string, number>()
    const items: NewsRow[] = []
    for (const r of rows) {
      if (off.has(r.source) || !NEWS_SOURCES.some((s) => s.id === r.source)) continue
      const place = placeNews(r)
      const key = plain(r.title)
      // El mismo titular en dos canales sale una vez; las notas oficiales se titulan todas igual.
      if (!place || (!OFFICIAL.has(r.source) && seen.has(key))) continue
      const n = count.get(place.section) ?? 0
      if (n === MAX_SHOWN) continue
      count.set(place.section, n + 1)
      seen.add(key)
      items.push({ ...r, ...place, ...classify(r.title, r.decision) })
      if (items.length === MAX_SHOWN * NEWS_SECTIONS.length) break
    }
    return {
      items,
      settings,
      checkedAt: this.checkedAt ? new Date(this.checkedAt).toISOString() : null,
      failed: this.failed,
    }
  }

  /** Mira las fuentes encendidas. Si una falla, las demás siguen. */
  async refresh(force = false): Promise<void> {
    if (this.o.baseUrl === null) return
    if (!force && this.checkedAt && this.now().getTime() - this.checkedAt < MIN_GAP_MS) return
    await this.once(false)
  }

  /**
   * Mira en segundo plano y devuelve los titulares de peligro que acaban de salir, para
   * avisar (D-141). Solo las fuentes con `watch`: bancos centrales y unos pocos diarios.
   */
  async watch(): Promise<string[]> {
    return this.o.baseUrl === null ? [] : this.once(true)
  }

  /** De una en una: si ya se está mirando, espera a que acabe. */
  private once(background: boolean): Promise<string[]> {
    const next = this.queue.then(() => this.run(background))
    this.queue = next.catch(() => {})
    return next
  }

  /** Baja una dirección. Con `cache`, devuelve '' si no ha cambiado desde la última vez. */
  private async get(url: string, cache = false): Promise<string> {
    const target = this.o.baseUrl ? `${this.o.baseUrl}/?u=${encodeURIComponent(url)}` : url
    // Por bóveda: otra bóveda no tiene guardado lo que ya se bajó para esta.
    const key = `${this.vault.status().path ?? ''}|${url}`
    const etag = cache ? this.etags.get(key) : undefined
    const res = await (this.o.http ?? fetch)(target, {
      // Sin nada del usuario: solo que es un lector de RSS.
      headers: {
        'User-Agent': 'MellowReader (RSS)',
        Accept: 'application/rss+xml, text/xml, text/html',
        ...(etag ? { 'If-None-Match': etag } : {}),
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (etag && res.status === 304) return ''
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = await res.text()
    if (body.length > MAX_BYTES) throw new Error('demasiado grande')
    const tag = res.headers.get('etag')
    if (cache && tag) this.fresh.set(key, tag)
    return body
  }

  /** Libros de los últimos años de BOOK_AUTHORS, en Open Library (gratis y sin clave). */
  private async fetchBooks(): Promise<NewsItem[]> {
    const year = this.now().getUTCFullYear()
    const authors = BOOK_AUTHORS.map((a) => `"${a}"`).join(' OR ')
    const query = new URLSearchParams({
      q: `author:(${authors}) AND first_publish_year:[${year - 2} TO ${year + 1}]`,
      sort: 'new',
      limit: '60',
      fields: 'key,title,first_publish_year,author_name',
    })
    const r = booksSchema.parse(JSON.parse(await this.get(`${BOOKS_API}?${query}`)))
    const known = new Map(BOOK_AUTHORS.map((a) => [plain(a), a]))
    return r.docs.flatMap((d): NewsItem[] => {
      // «David Friedman» también encuentra a otra gente que se llama parecido.
      const author = d.author_name?.map((a) => known.get(plain(a))).find(Boolean)
      if (!author || !d.first_publish_year) return []
      return [
        {
          id: hash(d.key),
          source: BOOKS,
          title: `${d.title} · ${author}`.slice(0, 300),
          url: `https://openlibrary.org${d.key}`,
          // Solo se sabe el año.
          publishedAt: `${d.first_publish_year}-01-01T00:00:00.000Z`,
          decision: null,
        },
      ]
    })
  }

  private async fetchSource(s: NewsSource): Promise<NewsItem[]> {
    if (s.id === BOOKS) return this.fetchBooks()
    // De los bancos centrales se baja siempre: puede faltar por leer una nota.
    const bodies = await Promise.all(s.feeds.map((f) => this.get(f, !s.bank)))
    const now = this.now().getTime()
    const items = bodies.flatMap(parseRss).flatMap((e): NewsItem[] => {
      const at = Date.parse(e.publishedAt)
      if (at < now - keepDays(s.id) * DAY || at > now + DAY) return []
      return [
        {
          ...e,
          id: hash(e.url),
          source: s.id,
          decision: s.bank ? titleDecision(e.title) : null,
        },
      ]
    })
    const known = this.db.prepare('SELECT decision FROM news_items WHERE id = ?')
    for (const i of items) {
      if (!needsStatement(s.id, i.title)) continue
      const saved = known.get(i.id) as { decision: NewsItem['decision'] } | undefined
      i.decision = saved?.decision ?? null
      if (i.decision) continue
      // Solo en la web del propio banco. Si no se puede leer ahora, se reintenta otro día.
      if (new URL(i.url).hostname !== new URL(s.feeds[0]!).hostname) continue
      const page = await this.get(i.url).catch(() => '')
      i.decision = readDecision(page.replace(/<[^>]*>/g, ' '))
    }
    return items
  }

  /** Lo marcado como peligro (y no solo comentado) entre estas noticias. */
  private red(items: NewsItem[]): { item: NewsItem; reason: string }[] {
    return items.flatMap((item) => {
      const place = placeNews(item)
      if (!place || place.section === 'austriaca') return []
      const v = classify(item.title, item.decision)
      return v.level === 'peligro' ? [{ item, reason: v.reason ?? '' }] : []
    })
  }

  /** Peligros de las últimas 24 horas que no se conocían. Se llama antes de guardar. */
  private alerts(items: NewsItem[]): string[] {
    const now = this.now().getTime()
    const known = this.red(
      this.db
        .prepare(
          `SELECT id, source, title, url, published_at AS publishedAt, decision
           FROM news_items WHERE published_at > ?`,
        )
        .all(new Date(now - DAY).toISOString()) as NewsItem[],
    )
    const ids = new Set(known.map((k) => k.item.id))
    const told = new Set(
      known
        .filter((k) => Date.parse(k.item.publishedAt) > now - SAME_STORY_MS)
        .map((k) => k.reason),
    )
    const out: string[] = []
    const fresh = this.red(items)
      .filter((r) => !ids.has(r.item.id) && Date.parse(r.item.publishedAt) > now - DAY)
      // La nota oficial antes que lo que cuenten los medios.
      .sort((a, b) => Number(OFFICIAL.has(b.item.source)) - Number(OFFICIAL.has(a.item.source)))
    for (const { item, reason } of fresh) {
      if (!OFFICIAL.has(item.source) && told.has(reason)) continue
      told.add(reason)
      out.push(newsHeadline(item))
    }
    return [...new Set(out)]
  }

  private async run(background: boolean): Promise<string[]> {
    if (this.vault.status().state !== 'unlocked') return []
    const off = new Set(this.settings().off)
    const sources = NEWS_SOURCES.filter((s) => !off.has(s.id) && (!background || s.watch))
    const results = await Promise.allSettled(sources.map((s) => this.fetchSource(s)))
    // La bóveda se ha podido bloquear mientras tanto.
    if (this.vault.status().state !== 'unlocked') return []
    const items = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    const alerts = this.alerts(items)
    const put = this.db.prepare(
      `INSERT INTO news_items (id, source, title, url, published_at, decision)
       VALUES (@id, @source, @title, @url, @publishedAt, @decision)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title,
         decision = COALESCE(excluded.decision, decision)`,
    )
    this.db.transaction(() => {
      for (const i of items) put.run(i)
      const old = this.db.prepare('DELETE FROM news_items WHERE source = ? AND published_at < ?')
      const now = this.now().getTime()
      for (const { id } of NEWS_SOURCES)
        if (id !== BOOKS) old.run(id, new Date(now - keepDays(id) * DAY).toISOString())
    })()
    for (const [k, v] of this.fresh) this.etags.set(k, v)
    this.fresh.clear()
    if (!background) {
      this.failed = sources.filter((_, i) => results[i]!.status === 'rejected').map((s) => s.name)
      this.checkedAt = this.now().getTime()
    }
    this.o.onChange?.()
    return alerts
  }
}
