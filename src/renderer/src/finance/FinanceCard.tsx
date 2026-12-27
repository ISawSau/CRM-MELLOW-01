import { todayIn } from '@shared/data/dates'
import { monthOf } from '@shared/finance'
import { intlLocale, t } from '@shared/i18n'
import { useTimeZone } from '../data/nav'
import { money, monthLabel, useFinanceEvents, useFinanceMonth, useFinanceSummary } from './hooks'

/** Tarjeta de Inicio: cómo va el mes y si toca repasar el anterior. */
export function FinanceCard({ onNavigate }: { onNavigate: (section: string) => void }) {
  useFinanceEvents()
  const month = monthOf(todayIn(useTimeZone()))
  const s = useFinanceSummary().data
  const d = useFinanceMonth(month).data
  return (
    <section className="home-card" data-testid="home-finance">
      <div className="home-card-head">
        <h2 className="home-card-title">{t('Este mes')}</h2>
        <button type="button" className="btn-link" onClick={() => onNavigate('finanzas')}>
          {t('Ver finanzas →')}
        </button>
      </div>
      {s && d && (
        <>
          <dl className="fin-totals fin-totals-small">
            {(
              [
                ['Ingresado', d.totals.income],
                ['Gastado', d.totals.expense],
                ['Queda', d.totals.left],
              ] as const
            ).map(([label, v]) => (
              <div key={label}>
                <dt>{t(label)}</dt>
                <dd className="num" data-negative={v < 0 || undefined}>
                  {money(v, s.currency)}
                </dd>
              </div>
            ))}
          </dl>
          {s.pending && (
            <button type="button" className="btn" onClick={() => onNavigate('finanzas')}>
              {t('Repasar {month}', { month: monthLabel(s.pending, intlLocale()) })}
            </button>
          )}
        </>
      )}
    </section>
  )
}
