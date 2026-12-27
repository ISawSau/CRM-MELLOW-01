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
  /** Fijos que aún no están en este mes. */
  pendingFixed: number
}

export interface FinanceSummary {
  currency: string
  /** Meses con algo, del más reciente al más antiguo (hasta 60). */
  months: MonthTotals[]
  /** Ahorrado en total. */
  savedTotal: number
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
