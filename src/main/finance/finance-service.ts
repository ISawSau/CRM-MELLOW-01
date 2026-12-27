import { todayIn } from '@shared/data/dates'
import { AppError } from '@shared/errors'
import {
  financeSettingsSchema,
  fixedDate,
  monthOf,
  movementSchema,
  pendingMonth,
  percentOf,
  sumMonth,
  type FinanceSettings,
  type FinanceSummary,
  type MonthDetail,
  type Movement,
  type MovementRow,
} from '@shared/finance'
import type { SqliteDb } from '../db/connection'
import { CHANGES_KEY } from '../sync/sync-service'
import type { FetchLike } from '../sync/remote'
import type { VaultService } from '../vault/vault-service'
import { convertCents, fetchRates } from './fx'

const SETTINGS_KEY = 'finance.settings'
/** Mes en que se empezó a usar: antes no se avisa de nada. */
const SINCE_KEY = 'finance.since'
const DONE_KEY = (month: string) => `finance.done.${month}`
const MAX_MONTHS = 60

export interface FinanceServiceOptions {
  now?: () => Date
  onChange?: () => void
  http?: FetchLike
  /** Servidor del BCE; null: no se sale a la red (desarrollo y tests). */
  ecbUrl?: string | null
}

/** Finanzas (fase 18, D-138): movimientos, resumen de cada mes y ahorro. */
export class FinanceService {
  /** Lo que ya se ha pedido al BCE en esta sesión: no se repite cada vez. */
  private readonly asked = new Set<string>()

  constructor(
    private readonly vault: VaultService,
    private readonly o: FinanceServiceOptions = {},
  ) {}

  private get db(): SqliteDb {
    return this.vault.sqlite
  }

  private now(): Date {
    return this.o.now?.() ?? new Date()
  }

  private today(): string {
    return todayIn(this.vault.data.getProfile().timeZone, this.now())
  }

  private currency(): string {
    return this.vault.data.getProfile().currency
  }

  private read(key: string): unknown {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      { value: string } | undefined
    return r ? JSON.parse(r.value) : undefined
  }

