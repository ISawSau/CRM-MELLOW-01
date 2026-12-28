import { useQuery } from '@tanstack/react-query'
import { intlLocale, t, tn } from '@shared/i18n'
import { durationLabel } from '../books/format'
import { money } from '../finance/hooks'
import { call } from '../lib/ipc'

/** Resumen de la semana, los domingos y los lunes (D-149). */
export function WeekCard() {
  const w = useQuery({ queryKey: ['week'], queryFn: () => call('week:summary') }).data
  const day = (iso: string, weekday = false) =>
    new Intl.DateTimeFormat(intlLocale(), {
      day: 'numeric',
      month: 'short',
      ...(weekday ? { weekday: 'short' } : {}),
      timeZone: 'UTC',
    }).format(new Date(`${iso}T00:00:00Z`))
  if (!w) return <section className="home-card" aria-busy="true" />
  const { reading: r, money: m, tasks } = w
  const diff = r.seconds - r.previous
  return (
    <section className="home-card week-card" data-testid="home-week">
      <div className="home-card-head">
        <h2 className="home-card-title">{t('Tu semana')}</h2>
        <span className="faint">
          {day(w.from)} – {day(w.to)}
        </span>
      </div>
      <dl className="week-facts">
        <div>
          <dt>{t('Lectura')}</dt>
          <dd>
            <strong>{durationLabel(r.seconds)}</strong>
            <span className="faint">
              {[
                tn(r.days, '{n} día', '{n} días'),
                r.previous > 0 &&
                  Math.abs(diff) >= 60 &&
                  (diff > 0
                    ? t('{time} más que la anterior', { time: durationLabel(diff) })
                    : t('{time} menos que la anterior', { time: durationLabel(-diff) })),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {r.finished.length > 0 && (
              <span>{t('Terminado: {list}', { list: r.finished.join(', ') })}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>{t('Dinero')}</dt>
          <dd>
            <strong className="num">
              {m.expense > 0 && '−'}
              {money(m.expense, w.currency)}
            </strong>
            <span className="faint">
              {t('ingresado {amount}', { amount: money(m.income, w.currency) })}
              {m.saved > 0 &&
                ` · ${t('apartado {amount}', { amount: money(m.saved, w.currency) })}`}
            </span>
          </dd>
        </div>
        <div>
          <dt>{t('Tareas')}</dt>
          <dd>
            <strong>{tn(tasks.done, '{n} hecha', '{n} hechas')}</strong>
            <span className="faint">
              {tn(tasks.pending, '{n} pendiente', '{n} pendientes')}
              {tasks.overdue > 0 && ` · ${tn(tasks.overdue, '{n} atrasada', '{n} atrasadas')}`}
            </span>
          </dd>
        </div>
      </dl>
      {w.news.length > 0 && (
        <>
          <h3 className="panel-subtitle">{t('Los peligros de la semana')}</h3>
          <ul className="news-brief">
            {w.news.map((n) => (
              <li key={n.url} data-level="peligro">
                <a href={n.url} target="_blank" rel="noreferrer noopener">
                  {n.title}
                </a>
                <span className="faint">{n.source}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {w.next.length > 0 && (
        <>
          <h3 className="panel-subtitle">{t('Lo que viene')}</h3>
          <ul className="week-next">
            {w.next.map((n, i) => (
              <li key={i}>
                <span className="faint num">{day(n.date, true)}</span>
                <span>
                  {n.title}
                  {n.kind === 'suscripcion' && <span className="faint"> · {t('suscripción')}</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
