import { z } from 'zod'
import { shiftMonth } from './data/dates'

/**
 * Finanzas (fase 18, SPEC §7.5, D-138): movimientos con su historial por meses, el ahorro y
 * el aviso de cada mes. Los importes van siempre en céntimos enteros; los totales se
 * calculan a partir de los movimientos y nunca se guardan.
 */

export const MOVEMENT_TYPES = ['ingreso', 'gasto', 'ahorro', 'retirada'] as const
export type MovementType = (typeof MOVEMENT_TYPES)[number]
/** De quién es el dinero: se puede ver junto o por separado. */
export const SCOPES = ['personal', 'llc'] as const
export type Scope = (typeof SCOPES)[number]

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const currency = z.string().regex(/^[A-Z]{3}$/)
/** Hasta mil millones: de sobra, y lejos del límite de los enteros exactos. */
const cents = z.number().int().min(1).max(100_000_000_000)
const id = z.string().regex(/^[A-Za-z0-9-]{8,64}$/)

export const movementSchema = z.object({
  /** Lo genera la interfaz: guardar dos veces lo mismo no lo duplica. */
  id,
  date: isoDate,
  type: z.enum(MOVEMENT_TYPES),
  amount: cents,
  currency,
  scope: z.enum(SCOPES),
  concept: z.string().trim().max(200),
  category: z.string().trim().max(60),
})
export type Movement = z.infer<typeof movementSchema>

/** Un movimiento con su importe en la moneda del perfil (null: aún no hay tipo de cambio). */
export interface MovementRow extends Movement {
  base: number | null
}

/** Lo que se repite cada mes (alquiler, cuotas…): se añade de un toque. */
export const fixedSchema = movementSchema
  .omit({ date: true })
  .extend({ day: z.number().int().min(1).max(31) })
export type Fixed = z.infer<typeof fixedSchema>

export const financeSettingsSchema = z.object({
  /** Qué parte de lo ingresado se quiere apartar, en %. */
  savePercent: z.number().int().min(0).max(100).default(20),
  goal: z
    .object({ name: z.string().trim().max(80), amount: cents.nullable() })
    .default({ name: '', amount: null }),
  fixed: z.array(fixedSchema).max(60).default([]),
  /** De dónde es la inflación con la que se mide el ahorro. */
  inflation: z.enum(['ES', 'EA']).default('ES'),
  /** Aviso para apuntar el mes que acaba, y a partir de qué día del mes siguiente. */
  remind: z.boolean().default(true),
  remindDay: z.number().int().min(1).max(28).default(1),
  /** De quién se propone el siguiente movimiento. */
  defaultScope: z.enum(SCOPES).default('llc'),
})
export type FinanceSettings = z.infer<typeof financeSettingsSchema>

export const CATEGORIES: Record<MovementType, readonly string[]> = {
  ingreso: ['Clientes', 'Tienda', 'Otros ingresos'],
  gasto: [
    'Vivienda',
    'Comida',
    'Transporte',
    'Herramientas',
    'Publicidad',
    'Producto',
    'Impuestos',
    'Ocio',
    'Salud',
    'Otros gastos',
  ],
  ahorro: [],
  retirada: [],
}

export interface MonthTotals {
  month: string
  income: number
  expense: number
  /** Apartado menos lo retirado. */
  saved: number
  /** Lo que queda: ingresado − gastado − apartado. */
  left: number
  count: number
}

export interface MonthDetail {
  totals: MonthTotals
  movements: MovementRow[]
  /** Gasto por categoría, de más a menos. */
  byCategory: { category: string; amount: number }[]
  /** Lo que tocaría apartar según lo ingresado y el porcentaje. */
  target: number
  /** Repasado: ya no se avisa de este mes. */
  done: boolean
  /** Fijos y suscripciones que aún no están en este mes. */
  pendingFixed: number
}