  private write(key: string, value: unknown): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), this.now().toISOString())
  }

  /** Hay algo que subir, y la interfaz se refresca. */
  private touched(): void {
    const n = this.read(CHANGES_KEY)
    this.write(CHANGES_KEY, (typeof n === 'number' ? n : 0) + 1)
    this.o.onChange?.()
  }

  settings(): FinanceSettings {
    const r = financeSettingsSchema.safeParse(this.read(SETTINGS_KEY) ?? {})
    return r.success ? r.data : financeSettingsSchema.parse({})
  }

  setSettings(s: FinanceSettings): FinanceSettings {
    this.write(SETTINGS_KEY, financeSettingsSchema.parse(s))
    this.touched()
    return this.settings()
  }

  private rows(where = '', ...args: string[]): MovementRow[] {
    const to = this.currency()
    return (
      this.db
        .prepare(
          `SELECT id, date, type, amount, currency, scope, concept, category
           FROM movements ${where} ORDER BY date DESC, created_at DESC`,
        )
        .all(...args) as Movement[]
    ).map((m) => ({ ...m, base: convertCents(this.db, m.amount, m.currency, to, m.date) }))
  }

  summary(scope: Movement['scope'] | null = null): FinanceSummary {
    // La primera vez que se entra: desde este mes se puede avisar.
    if (this.read(SINCE_KEY) === undefined) {
      this.write(SINCE_KEY, monthOf(this.today()))
      this.touched()
    }
    const rows = scope ? this.rows('WHERE scope = ?', scope) : this.rows()
    const groups = new Map<string, MovementRow[]>()
    for (const r of rows) {
      const m = monthOf(r.date)
      const g = groups.get(m)
      if (g) g.push(r)
      else groups.set(m, [r])
    }
    const months = [...groups].map(([m, list]) => sumMonth(m, list))
    return {
      currency: this.currency(),
      months: months.slice(0, MAX_MONTHS),
      savedTotal: months.reduce((n, m) => n + m.saved, 0),
      missingRates: rows.some((r) => r.base === null),
      pending: this.pending(),
      categories: [...new Set(rows.map((r) => r.category).filter(Boolean))].sort(),
    }
  }

  month(month: string, scope: Movement['scope'] | null = null): MonthDetail {
    const movements = scope
      ? this.rows('WHERE date LIKE ? AND scope = ?', `${month}-%`, scope)
      : this.rows('WHERE date LIKE ?', `${month}-%`)
    const totals = sumMonth(month, movements)
    const by = new Map<string, number>()
    for (const m of movements)
      if (m.type === 'gasto' && m.base) by.set(m.category, (by.get(m.category) ?? 0) + m.base)
    const s = this.settings()
    return {
      totals,
      movements,
      byCategory: [...by]
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount),
      target: percentOf(totals.income, s.savePercent),
      done: this.read(DONE_KEY(month)) === true,
      pendingFixed: this.missingFixed(month).length,
    }
  }

  private put(m: Movement): void {
    const at = this.now().toISOString()
    this.db
      .prepare(
        `INSERT INTO movements (id, date, type, amount, currency, scope, concept, category, created_at, updated_at)
         VALUES (@id, @date, @type, @amount, @currency, @scope, @concept, @category, @at, @at)
         ON CONFLICT(id) DO UPDATE SET date = excluded.date, type = excluded.type,
           amount = excluded.amount, currency = excluded.currency, scope = excluded.scope,
           concept = excluded.concept, category = excluded.category, updated_at = excluded.updated_at`,
      )
      .run({ ...m, at })
  }

  save(input: Movement): Movement {
    const m = movementSchema.parse(input)
    this.put(m)
    this.touched()
    return m
  }

  remove(id: string): void {
    if (!this.db.prepare('DELETE FROM movements WHERE id = ?').run(id).changes)
      throw new AppError('INVALID_INPUT')
    this.touched()
  }

  setDone(month: string, done: boolean): void {
    this.write(DONE_KEY(month), done)
    this.touched()
  }

  /** El id de un fijo en un mes es siempre el mismo: dos equipos no lo duplican. */
  private missingFixed(month: string): Movement[] {
    const has = this.db.prepare('SELECT 1 FROM movements WHERE id = ?')
    return this.settings()
      .fixed.map(({ day, ...f }) => ({
        ...f,
        id: `${f.id.slice(0, 56)}-${month}`,
        date: fixedDate(month, day),
      }))
      .filter((m) => !has.get(m.id))
  }

  /** Añade los fijos que faltan en un mes. */
  addFixed(month: string): number {
    const list = this.missingFixed(month)
    this.db.transaction(() => {
      for (const m of list) this.put(m)
    })()
    if (list.length) this.touched()
    return list.length
  }

  /** Mes por repasar (para el aviso, la barra lateral e Inicio). */
  pending(): string | null {
    const since = this.read(SINCE_KEY)
    return pendingMonth(
      this.today(),
      this.settings(),
      typeof since === 'string' ? since : null,
      (m) => this.read(DONE_KEY(m)) === true,
    )
  }

  /**
   * Baja los tipos de cambio que faltan (movimientos en otra moneda). Sin red no pasa nada:
   * esos importes se ven, pero no se suman, y se vuelve a intentar la próxima vez.
   */
  async refreshRates(): Promise<boolean> {
    if (this.o.ecbUrl === null) return false
    const missing = this.rows().filter((r) => r.base === null)
    if (!missing.length) return false
    const currencies = new Set([...missing.map((r) => r.currency), this.currency()])
    let stored = 0
    // Una petición para lo reciente y otra por cada mes antiguo, como mucho unos pocos.
    const dates = new Map(missing.map((r) => [monthOf(r.date), r.date]))
    for (const date of [...dates.values()].slice(0, 6)) {
      const key = `${[...currencies].sort().join()}|${date}|${this.today()}`
      if (this.asked.has(key)) continue
      stored += await fetchRates(
        this.db,
        currencies,
        date,
        this.today(),
        this.o.http ?? fetch,
        this.o.ecbUrl,
      )
      this.asked.add(key)
    }
    if (stored) this.touched()
    return stored > 0
  }

  exportCsv(): string {
    const esc = (s: string) => {
      // Un texto que empieza por = + - @ sería una fórmula al abrirlo en Excel.
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
      return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
    }
    const money = (c: number) => (c / 100).toFixed(2).replace('.', ',')
    const lines = this.rows().map((m) =>
      [
        m.date.split('-').reverse().join('/'),
        m.type,
        money(m.amount),
        m.currency,
        m.base === null ? '' : money(m.base),
        m.scope === 'llc' ? 'LLC' : 'Personal',
        esc(m.category),
        esc(m.concept),
      ].join(';'),
    )
    const head = `Fecha;Tipo;Importe;Moneda;Importe (${this.currency()});De quién;Categoría;Concepto`
    return '\ufeff' + [head, ...lines].join('\r\n') + '\r\n'
  }
}
