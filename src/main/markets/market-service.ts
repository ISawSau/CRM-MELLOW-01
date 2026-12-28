import { z } from 'zod'
import { todayIn } from '@shared/data/dates'
import {
  COIN_NAMES,
  marketSettingsSchema,
  SERIES_IDS,
  type Markets,
  type MarketSettings,
  type Price,
  type SeriesId,
} from '@shared/markets'
import type { SqliteDb } from '../db/connection'
import type { FetchLike } from '../sync/remote'
import { CHANGES_KEY } from '../sync/sync-service'
import type { VaultService } from '../vault/vault-service'

const SETTINGS_KEY = 'markets.settings'
const PRICES_GAP_MS = 5 * 60_000
/** Los datos oficiales salen una vez al mes: con mirar cada 12 horas sobra. */
const SERIES_GAP_MS = 12 * 3_600_000
const KEEP_POINTS = 400
const DAY = 86_400_000

/** Metales: gold-api.com (gratis y sin clave, dólares por onza). */
const METALS = [
  { id: 'XAU', name: 'Oro' },
  { id: 'XAG', name: 'Plata' },
] as const
const KRAKEN = 'https://api.kraken.com/0/public'
const ECB = 'https://data-api.ecb.europa.eu/service/data'
/** Kraken llama a dos monedas de otra manera. */
const toKraken = (c: string) => (c === 'BTC' ? 'XBT' : c === 'DOGE' ? 'XDG' : c)
const fromKraken = (c: string) => (c === 'XBT' ? 'BTC' : c === 'XDG' ? 'DOGE' : c)

const num = z.string().transform(Number).pipe(z.number().positive())
const krakenSchema = <T extends z.ZodType>(result: T) =>
  z.object({ error: z.array(z.string()).max(0), result })
const pairsSchema = krakenSchema(
  z.record(z.string(), z.object({ wsname: z.string().optional(), status: z.string().optional() })),
)
const tickerSchema = krakenSchema(
  z.record(z.string(), z.object({ c: z.array(z.string()), o: z.string() })),
)
const ohlcSchema = krakenSchema(z.record(z.string(), z.unknown()))
const metalSchema = z.object({ price: z.number().positive() })
const eurostatSchema = z.object({
  id: z.array(z.string()),
  size: z.array(z.number().int()),
  value: z.record(z.string(), z.number()),
  dimension: z.record(
    z.string(),
    z.object({ category: z.object({ index: z.record(z.string(), z.number()) }) }),
  ),
})
const fedSchema = z.object({
  refRates: z.array(z.object({ effectiveDate: z.string(), targetRateTo: z.number().optional() })),
})
const blsSchema = z.object({
  Results: z.object({
    series: z.array(
      z.object({
        data: z.array(z.object({ year: z.string(), period: z.string(), value: z.string() })),
      }),
    ),
  }),
})

/** CSV del BCE: fecha y valor. */
export function parseEcbCsv(text: string): [string, number][] {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((l) => l.split(','))
  const at = lines[0]?.indexOf('TIME_PERIOD') ?? -1
  const val = lines[0]?.indexOf('OBS_VALUE') ?? -1
  if (at < 0 || val < 0) throw new Error('CSV del BCE sin las columnas esperadas')
  return lines.slice(1).flatMap((l): [string, number][] => {
    const v = Number(l[val])
    return l[at] && l[val] && Number.isFinite(v) ? [[l[at], v]] : []
  })
}

/** Variación en % con el mismo mes del año anterior. */
export function yearChange(points: [string, number][]): [string, number][] {
  const by = new Map(points)
  return points.flatMap(([m, v]): [string, number][] => {
    const before = by.get(`${Number(m.slice(0, 4)) - 1}${m.slice(4)}`)
    return before ? [[m, Math.round((v / before - 1) * 1000) / 10]] : []
  })
}

/** Una fuente y lo que hay que guardar cuando responda. */
type Job = [string, Promise<() => void>]

export interface MarketServiceOptions {
  now?: () => Date
  onChange?: () => void
  http?: FetchLike
  /** Servidor falso para los tests; null: no se sale a la red. */
  baseUrl?: string | null
}

/** Precios y datos oficiales (D-146). Todo público: no se envía nada del usuario. */
export class MarketService {
  private pricesAt = 0
  private seriesAt = 0
  private inflationAt = 0
  private failed: string[] = []
  private change = new Map<string, number>()
  private coins: string[] | null = null
  private running: Promise<void> | null = null

  constructor(
    private readonly vault: VaultService,
    private readonly o: MarketServiceOptions = {},
  ) {}

  private get db(): SqliteDb {
    return this.vault.sqlite
  }

  private now(): Date {
    return this.o.now?.() ?? new Date()
  }

