import { useEffect, useState } from 'react'
import { shiftMonth, todayIn } from '@shared/data/dates'
import {
  monthOf,
  monthsToGoal,
  SCOPES,
  type FinanceSettings,
  type FinanceSummary,
  type Movement,
  type Scope,
} from '@shared/finance'
import { formatNumber } from '@shared/format'
import { intlLocale, t, tn } from '@shared/i18n'
import { useProfile, useTimeZone } from '../data/nav'
import { call, IpcCallError } from '../lib/ipc'
import { useToast } from '../ui/Toast'
import { FinanceSettingsTab } from './FinanceSettingsTab'
import { History } from './History'
import { ImportCsv } from './ImportCsv'
import { Subscriptions } from './Subscriptions'
import {
  money,
  monthLabel,
  newId,
  toMovement,
  useFinanceEvents,
  useFinanceMonth,
  useFinanceSettings,
  useFinanceSummary,
} from './hooks'
import { MovementForm, SCOPE_LABELS, TYPE_LABELS } from './MovementForm'

type Tab = 'mes' | 'suscripciones' | 'historial' | 'ajustes'
const TABS: [Tab, string][] = [
  ['mes', 'Mes'],
  ['suscripciones', 'Suscripciones'],
  ['historial', 'Historial'],
  ['ajustes', 'Ajustes'],
]

/** Cuánto hay ahorrado y cuánto falta para el objetivo. */
function Savings({ summary, settings }: { summary: FinanceSummary; settings: FinanceSettings }) {
  const { amount, name } = settings.goal
  const inf = summary.inflation
  const cur = summary.currency
  const left = monthsToGoal(summary.savedTotal, amount, summary.months)
  return (
    <section className="fin-goal" data-testid="finance-savings">
      <span className="faint">{name ? t('Ahorro · {name}', { name }) : t('Ahorro')}</span>
      <strong className="num">
        {money(summary.savedTotal, summary.currency)}
        {amount ? ` / ${money(amount, summary.currency)}` : ''}
      </strong>
      {amount !== null && (
        <>
          <span className="book-bar" aria-hidden="true">
            <span
              style={{
                width: `${Math.min(100, Math.max(0, (summary.savedTotal / amount) * 100))}%`,
              }}
            />
          </span>
          <span className="faint">
            {left === 0
              ? t('¡Objetivo conseguido!')
              : left
                ? tn(left, 'A este ritmo, {n} mes más.', 'A este ritmo, {n} meses más.')
                : t('Con un par de meses apuntados te diré cuánto falta.')}
          </span>
        </>
      )}
      {inf && inf.saved > 0 && (
        <div className="fin-inflation" data-testid="finance-inflation">
          {inf.lost > 0 && (
            <span>
              {t('La inflación ya le ha quitado {amount} de poder de compra.', {
                amount: money(inf.lost, cur),
              })}
            </span>
          )}
          <span className="faint">
            {t(
              'Con los precios subiendo un {n} % al año, dentro de un año comprará como {amount}.',
              {
                n: formatNumber(inf.rate, 1),
                amount: money(inf.nextYear, cur),
              },
            )}
          </span>
        </div>
      )}
    </section>
  )
}

