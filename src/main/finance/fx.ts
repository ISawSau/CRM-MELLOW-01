import { shiftDate } from '@shared/data/dates'
import type { SqliteDb } from '../db/connection'
import type { FetchLike } from '../sync/remote'

/**
 * Tipos de cambio de referencia del BCE (SPEC §7.5, D-056), gratis y sin clave:
 * https://www.ecb.europa.eu/stats/eurofxref/ (XML diario, últimos 90 días e
 * histórico completo). Se publican hacia las 16:00 CET los días hábiles; los días
 * sin publicación (fines de semana y festivos TARGET) usan el último tipo anterior.
 * Se guardan en la bóveda, así que una fecha antigua siempre usa su tipo histórico.
 */

export const ECB_BASE = 'https://www.ecb.europa.eu/stats/eurofxref'

export interface DayRates {
  date: string
  rates: Record<string, number>
}

/** Lee el XML del BCE: <Cube time='AAAA-MM-DD'><Cube currency='USD' rate='1.1'/>… */
export function parseEcbXml(xml: string): DayRates[] {
  const out: DayRates[] = []
  const day = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]\s*>([\s\S]*?)<\/Cube>/g
  const rate = /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]\s*\/>/g
  for (const m of xml.matchAll(day)) {
    const rates: Record<string, number> = {}
    for (const r of m[2]!.matchAll(rate)) {
      const v = Number(r[2])
      if (Number.isFinite(v) && v > 0) rates[r[1]!] = v
    }
    if (Object.keys(rates).length) out.push({ date: m[1]!, rates })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

export function storeRates(
  db: SqliteDb,
  days: DayRates[],
  /** Solo estas monedas: guardarlas todas serían miles de filas que sincronizar. */
  currencies: ReadonlySet<string>,
): number {
  const ins = db.prepare(
    `INSERT INTO fx_rates (date, currency, rate) VALUES (?, ?, ?)
     ON CONFLICT(date, currency) DO NOTHING`,
  )
  let n = 0
  db.transaction(() => {
    for (const d of days)
      for (const [c, v] of Object.entries(d.rates))
        if (currencies.has(c)) n += ins.run(d.date, c, v).changes
  })()
  return n
}

/**
 * Baja los tipos que faltan para estas monedas y esta fecha: los últimos 90 días o, si la
 * fecha es anterior, el histórico, del que solo se guardan los días de alrededor.
 */
export async function fetchRates(
  db: SqliteDb,
  currencies: ReadonlySet<string>,
  date: string,
  today: string,
  http: FetchLike = fetch,
  base = ECB_BASE,
): Promise<number> {
  const old = date < shiftDate(today, -80)
  const res = await http(`${base}/${old ? 'eurofxref-hist.xml' : 'eurofxref-hist-90d.xml'}`, {
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(`El BCE respondió ${res.status}`)
  let days = parseEcbXml(await res.text())
  if (!days.length) throw new Error('El archivo del BCE no trae tipos de cambio')
  if (old) days = days.filter((d) => d.date >= shiftDate(date, -10) && d.date <= date)
  return storeRates(db, days, currencies)
}

/** Días sin tipo que se dan por buenos (fines de semana, Navidad, Pascua). */
const MAX_GAP_DAYS = 7

/** Unidades de `currency` por 1 EUR ese día, o el último anterior; null si no se sabe. */
export function rateOn(db: SqliteDb, currency: string, date: string): number | null {
  if (currency === 'EUR') return 1
  const r = db
    .prepare(
      'SELECT rate FROM fx_rates WHERE currency = ? AND date <= ? AND date >= ? ORDER BY date DESC LIMIT 1',
    )
    .get(currency, date, shiftDate(date, -MAX_GAP_DAYS)) as { rate: number } | undefined
  return r?.rate ?? null
}

/** Céntimos de una moneda en céntimos de otra, al cambio de ese día (null: falta el tipo). */
export function convertCents(
  db: SqliteDb,
  cents: number,
  from: string,
  to: string,
  date: string,
): number | null {
  if (from === to) return cents
  const a = rateOn(db, from, date)
  const b = rateOn(db, to, date)
  return a === null || b === null ? null : Math.round((cents / a) * b)
}
