import type { FinanceSummary, MonthTotals } from '@shared/finance'
import { shiftMonth } from '@shared/data/dates'
import { intlLocale, t } from '@shared/i18n'
import { money, monthLabel } from './hooks'

const SHOWN = 12

/** Los últimos 12 meses hasta `last`, también los vacíos. */
export function lastMonths(months: MonthTotals[], last: string): MonthTotals[] {
  const by = new Map(months.map((m) => [m.month, m]))
  return Array.from({ length: SHOWN }, (_, i) => {
    const month = shiftMonth(last, i - SHOWN + 1)
    return by.get(month) ?? { month, income: 0, expense: 0, saved: 0, left: 0, count: 0 }
  })
}

/** Historial: ingresos y gastos de los últimos 12 meses y la tabla de todos. */
export function History({
  summary,
  current,
  onOpen,
}: {
  summary: FinanceSummary
  current: string
  onOpen: (month: string) => void
}) {
  const list = lastMonths(summary.months, current)
  const max = Math.max(1, ...list.flatMap((m) => [m.income, m.expense]))
  const h = (v: number) => Math.round((v / max) * 120)
  const W = 48
  return (
    <div className="fin-history" data-testid="finance-history">
      <div className="fin-legend">
        <span data-kind="income">{t('Ingresado')}</span>
        <span data-kind="expense">{t('Gastado')}</span>
      </div>
      <svg
        className="fin-chart"
        viewBox={`0 0 ${W * SHOWN} 150`}
        role="img"
        aria-label={t('Ingresos y gastos de los últimos 12 meses')}
      >
        <line x1="0" x2={W * SHOWN} y1="126" y2="126" className="fin-axis" />
        {list.map((m, i) => (
          <g key={m.month}>
            <title>
              {`${monthLabel(m.month, intlLocale())} · ${t('Ingresado')}: ${money(m.income, summary.currency)} · ${t('Gastado')}: ${money(m.expense, summary.currency)}`}
            </title>
            <rect x={i * W} y="0" width={W} height="150" fill="transparent" />
            <rect
              className="fin-bar-income"
              x={i * W + 8}
              y={126 - h(m.income)}
              width="14"
              height={h(m.income)}
              rx="2"
            />
            <rect
              className="fin-bar-expense"
              x={i * W + 25}
              y={126 - h(m.expense)}
              width="14"
              height={h(m.expense)}
              rx="2"
            />
            <text x={i * W + W / 2} y="144" textAnchor="middle" className="fin-tick">
              {monthLabel(m.month, intlLocale(), true)}
            </text>
          </g>
        ))}
      </svg>
      {summary.months.length === 0 ? (
        <p className="muted">{t('Aún no hay nada apuntado.')}</p>
      ) : (
        <div className="fin-table-wrap">
          <table className="fin-table">
            <thead>
              <tr>
                <th>{t('Mes')}</th>
                <th>{t('Ingresado')}</th>
                <th>{t('Gastado')}</th>
                <th>{t('Apartado')}</th>
                <th>{t('Queda')}</th>
              </tr>
            </thead>
            <tbody>
              {summary.months.map((m) => (
                <tr key={m.month} data-testid="finance-month-row">
                  <th>
                    <button type="button" className="btn-link" onClick={() => onOpen(m.month)}>
                      {monthLabel(m.month, intlLocale())}
                    </button>
                  </th>
                  <td className="num">{money(m.income, summary.currency)}</td>
                  <td className="num">{money(m.expense, summary.currency)}</td>
                  <td className="num">{money(m.saved, summary.currency)}</td>
                  <td className="num" data-negative={m.left < 0 || undefined}>
                    {money(m.left, summary.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