  settings(): MarketSettings {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(SETTINGS_KEY) as
      { value: string } | undefined
    const p = marketSettingsSchema.safeParse(r ? JSON.parse(r.value) : {})
    return p.success ? p.data : marketSettingsSchema.parse({})
  }

  setSettings(s: MarketSettings): MarketSettings {
    const put = this.db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    const at = this.now().toISOString()
    const n = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(CHANGES_KEY) as
      { value: string } | undefined
    const coins = [...new Set(marketSettingsSchema.parse(s).coins)]
    this.db.transaction(() => {
      put.run(SETTINGS_KEY, JSON.stringify({ coins }), at)
      put.run(CHANGES_KEY, JSON.stringify((n ? Number(JSON.parse(n.value)) || 0 : 0) + 1), at)
    })()
    // Una favorita nueva se baja ya.
    this.pricesAt = 0
    this.o.onChange?.()
    return this.settings()
  }

  private points(series: string): [string, number][] {
    return (
      this.db
        .prepare('SELECT date, value FROM market_data WHERE series = ? ORDER BY date DESC LIMIT ?')
        .all(series, KEEP_POINTS) as { date: string; value: number }[]
    )
      .map((r): [string, number] => [r.date, r.value])
      .reverse()
  }

  private store(
    series: string,
    points: readonly (readonly [string, number, ...unknown[]])[],
  ): void {
    const put = this.db.prepare(
      `INSERT INTO market_data (series, date, value) VALUES (?, ?, ?)
       ON CONFLICT(series, date) DO UPDATE SET value = excluded.value`,
    )
    this.db.transaction(() => {
      for (const [d, v] of points) put.run(series, d, v)
    })()
  }

  /** Índice de precios por mes («2026-11» → 105,9), para medir el ahorro. */
  priceIndex(area: 'ES' | 'EA'): Map<string, number> {
    return new Map(this.points(`idx-${area}`))
  }

  private currency(): 'EUR' | 'USD' {
    return this.vault.data.getProfile().currency === 'USD' ? 'USD' : 'EUR'
  }

  list(): Markets {
    const currency = this.currency()
    const settings = this.settings()
    const rate = this.points('eurusd-dia').at(-1)?.[1] ?? this.points('eurusd').at(-1)?.[1] ?? null
    const price = (id: string, name: string, kind: Price['kind'], usd: boolean): Price => {
      const raw = this.points(`p-${id}`)
      // Metales en dólares y criptos en euros: a la moneda del perfil, al cambio de hoy.
      const k = usd === (currency === 'USD') ? 1 : rate === null ? null : usd ? 1 / rate : rate
      const points = k === null ? [] : raw.map(([d, v]): [string, number] => [d, v * k])
      const last = points.at(-1)?.[1] ?? null
      const prev = points.at(-2)?.[1]
      const change = this.change.get(id) ?? (last !== null && prev ? (last / prev - 1) * 100 : null)
      return { id, name, kind, price: last, change, points: points.slice(-365) }
    }
    return {
      currency,
      settings,
      prices: [
        ...METALS.map((m) => price(m.id, m.name, 'metal', true)),
        ...settings.coins.map((c) => price(c, COIN_NAMES[c] ?? c, 'cripto', false)),
      ],
      series: SERIES_IDS.map((id) => ({ id, points: this.points(id).slice(-120) })),
      checkedAt: this.pricesAt ? new Date(this.pricesAt).toISOString() : null,
      failed: this.failed,
    }
  }