/** Finanzas (fase 18, D-138): el mes, el historial y los ajustes. */
export function FinancePage() {
  useFinanceEvents()
  const toast = useToast()
  const profile = useProfile()
  const today = todayIn(useTimeZone())
  const [tab, setTab] = useState<Tab>('mes')
  const [month, setMonth] = useState(() => monthOf(today))
  const [scope, setScope] = useState<Scope | null>(null)
  const [editing, setEditing] = useState<Movement | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const summary = useFinanceSummary(scope).data
  const settings = useFinanceSettings().data
  const detail = useFinanceMonth(month, scope).data

  // Los tipos de cambio que falten, al entrar.
  const missing = summary?.missingRates
  useEffect(() => {
    if (missing) void call('finance:refreshRates').catch(() => {})
  }, [missing])
  // Y la inflación oficial, para medir el ahorro.
  useEffect(() => {
    void call('markets:refreshInflation').catch(() => {})
  }, [])

  if (!summary || !settings || !detail || !profile.data)
    return <div className="page" aria-busy="true" />

  const cur = summary.currency
  const fail = (e: unknown) =>
    toast.show(e instanceof IpcCallError ? e.message : t('No se ha podido guardar.'), 'error')
  const tt = detail.totals
  const save = async (m: Movement) => {
    await call('finance:save', toMovement(m))
    // Si es de otro mes, se va allí para verlo.
    setMonth(monthOf(m.date))
    setEditing(null)
  }
  const remove = (m: Movement) =>
    void call('finance:remove', { id: m.id })
      .then(() => {
        setEditing(null)
        toast.show(t('Movimiento borrado.'))
      })
      .catch(fail)
  const fresh = (): Movement => ({
    id: newId(),
    date: month === monthOf(today) ? today : `${month}-01`,
    type: 'gasto',
    amount: 0,
    currency: cur,
    scope: scope ?? settings.defaultScope,
    concept: '',
    category: '',
  })
  const toSave = detail.target - tt.saved

  return (
    <div className="page page-wide finance" data-testid="page-finanzas">
      <div className="section-head section-head-actions">
        <h1 className="title">{t('Finanzas')}</h1>
        <div className="segmented" role="group" aria-label={t('De quién es')}>
          {([null, ...SCOPES] as const).map((s) => (
            <button
              key={s ?? 'todo'}
              type="button"
              aria-pressed={scope === s}
              onClick={() => setScope(s)}
              data-testid={`finance-scope-${s ?? 'todo'}`}
            >
              {s ? t(SCOPE_LABELS[s]) : t('Todo')}
            </button>
          ))}
        </div>
      </div>

      {summary.pending && (
        <div className="fin-reminder" role="status" data-testid="finance-reminder">
          <span>
            {t('¿Está todo lo de {month}?', { month: monthLabel(summary.pending, intlLocale()) })}
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setTab('mes')
              setMonth(summary.pending!)
            }}
          >
            {t('Repasarlo')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              void call('finance:setDone', { month: summary.pending!, done: true }).catch(fail)
            }
            data-testid="finance-reminder-done"
          >
            {t('Ya está')}
          </button>
        </div>
      )}

      <div className="tabs" role="tablist" aria-label={t('Finanzas')}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            data-testid={`finance-tab-${id}`}
          >
            {t(label)}
          </button>
        ))}
      </div>

      {summary.missingRates && (
        <p className="muted" role="status">
          {t('Falta el tipo de cambio de algún importe: se ve, pero aún no se suma.')}
        </p>
      )}

      {tab === 'historial' ? (
        <History
          summary={summary}
          current={monthOf(today)}
          onOpen={(m) => {
            setMonth(m)
            setTab('mes')
          }}
        />
      ) : tab === 'suscripciones' ? (
        <Subscriptions
          currency={cur}
          today={today}
          scope={scope ?? settings.defaultScope}
          categories={summary.categories}
        />
      ) : tab === 'ajustes' ? (
        <FinanceSettingsTab
          settings={settings}
          currency={cur}
          today={today}
          categories={summary.categories}
        />
      ) : (
        <>
          <div className="fin-month">
            <button
              type="button"
              className="icon-btn"
              aria-label={t('Mes anterior')}
              onClick={() => setMonth(shiftMonth(month, -1))}
              data-testid="finance-prev"
            >
              ←
            </button>
            <h2 data-testid="finance-month">{monthLabel(month, intlLocale())}</h2>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('Mes siguiente')}
              onClick={() => setMonth(shiftMonth(month, 1))}
              data-testid="finance-next"
            >
              →
            </button>
          </div>

          <dl className="fin-totals" data-testid="finance-totals">
            {(
              [
                ['Ingresado', tt.income],
                ['Gastado', tt.expense],
                ['Apartado', tt.saved],
                ['Queda', tt.left],
              ] as const
            ).map(([label, v]) => (
              <div key={label}>
                <dt>{t(label)}</dt>
                <dd className="num" data-negative={v < 0 || undefined}>
                  {money(v, cur)}
                </dd>
              </div>
            ))}
          </dl>

          {settings.savePercent > 0 && tt.income > 0 && (
            <p className="muted" data-testid="finance-target">
              {toSave > 0
                ? t('Para apartar el {n} % de lo ingresado faltan {amount}.', {
                    n: settings.savePercent,
                    amount: money(toSave, cur),
                  })
                : t('Ya has apartado el {n} % de lo ingresado.', { n: settings.savePercent })}
            </p>
          )}

          {editing === 'new' ? (
            <MovementForm
              initial={fresh()}
              categories={summary.categories}
              submit={t('Añadir')}
              onSave={save}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setEditing('new')}
                data-testid="finance-add"
              >
                + {t('Añadir movimiento')}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setImporting(true)}
                data-testid="finance-import"
              >
                {t('Subir extracto (CSV)')}
              </button>
              {detail.pendingFixed > 0 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void call('finance:addFixed', { month }).catch(fail)}
                  data-testid="finance-fixed-add"
                >
                  {tn(detail.pendingFixed, 'Añadir {n} fijo', 'Añadir {n} fijos')}
                </button>
              )}
            </div>
          )}

          {importing && (
            <ImportCsv
              currency={cur}
              categories={summary.categories}
              defaultScope={scope ?? settings.defaultScope}
              onClose={(m) => {
                setImporting(false)
                if (m) setMonth(m)
              }}
            />
          )}

          <div className="fin-columns">
            <section>
              {detail.movements.length === 0 ? (
                <div className="empty">
                  <h2>{t('Nada apuntado este mes')}</h2>
                  <p className="muted">
                    {t(
                      'Con lo que has ingresado y una cifra de lo gastado ya basta; el detalle es opcional.',
                    )}
                  </p>
                </div>
              ) : (
                <ul className="fin-list" data-testid="finance-list">
                  {detail.movements.map((m) =>
                    typeof editing === 'object' && editing?.id === m.id ? (
                      <li key={m.id} className="fin-editing">
                        <MovementForm
                          initial={m}
                          categories={summary.categories}
                          submit={t('Guardar')}
                          onSave={save}
                          onCancel={() => setEditing(null)}
                        />
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => remove(m)}
                          data-testid="mov-delete"
                        >
                          {t('Borrar')}
                        </button>
                      </li>
                    ) : (
                      <li key={m.id}>
                        <button
                          type="button"
                          className="fin-item"
                          onClick={() => setEditing(m)}
                          data-testid="movement"
                        >
                          <span className="faint num">{m.date.slice(8, 10)}</span>
                          <span className="fin-item-text">
                            <span>{m.concept || m.category || t(TYPE_LABELS[m.type])}</span>
                            <span className="faint">
                              {[
                                m.concept && m.category ? m.category : null,
                                m.concept || m.category ? null : t(SCOPE_LABELS[m.scope]),
                                scope === null && (m.concept || m.category)
                                  ? t(SCOPE_LABELS[m.scope])
                                  : null,
                                m.type === 'ahorro' || m.type === 'retirada'
                                  ? t(TYPE_LABELS[m.type])
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </span>
                          <span className="fin-item-money num" data-type={m.type}>
                            {m.type === 'ingreso' ? '+' : m.type === 'retirada' ? '' : '−'}
                            {money(m.amount, m.currency)}
                            {m.currency !== cur && m.base !== null && (
                              <span className="faint">{money(m.base, cur)}</span>
                            )}
                          </span>
                        </button>
                      </li>
                    ),
                  )}
                </ul>
              )}
              <label className="check fin-done">
                <input
                  type="checkbox"
                  checked={detail.done}
                  onChange={(e) =>
                    void call('finance:setDone', { month, done: e.target.checked }).catch(fail)
                  }
                  data-testid="finance-done"
                />
                <span>{t('Mes repasado: está todo')}</span>
              </label>
            </section>

            <aside>
              <Savings summary={summary} settings={settings} />
              {detail.byCategory.length > 0 && (
                <section className="fin-categories" data-testid="finance-categories">
                  <h2 className="panel-subtitle">{t('En qué se va')}</h2>
                  <ul>
                    {detail.byCategory.map((c) => (
                      <li key={c.category}>
                        <span>{c.category || t('Sin categoría')}</span>
                        <span className="num">{money(c.amount, cur)}</span>
                        <span className="book-bar" aria-hidden="true">
                          <span
                            style={{
                              width: `${(c.amount / detail.byCategory[0]!.amount) * 100}%`,
                            }}
                          />
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  )
}
