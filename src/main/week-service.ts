import { newsHeadline, NEWS_SOURCES } from '@shared/news'
import { nextCharge } from '@shared/finance'
import { parseFieldConfig } from '@shared/data/fields'
import { localDateOf, shiftDate, todayIn } from '@shared/data/dates'
import type { Filter } from '@shared/data/views'
import { weekToShow, type WeekSummary } from '@shared/week'
import type { BooksService } from './books/books-service'
import type { FinanceService } from './finance/finance-service'
import type { NewsService } from './news/news-service'
import type { VaultService } from './vault/vault-service'

/** Junta lo de la semana de cada parte de la app (D-149). Solo lee. */
export class WeekService {
  constructor(
    private readonly vault: VaultService,
    private readonly books: BooksService,
    private readonly finance: FinanceService,
    private readonly news: NewsService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private today(): string {
    return todayIn(this.vault.data.getProfile().timeZone, this.now())
  }

  /** ¿Es domingo y hay algo que contar? Para el aviso. */
  ready(): boolean {
    const today = this.today()
    const { to } = weekToShow(today)
    if (to !== today) return false
    const s = this.summary()
    return s.reading.seconds > 0 || s.money.income + s.money.expense > 0 || s.tasks.done > 0
  }

  summary(): WeekSummary {
    const today = this.today()
    const { from, to } = weekToShow(today)
    const data = this.vault.data
    const zone = data.getProfile().timeZone
    const inside = (d: string) => d >= from && d <= to

    const stats = this.books.stats()
    const week = stats.days.filter((d) => inside(d.day))
    const previous = stats.days.filter((d) => d.day >= shiftDate(from, -7) && d.day < from)
    const sum = (list: { seconds: number }[]) => list.reduce((n, d) => n + d.seconds, 0)
    const ended = data.listFields('libro').find((f) => f.key === 'terminado')?.id ?? ''
    const finished = data
      .query('libro', { filters: [] })
      .filter((r) => inside(String(r.values[ended] ?? '')))
      .map((r) => r.title)

    const fields = data.listFields('tarea')
    const due = fields.find((f) => f.key === 'fecha_limite')?.id ?? ''
    const estado = fields.find((f) => f.key === 'estado')
    const done =
      estado?.type === 'select'
        ? parseFieldConfig('select', estado.config)
            .options.filter((o) => o.done)
            .map((o) => o.id)
        : []
    const open: Filter[] =
      estado && done.length ? [{ fieldId: estado.id, op: 'none_of', value: done }] : []
    const tasks = data.query('tarea', { filters: [] })
    const pending = data.query('tarea', { filters: open })
    const date = (r: { values: Record<string, unknown> }) => String(r.values[due] ?? '')
    // Lo que viene: los 7 días siguientes.
    const start = to >= today ? shiftDate(to, 1) : today
    const until = shiftDate(start, 6)

    const list = this.news.list().items
    return {
      from,
      to,
      currency: data.getProfile().currency,
      reading: {
        seconds: sum(week),
        pages: week.reduce((n, d) => n + d.pages, 0),
        days: week.filter((d) => d.seconds >= 60).length,
        previous: sum(previous),
        finished,
      },
      money: this.finance.between(from, to),
      tasks: {
        done: tasks.filter(
          (r) =>
            estado &&
            done.includes(String(r.values[estado.id] ?? '')) &&
            inside(localDateOf(r.updatedAt, zone)),
        ).length,
        pending: pending.length,
        overdue: pending.filter((r) => date(r) && date(r) < today).length,
      },
      news: list
        .filter(
          (n) =>
            n.level === 'peligro' &&
            n.section !== 'austriaca' &&
            inside(localDateOf(n.publishedAt, zone)),
        )
        .slice(0, 5)
        .map((n) => ({
          title: newsHeadline(n),
          url: n.url,
          source: NEWS_SOURCES.find((s) => s.id === n.source)?.name ?? n.source,
        })),
      next: [
        ...pending
          .filter((r) => date(r) >= start && date(r) <= until)
          .map((r) => ({ date: date(r), title: r.title, kind: 'tarea' as const })),
        ...this.finance
          .subscriptions()
          .items.filter((x) => x.active)
          .map((x) => ({
            date: nextCharge(x.anchor, x.period, start),
            title: x.name,
            kind: 'suscripcion' as const,
          }))
          .filter((x) => x.date <= until),
      ]
        .sort((a, b) => (a.date < b.date ? -1 : 1))
        .slice(0, 12),
    }
  }
}