  private async get(url: string): Promise<string> {
    const target = this.o.baseUrl ? `${this.o.baseUrl}/?u=${encodeURIComponent(url)}` : url
    const res = await (this.o.http ?? fetch)(target, {
      headers: { 'User-Agent': 'MellowReader' },
      // El BCE tarda a veces medio minuto.
      signal: AbortSignal.timeout(60_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  }

  private async json<T extends z.ZodType>(url: string, schema: T): Promise<z.output<T>> {
    return schema.parse(JSON.parse(await this.get(url)))
  }

  /** Todas las criptomonedas con precio en euros (para elegir favoritas). */
  async allCoins(): Promise<{ id: string; name: string }[]> {
    if (!this.coins && this.o.baseUrl !== null) {
      const { result } = await this.json(`${KRAKEN}/AssetPairs`, pairsSchema)
      this.coins = Object.values(result).flatMap((p) => {
        const [base, quote] = (p.wsname ?? '').split('/')
        return quote === 'EUR' &&
          (p.status ?? 'online') === 'online' &&
          base &&
          /^[A-Z0-9]+$/.test(base)
          ? [fromKraken(base)]
          : []
      })
    }
    const names = Object.keys(COIN_NAMES)
    const rank = (c: string) => (names.includes(c) ? names.indexOf(c) : Infinity)
    return (
      [...new Set(this.coins ?? [])]
        // Fuera las monedas de verdad (USD, GBP…) que también cotizan ahí.
        .filter((c) => !/^(USD|GBP|CHF|CAD|AUD|JPY|EUR)$/.test(c))
        .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))
        .map((id) => ({ id, name: COIN_NAMES[id] ?? id }))
    )
  }

  /** Baja lo que toque. Lo que falle se dice y lo demás sigue. */
  async refresh(force = false): Promise<void> {
    if (this.o.baseUrl === null) return
    if (this.running) await this.running
    const now = this.now().getTime()
    const prices = force || now - this.pricesAt > PRICES_GAP_MS
    const series = now - this.seriesAt > SERIES_GAP_MS
    if (!prices && !series) return
    this.running = this.run(prices, series).finally(() => (this.running = null))
    return this.running
  }

  /** Solo la inflación, para Finanzas (como mucho cada 12 horas). */
  async refreshInflation(): Promise<boolean> {
    if (this.o.baseUrl === null) return false
    const now = this.now().getTime()
    if (now - Math.max(this.seriesAt, this.inflationAt) < SERIES_GAP_MS) return false
    const store = await this.inflation()
    this.inflationAt = now
    if (this.vault.status().state !== 'unlocked') return false
    store()
    this.o.onChange?.()
    return true
  }

  private async run(prices: boolean, series: boolean): Promise<void> {
    const today = todayIn(this.vault.data.getProfile().timeZone, this.now())
    const now = this.now().getTime()
    // Cada grupo se enseña en cuanto llega: los precios no esperan al BCE.
    const failed = await Promise.all([
      prices
        ? this.group(
            [
              ...METALS.map((m): Job => [m.name, this.metal(m.id, today)]),
              ['Kraken', this.crypto(this.settings().coins, today)],
            ],
            () => (this.pricesAt = now),
          )
        : [],
      series
        ? this.group(this.official(), (ok) => {
            // Si ha fallado algún dato oficial, se reintenta en un cuarto de hora, no en 12.
            this.seriesAt = ok ? now : now - SERIES_GAP_MS + 15 * 60_000
          })
        : [],
    ])
    this.failed = [...new Set(failed.flat())]
    if (this.failed.length) this.o.onChange?.()
  }

  /** Espera a un grupo, guarda lo que ha llegado y devuelve las fuentes que han fallado. */
  private async group(jobs: Job[], done: (ok: boolean) => void): Promise<string[]> {
    const results = await Promise.allSettled(jobs.map(([, p]) => p))
    // La bóveda se ha podido bloquear mientras tanto.
    if (this.vault.status().state !== 'unlocked') return []
    for (const r of results) if (r.status === 'fulfilled') r.value()
    const failed = jobs.filter((_, i) => results[i]!.status === 'rejected').map(([n]) => n)
    done(failed.length === 0)
    this.o.onChange?.()
    return failed
  }

  private official(): Job[] {
    const year = this.now().getUTCFullYear()
    const ecb = (id: SeriesId, key: string, from: number) =>
      this.get(`${ECB}/${key}?startPeriod=${from}-01&format=csvdata&detail=dataonly`).then((t) => {
        const p = parseEcbCsv(t)
        return () => this.store(id, p)
      })
    return [
      ['BCE', ecb('bce', 'FM/B.U2.EUR.4F.KR.DFR.LEV', 2014)],
      ['BCE', ecb('m3', 'BSI/M.U2.Y.V.M30.X.I.U2.2300.Z01.A', year - 9)],
      ['BCE', ecb('euribor', 'FM/M.U2.EUR.RT.MM.EURIBOR1YD_.HSTA', year - 9)],
      ['BCE', ecb('eurusd', 'EXR/M.USD.EUR.SP00.A', year - 9)],
      ['Reserva Federal', this.fed(year)],
      ['Eurostat', this.inflation()],
      ['BLS (EE. UU.)', this.usInflation()],
    ]
  }

  private async metal(id: string, today: string): Promise<() => void> {
    const gold = id === 'XAU'
    const [{ price }, day, past] = await Promise.all([
      this.json(`https://api.gold-api.com/price/${id}`, metalSchema),
      // Para pasar los metales (en dólares) a euros hace falta el cambio de hoy.
      gold ? this.usdPerEur() : null,
      // gold-api no da historia gratis: el primer año del oro sale de PAX Gold, un token que
      // vale una onza. Desde entonces se guarda el precio de cada día.
      gold && this.points('p-XAU').length < 30 ? this.daily('PAXGUSD', 366).catch(() => []) : [],
    ])
    return () => {
      this.store(
        `p-${id}`,
        past.filter(([d]) => d < today),
      )
      this.store(`p-${id}`, [[today, price]])
      if (day) this.store('eurusd-dia', [[today, day]])
    }
  }

  /** Precio de cierre de cada día de un par de Kraken; el último es el de ahora. */
  private async daily(pair: string, days: number): Promise<[string, number, number][]> {
    const since = Math.floor((this.now().getTime() - days * DAY) / 1000)
    const { result } = await this.json(
      `${KRAKEN}/OHLC?pair=${pair}&interval=1440&since=${since}`,
      ohlcSchema,
    )
    return z
      .array(z.array(z.union([z.number(), z.string()])))
      .parse(Object.entries(result).find(([k]) => k !== 'last')?.[1])
      .map((r) => [
        new Date(Number(r[0]) * 1000).toISOString().slice(0, 10),
        num.parse(String(r[4])),
        // Apertura: con ella se sabe lo que ha variado hoy.
        num.parse(String(r[1])),
      ])
  }

  private async usdPerEur(): Promise<number | null> {
    const { result } = await this.json(`${KRAKEN}/Ticker?pair=EURUSD`, tickerSchema)
    return num.parse(Object.values(result)[0]?.c[0])
  }

  private async crypto(coins: string[], today: string): Promise<() => void> {
    const out: { id: string; points: [string, number][]; change: number | null }[] = []
    // De una en una y solo la historia que falta: Kraken limita las peticiones seguidas.
    for (const id of coins) {
      try {
        const full = this.points(`p-${id}`).length > 300
        const rows = await this.daily(`${toKraken(id)}EUR`, full ? 5 : 366)
        const last = rows.at(-1)
        out.push({
          id,
          points: rows.map(([d, v]) => [d > today ? today : d, v]),
          change: last ? (last[1] / last[2] - 1) * 100 : null,
        })
      } catch {
        // Esa moneda se queda como estaba.
      }
    }
    if (coins.length && !out.length) throw new Error('Kraken no responde')
    return () => {
      for (const c of out) {
        this.store(`p-${c.id}`, c.points)
        if (c.change !== null) this.change.set(c.id, c.change)
      }
    }
  }

  /** Tope del rango objetivo de la Fed: un punto por cambio y el de hoy. */
  private async fed(year: number): Promise<() => void> {
    const today = this.now().toISOString().slice(0, 10)
    const r = await this.json(
      `https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=${year - 9}-01-01&endDate=${today}`,
      fedSchema,
    )
    const all = r.refRates
      .flatMap((x): [string, number][] =>
        x.targetRateTo === undefined ? [] : [[x.effectiveDate, x.targetRateTo]],
      )
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    const points = all.filter((p, i) => i === 0 || p[1] !== all[i - 1]![1])
    return () => this.store('fed', points)
  }

  /** Índice de precios armonizado de España y la zona euro, y su variación anual. */
  private async inflation(): Promise<() => void> {
    const from = this.now().getUTCFullYear() - 12
    const j = await this.json(
      `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_minr?geo=ES&geo=EA&coicop18=TOTAL&unit=I25&sinceTimePeriod=${from}-01`,
      eurostatSchema,
    )
    const geo = j.dimension['geo']!.category.index
    const time = j.dimension['time']!.category.index
    const width = j.size[j.id.indexOf('time')]!
    if (j.id.at(-1) !== 'time' || j.id.at(-2) !== 'geo') throw new Error('Eurostat ha cambiado')
    const read = (g: string): [string, number][] =>
      Object.entries(time)
        .flatMap(([m, t]): [string, number][] => {
          const v = j.value[String(geo[g]! * width + t)]
          return v === undefined ? [] : [[m, v]]
        })
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    const [es, ea] = [read('ES'), read('EA')]
    if (!es.length) throw new Error('Eurostat no trae datos')
    return () => {
      this.store('idx-ES', es)
      this.store('idx-EA', ea)
      this.store('ipc-es', yearChange(es))
      this.store('ipc-ea', yearChange(ea))
    }
  }

  private async usInflation(): Promise<() => void> {
    const r = await this.json(
      'https://api.bls.gov/publicAPI/v1/timeseries/data/CUUR0000SA0',
      blsSchema,
    )
    const points = (r.Results.series[0]?.data ?? [])
      .flatMap((d): [string, number][] => {
        const v = Number(d.value)
        return /^M(0[1-9]|1[0-2])$/.test(d.period) && v > 0
          ? [[`${d.year}-${d.period.slice(1)}`, v]]
          : []
      })
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    if (!points.length) throw new Error('BLS no trae datos')
    return () => this.store('ipc-us', yearChange(points))
  }
}