export interface FinanceSummary {
  currency: string
  /** Meses con algo, del más reciente al más antiguo (hasta 60). */
  months: MonthTotals[]
  /** Ahorrado en total. */
  savedTotal: number
  /** Lo que ha perdido el ahorro por la inflación (null: aún no hay datos). */
  inflation: SavingsInflation | null
  /** Hay importes sin tipo de cambio: no están sumados. */
  missingRates: boolean
  /** Mes por repasar (el anterior), o null. */
  pending: string | null
  categories: string[]
}

export function monthOf(date: string): string {
  return date.slice(0, 7)
}

export function sumMonth(month: string, rows: readonly MovementRow[]): MonthTotals {
  const t: MonthTotals = { month, income: 0, expense: 0, saved: 0, left: 0, count: rows.length }
  for (const r of rows) {
    const v = r.base ?? 0
    if (r.type === 'ingreso') t.income += v
    else if (r.type === 'gasto') t.expense += v
    else t.saved += r.type === 'ahorro' ? v : -v
  }
  t.left = t.income - t.expense - t.saved
  return t
}

/** Parte de un importe, en céntimos redondeados. */
export function percentOf(amount: number, percent: number): number {
  return Math.max(0, Math.round((amount * percent) / 100))
}

/**
 * El mes que toca repasar: el anterior, desde el día elegido, si no está repasado y ya se
 * usaban las finanzas entonces.
 */
export function pendingMonth(
  today: string,
  s: Pick<FinanceSettings, 'remind' | 'remindDay'>,
  since: string | null,
  isDone: (month: string) => boolean,
): string | null {
  if (!s.remind || !since || Number(today.slice(8, 10)) < s.remindDay) return null
  const prev = shiftMonth(monthOf(today), -1)
  return prev >= since && !isDone(prev) ? prev : null
}

