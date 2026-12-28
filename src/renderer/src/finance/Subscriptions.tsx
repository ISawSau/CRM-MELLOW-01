import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import {
  CATEGORIES,
  PERIODS,
  SCOPES,
  type Period,
  type Scope,
  type Subscription,
} from '@shared/finance'
import { parseNumberEs } from '@shared/format'
import { t, tn } from '@shared/i18n'
import { CURRENCIES } from '@shared/profile'
import { call } from '../lib/ipc'
import { Alert } from '../ui/Alert'
import { useToast } from '../ui/Toast'
import { money, newId } from './hooks'
import { asText, SCOPE_LABELS } from './MovementForm'

const PERIOD_LABELS: Record<Period, string> = {
  semanal: 'Cada semana',
  mensual: 'Cada mes',
  trimestral: 'Cada 3 meses',
  semestral: 'Cada 6 meses',
  anual: 'Cada año',
}
const NOTIFY = [null, 0, 1, 3, 7, 14, 30] as const

function Form({
  initial,
  categories,
  onDone,
}: {
  initial: Subscription
  categories: string[]
  onDone: () => void
}) {
  const toast = useToast()
  const [d, setD] = useState(initial)
  const [amount, setAmount] = useState(initial.amount ? asText(initial.amount) : '')
  const [error, setError] = useState<string | null>(null)
  const set = (p: Partial<Subscription>) => setD((x) => ({ ...x, ...p }))
  const fail = () => toast.show(t('No se ha podido guardar.'), 'error')
  const send = (e: FormEvent) => {
    e.preventDefault()
    const n = parseNumberEs(amount)
    const cents = n === null ? 0 : Math.round(n * 100)
    if (!d.name.trim()) return setError(t('Escribe el nombre.'))
    if (cents < 1) return setError(t('Escribe un importe mayor que cero.'))
    if (!d.anchor) return setError(t('Elige una fecha.'))
    void call('finance:saveSubscription', { ...d, name: d.name.trim(), amount: cents })
      .then(onDone)
      .catch(fail)
  }
  return (
    <form className="mov-form" onSubmit={send} data-testid="sub-form">
      <div className="mov-fields">
        <label>
          <span>{t('Nombre')}</span>
          <input
            className="input"
            value={d.name}
            maxLength={100}
            onChange={(e) => set({ name: e.target.value })}
            data-testid="sub-name"
          />
        </label>
        <label className="mov-amount">
          <span>{t('Importe')}</span>
          <span className="mov-money">
            <input
              className="input num"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              data-testid="sub-amount"
            />
            <select
              className="input"
              value={d.currency}
              aria-label={t('Moneda')}
              onChange={(e) => set({ currency: e.target.value })}
            >
              {[...new Set([...CURRENCIES, d.currency])].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </span>
        </label>
        <label>
          <span>{t('Se paga')}</span>
          <select
            className="input"
            value={d.period}
            onChange={(e) => set({ period: e.target.value as Period })}
            data-testid="sub-period"
          >
            {PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(PERIOD_LABELS[p])}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('Un día de cobro')}</span>
          <input
            className="input"
            type="date"
            value={d.anchor}
            onChange={(e) => set({ anchor: e.target.value })}
            data-testid="sub-date"
          />
        </label>
        <label>
          <span>{t('Avisar')}</span>
          <select
            className="input"
            value={d.notifyDays ?? ''}
            onChange={(e) =>
              set({ notifyDays: e.target.value === '' ? null : Number(e.target.value) })
            }
          >
            {NOTIFY.map((n) => (
              <option key={n ?? 'no'} value={n ?? ''}>
                {n === null
                  ? t('No avisar')
                  : n === 0
                    ? t('El mismo día')
                    : tn(n, '{n} día antes', '{n} días antes')}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('Categoría')}</span>
          <input
            className="input"
            list="sub-categories"
            value={d.category}
            maxLength={60}
            onChange={(e) => set({ category: e.target.value })}
          />
          <datalist id="sub-categories">
            {[...new Set([...CATEGORIES.gasto.map((c) => t(c)), ...categories])].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label>
          <span>{t('De quién es')}</span>
          <select
            className="input"
            value={d.scope}
            onChange={(e) => set({ scope: e.target.value as Scope })}
          >
            {SCOPES.map((s) => (
              <option key={s} value={s}>
                {t(SCOPE_LABELS[s])}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={d.active}
          onChange={(e) => set({ active: e.target.checked })}
        />
        <span>{t('Activa')}</span>
      </label>
      {error && <Alert>{error}</Alert>}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" data-testid="sub-save">
          {t('Guardar')}
        </button>
        <button type="button" className="btn" onClick={onDone}>
          {t('Cancelar')}
        </button>
        {initial.name && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() =>
              void call('finance:removeSubscription', { id: d.id }).then(onDone).catch(fail)
            }
            data-testid="sub-delete"
          >
            {t('Borrar')}
          </button>
        )}
      </div>
    </form>
  )
}

/** Suscripciones: cuánto cuestan al año y cuándo se renuevan (D-145). */
export function Subscriptions({
  currency,
  today,
  scope,
  categories,
}: {
  currency: string
  today: string
  scope: Scope
  categories: string[]
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const data = useQuery({
    queryKey: ['finance', 'subscriptions'],
    queryFn: () => call('finance:subscriptions'),
  }).data
  if (!data) return <div aria-busy="true" />
  const days = (date: string) => Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
  const when = (date: string) => {
    const n = days(date)
    return n === 0 ? t('hoy') : n === 1 ? t('mañana') : tn(n, 'en {n} día', 'en {n} días')
  }
  return (
    <div className="fin-subs" data-testid="subscriptions">
      {data.items.length > 0 && (
        <dl className="fin-totals" data-testid="subs-total">
          <div>
            <dt>{t('Al año')}</dt>
            <dd className="num">{money(data.yearly, currency)}</dd>
          </div>
          <div>
            <dt>{t('Al mes, de media')}</dt>
            <dd className="num">{money(Math.round(data.yearly / 12), currency)}</dd>
          </div>
        </dl>
      )}
      {data.missingRates && (
        <p className="muted">
          {t('Falta el tipo de cambio de algún importe: se ve, pero aún no se suma.')}
        </p>
      )}
      {editing === 'new' ? (
        <Form
          initial={{
            id: newId(),
            name: '',
            amount: 0,
            currency,
            period: 'mensual',
            anchor: today,
            scope,
            category: '',
            notifyDays: 3,
            active: true,
          }}
          categories={categories}
          onDone={() => setEditing(null)}
        />
      ) : (
        <div className="form-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setEditing('new')}
            data-testid="sub-add"
          >
            + {t('Añadir suscripción')}
          </button>
        </div>
      )}
      {data.items.length === 0 && editing !== 'new' ? (
        <div className="empty">
          <h2>{t('Aún no hay suscripciones')}</h2>
          <p className="muted">
            {t('Apúntalas una vez y verás cuánto te cuestan al año. Te aviso antes de cada cobro.')}
          </p>
        </div>
      ) : (
        <ul className="fin-list">
          {data.items.map((x) =>
            editing === x.id ? (
              <li key={x.id} className="fin-editing">
                <Form initial={x} categories={categories} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <li key={x.id}>
                <button
                  type="button"
                  className="fin-item fin-sub"
                  data-off={!x.active || undefined}
                  onClick={() => setEditing(x.id)}
                  data-testid="subscription"
                >
                  <span className="fin-item-text">
                    <span>{x.name}</span>
                    <span className="faint">
                      {x.active
                        ? `${x.next.split('-').reverse().join('/')} · ${when(x.next)}`
                        : t('parada')}
                    </span>
                  </span>
                  <span className="fin-item-money num">
                    {money(x.amount, x.currency)}
                    <span className="faint">
                      {t(PERIOD_LABELS[x.period]).toLowerCase()}
                      {x.yearly !== null &&
                        x.period !== 'anual' &&
                        ` · ${t('{amount} al año', { amount: money(x.yearly, currency) })}`}
                    </span>
                  </span>
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  )
}
