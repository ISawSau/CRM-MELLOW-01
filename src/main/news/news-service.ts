import { createHash } from 'node:crypto'
import {
  classify,
  needsStatement,
  NEWS_SOURCES,
  newsHeadline,
  newsSettingsSchema,
  newsTopic,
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
const MAX_SHOWN = 300
const MAX_BYTES = 3_000_000
/** Sin pulsar «Actualizar», no se vuelve a mirar hasta pasado este rato. */
const MIN_GAP_MS = 20 * 60_000
const DAY = 86_400_000
/** El mismo peligro contado por varios medios avisa una vez en este rato. */
const SAME_STORY_MS = 12 * 3_600_000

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
    const items: NewsRow[] = []
    for (const r of rows) {
      if (off.has(r.source) || !NEWS_SOURCES.some((s) => s.id === r.source)) continue
      const topic = r.decision ? 'tipos' : newsTopic(r.title, OFFICIAL.has(r.source))
      const key = plain(r.title)
      // El mismo titular en dos canales sale una vez; las notas oficiales se titulan todas igual.
      if (!topic || (!OFFICIAL.has(r.source) && seen.has(key))) continue
      seen.add(key)
      items.push({ ...r, topic, ...classify(r.title, r.decision) })
      if (items.length === MAX_SHOWN) break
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
   * avisar (D-141). Solo bancos centrales y prensa: los artículos de opinión no son noticia.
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

  private async get(url: string): Promise<string> {
    const target = this.o.baseUrl ? `${this.o.baseUrl}/?u=${encodeURIComponent(url)}` : url
    const res = await (this.o.http ?? fetch)(target, {
      // Sin nada del usuario: solo que es un lector de RSS.
      headers: {
        'User-Agent': 'MellowReader (RSS)',
        Accept: 'application/rss+xml, text/xml, text/html',
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = await res.text()
    if (body.length > MAX_BYTES) throw new Error('demasiado grande')
    return body
  }

  private async fetchSource(s: NewsSource): Promise<NewsItem[]> {
    const bodies = await Promise.all(s.feeds.map((f) => this.get(f)))
    const now = this.now().getTime()
    const items = bodies.flatMap(parseRss).flatMap((e): NewsItem[] => {
      const at = Date.parse(e.publishedAt)
      if (at < now - KEEP_DAYS * DAY || at > now + DAY) return []
      return [
        {
          ...e,
          id: createHash('sha256').update(e.url).digest('hex').slice(0, 32),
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
      if (!item.decision && !newsTopic(item.title, OFFICIAL.has(item.source))) return []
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
    const sources = NEWS_SOURCES.filter(
      (s) => !off.has(s.id) && !(background && s.kind === 'austriaca'),
    )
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
      this.db
        .prepare('DELETE FROM news_items WHERE published_at < ?')
        .run(new Date(this.now().getTime() - KEEP_DAYS * DAY).toISOString())
    })()
    if (!background) {
      this.failed = sources.filter((_, i) => results[i]!.status === 'rejected').map((s) => s.name)
      this.checkedAt = this.now().getTime()
    }
    this.o.onChange?.()
    return alerts
  }
}