/** Día de un fijo dentro de un mes (el 31, en los meses cortos, es el último). */
export function fixedDate(month: string, day: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`
}

/** Meses que faltan para el objetivo al ritmo de los últimos (null: no se puede saber). */
export function monthsToGoal(
  saved: number,
  goal: number | null,
  months: readonly MonthTotals[],
): number | null {
  if (!goal) return null
  if (saved >= goal) return 0
  const last = months.slice(0, 6)
  if (last.length < 2) return null
  const pace = last.reduce((n, m) => n + m.saved, 0) / last.length
  return pace > 0 ? Math.ceil((goal - saved) / pace) : null
}

/** Cada cuánto se paga una suscripción. */
export const PERIODS = ['semanal', 'mensual', 'trimestral', 'semestral', 'anual'] as const
export type Period = (typeof PERIODS)[number]

export const subscriptionSchema = z.object({
  id,
  name: z.string().trim().min(1).max(100),
  amount: cents,
  currency,
  period: z.enum(PERIODS),
  /** Un día en que se cobra (pasado o futuro): de ahí salen los demás. */
  anchor: isoDate,
  scope: z.enum(SCOPES),
  category: z.string().trim().max(60),
  /** Días de antelación del aviso; null: sin aviso. */
  notifyDays: z.number().int().min(0).max(60).nullable(),
  active: z.boolean(),
})
export type Subscription = z.infer<typeof subscriptionSchema>

export interface SubscriptionRow extends Subscription {
  /** Próximo cobro desde hoy (hoy incluido). */
  next: string
  /** Al año, en la moneda del perfil (null: falta el tipo de cambio). */
  yearly: number | null
}

export interface SubscriptionList {
  items: SubscriptionRow[]
  /** Lo que cuestan al año las activas, en la moneda del perfil. */
  yearly: number
  missingRates: boolean
}

const PER_YEAR: Record<Period, number> = {
  semanal: 52,
  mensual: 12,
  trimestral: 4,
  semestral: 2,
  anual: 1,
}
export const yearlyCents = (amount: number, period: Period) => amount * PER_YEAR[period]

const MONTHS: Record<Exclude<Period, 'semanal'>, number> = {
  mensual: 1,
  trimestral: 3,
  semestral: 6,
  anual: 12,
}

/** El cobro número `n` desde el día de referencia. El 31 cae en el último de los meses cortos. */
function occurrence(anchor: string, period: Period, n: number): string {
  if (period === 'semanal') {
    const at = new Date(`${anchor}T00:00:00Z`)
    at.setUTCDate(at.getUTCDate() + n * 7)
    return at.toISOString().slice(0, 10)
  }
  return fixedDate(shiftMonth(monthOf(anchor), n * MONTHS[period]), Number(anchor.slice(8, 10)))
}

/** Primer cobro en `from` o después. */
export function nextCharge(anchor: string, period: Period, from: string): string {
  const days = (Date.parse(from) - Date.parse(anchor)) / 86_400_000
  const step = period === 'semanal' ? 7 : MONTHS[period] * 30.44
  // Se empieza un poco antes de donde tocaría y se avanza: nunca son más de 3 pasos.
  let n = Math.floor(days / step) - 1
  while (occurrence(anchor, period, n) < from) n++
  return occurrence(anchor, period, n)
}

/** Cobros de una suscripción dentro de un mes. */
export function chargesIn(anchor: string, period: Period, month: string): string[] {
  const out: string[] = []
  let at = nextCharge(anchor, period, `${month}-01`)
  while (monthOf(at) === month) {
    out.push(at)
    const day = new Date(`${at}T00:00:00Z`)
    day.setUTCDate(day.getUTCDate() + 1)
    at = nextCharge(anchor, period, day.toISOString().slice(0, 10))
  }
  return out
}

export interface SavingsInflation {
  /** Ahorrado, en euros de cuando se apartó. */
  saved: number
  /** Lo que ha perdido de poder de compra desde entonces. */
  lost: number
  /** Inflación de los últimos 12 meses, en %. */
  rate: number
  /** Lo que comprará el ahorro dentro de un año si la inflación sigue igual. */
  nextYear: number
  /** Último mes con dato. */
  month: string
}

/**
 * Poder de compra del ahorro: lo apartado cada mes se compara con los precios de hoy. Lo que
 * se saca se descuenta de lo más antiguo, que es lo que más ha perdido.
 */
export function savingsInflation(
  months: readonly Pick<MonthTotals, 'month' | 'saved'>[],
  index: ReadonlyMap<string, number>,
): SavingsInflation | null {
  const keys = [...index.keys()].sort()
  const last = keys.at(-1)
  if (!last) return null
  const now = index.get(last)!
  const before = index.get(shiftMonth(last, -12))
  if (!before) return null
  const lots: { month: string; left: number }[] = []
  for (const m of [...months].sort((a, b) => (a.month < b.month ? -1 : 1))) {
    if (m.saved > 0) lots.push({ month: m.month, left: m.saved })
    let out = -Math.min(0, m.saved)
    for (const l of lots) {
      const x = Math.min(l.left, out)
      l.left -= x
      out -= x
    }
  }
  let saved = 0
  let worth = 0
  for (const l of lots) {
    saved += l.left
    // De los meses sin dato (los últimos, o anteriores a la serie) no se inventa nada.
    const then = index.get(l.month)
    worth += then && l.month < last ? (l.left * then) / now : l.left
  }
  const rate = (now / before - 1) * 100
  return {
    saved,
    lost: Math.round(saved - worth),
    rate: Math.round(rate * 10) / 10,
    nextYear: Math.round(saved / (1 + rate / 100)),
    month: last,
  }
}

/** Un movimiento del extracto, con lo que la app propone. */
export const importRowSchema = movementSchema
export interface ImportPreview {
  movement: Movement
  /** Ya se importó este mismo movimiento. */
  known: boolean
  /** Hay uno igual (mismo día e importe) apuntado a mano. */
  similar: boolean
}
