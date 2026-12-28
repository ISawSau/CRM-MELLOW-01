import { useState } from 'react'
import { SCOPES, type FinanceSettings, type Fixed } from '@shared/finance'
import { parseNumberEs } from '@shared/format'
import { t } from '@shared/i18n'
import { call } from '../lib/ipc'
import { useToast } from '../ui/Toast'
import { money, newId } from './hooks'
import { asText, MovementForm, SCOPE_LABELS, TYPE_LABELS } from './MovementForm'

/** Ajustes de Finanzas: cuánto apartar, el objetivo, los fijos y el aviso. */
export function FinanceSettingsTab({
  settings,
  currency,
  today,
  categories,
}: {
  settings: FinanceSettings
  currency: string
  today: string
  categories: string[]
}) {
  const toast = useToast()
  const [name, setName] = useState(settings.goal.name)
  const [goal, setGoal] = useState(settings.goal.amount ? asText(settings.goal.amount) : '')
  const [adding, setAdding] = useState(false)
  const save = (p: Partial<FinanceSettings>) =>
    call('finance:setSettings', { ...settings, ...p }).catch(() =>
      toast.show(t('No se ha podido guardar.'), 'error'),
    )
  const saveGoal = () => {
    const n = goal.trim() ? parseNumberEs(goal) : null
    const amount = n && n > 0 ? Math.round(n * 100) : null
    if (name.trim() !== settings.goal.name || amount !== settings.goal.amount)
      void save({ goal: { name: name.trim(), amount } })
  }
  return (
    <div className="fin-settings">
      <section>
        <h2 className="panel-subtitle">{t('Ahorro')}</h2>
        <label className="fin-field">
          <span>{t('Quiero apartar este porcentaje de lo que ingreso')}</span>
          <select
            className="input"
            value={settings.savePercent}
            onChange={(e) => void save({ savePercent: Number(e.target.value) })}
            data-testid="finance-percent"
          >
            {[...new Set([0, 5, 10, 15, 20, 25, 30, 40, 50, settings.savePercent])]
              .sort((a, b) => a - b)
              .map((p) => (
                <option key={p} value={p}>
                  {p} %
                </option>
              ))}
          </select>
        </label>
        <label className="fin-field">
          <span>{t('Para qué ahorro')}</span>
          <input
            className="input"
            value={name}
            maxLength={80}
            placeholder={t('Mi tienda, un colchón…')}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveGoal}
            data-testid="finance-goal-name"
          />
        </label>
        <label className="fin-field">
          <span>{t('Cuánto necesito ({currency}, opcional)', { currency })}</span>
          <input
            className="input num"
            inputMode="decimal"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            onBlur={saveGoal}
            data-testid="finance-goal-amount"
          />
        </label>
        <label className="fin-field">
          <span>{t('Inflación con la que se mide')}</span>
          <select
            className="input"
            value={settings.inflation}
            onChange={(e) =>
              void save({ inflation: e.target.value as FinanceSettings['inflation'] })
            }
          >
            <option value="ES">{t('España')}</option>
            <option value="EA">{t('Zona euro')}</option>
          </select>
        </label>
      </section>

      <section>
        <h2 className="panel-subtitle">{t('Lo que se repite cada mes')}</h2>
        <p className="hint">
          {t('Alquiler, nómina, cuotas… Luego se añaden a cada mes de un toque.')}
        </p>
        <ul className="fin-fixed">
          {settings.fixed.map((f) => (
            <li key={f.id} data-testid="finance-fixed">
              <span>
                <strong>{f.concept || f.category || t(TYPE_LABELS[f.type])}</strong>
                <span className="faint">
                  {t(TYPE_LABELS[f.type])} · {t(SCOPE_LABELS[f.scope])} ·{' '}
                  {t('día {n}', { n: f.day })}
                </span>
              </span>
              <span className="num">{money(f.amount, f.currency)}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Quitar {title}', { title: f.concept || f.category })}
                onClick={() => void save({ fixed: settings.fixed.filter((x) => x.id !== f.id) })}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        {adding ? (
          <MovementForm
            initial={{
              id: newId(),
              date: today,
              type: 'gasto',
              amount: 0,
              currency,
              scope: settings.defaultScope,
              concept: '',
              category: '',
            }}
            categories={categories}
            submit={t('Añadir')}
            onCancel={() => setAdding(false)}
            onSave={async ({ date, ...m }) => {
              const fixed: Fixed = { ...m, day: Number(date.slice(8, 10)) }
              await save({ fixed: [...settings.fixed, fixed] })
              setAdding(false)
            }}
          />
        ) : (
          <button
            type="button"
            className="btn"
            onClick={() => setAdding(true)}
            data-testid="finance-add-fixed"
          >
            + {t('Añadir uno')}
          </button>
        )}
      </section>

      <section>
        <h2 className="panel-subtitle">{t('Aviso de cada mes')}</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.remind}
            onChange={(e) => void save({ remind: e.target.checked })}
            data-testid="finance-remind"
          />
          <span>{t('Avisarme para apuntar lo ingresado y lo gastado el mes que acaba')}</span>
        </label>
        {settings.remind && (
          <label className="fin-field">
            <span>{t('A partir del día')}</span>
            <select
              className="input"
              value={settings.remindDay}
              onChange={(e) => void save({ remindDay: Number(e.target.value) })}
            >
              {Array.from({ length: 28 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="hint">
          {t(
            'Sale una vez al día, con la app abierta, hasta que marques el mes como repasado. No enseña importes.',
          )}
        </p>
        <label className="fin-field">
          <span>{t('Al añadir, proponer que es de')}</span>
          <select
            className="input"
            value={settings.defaultScope}
            onChange={(e) =>
              void save({ defaultScope: e.target.value as FinanceSettings['defaultScope'] })
            }
          >
            {SCOPES.map((s) => (
              <option key={s} value={s}>
                {t(SCOPE_LABELS[s])}
              </option>
            ))}
          </select>
        </label>
      </section>

      <button
        type="button"
        className="btn"
        onClick={() =>
          void call('finance:exportCsv')
            .then((p) => p && toast.show(t('Exportado: {path}', { path: p })))
            .catch(() => toast.show(t('No se pudo exportar.'), 'error'))
        }
      >
        {t('Exportar CSV')}
      </button>
    </div>
  )
}
