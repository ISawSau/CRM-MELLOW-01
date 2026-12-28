/** Resumen de la semana (D-149): de lunes a domingo. */
export interface WeekSummary {
  from: string
  to: string
  currency: string
  reading: { seconds: number; pages: number; days: number; previous: number; finished: string[] }
  money: { income: number; expense: number; saved: number; missingRates: boolean }
  tasks: { done: number; pending: number; overdue: number }
  /** Lo rojo de las noticias. */
  news: { title: string; url: string; source: string }[]
  /** Lo que viene la semana que entra. */
  next: { date: string; title: string; kind: 'tarea' | 'suscripcion' }[]
}

/** El resumen se enseña el domingo y el lunes; el lunes, el de la semana que acabó. */
export function weekToShow(today: string): { from: string; to: string; fresh: boolean } {
  const day = new Date(`${today}T00:00:00Z`)
  const weekday = (day.getUTCDay() + 6) % 7
  // El domingo ya se ve la suya; los demás días, la anterior.
  const back = weekday === 6 ? 6 : weekday + 7
  const at = (n: number) => {
    const d = new Date(day)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }
  return { from: at(-back), to: at(-back + 6), fresh: weekday === 6 || weekday === 0 }
}
