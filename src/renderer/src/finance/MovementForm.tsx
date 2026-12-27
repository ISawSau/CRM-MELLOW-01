import { useState, type FormEvent } from 'react'
import {
  CATEGORIES,
  MOVEMENT_TYPES,
  SCOPES,
  type Movement,
  type MovementType,
} from '@shared/finance'
import { parseNumberEs } from '@shared/format'
import { getLocale, t } from '@shared/i18n'
import { CURRENCIES } from '@shared/profile'
import { Alert } from '../ui/Alert'

export const TYPE_LABELS: Record<MovementType, string> = {
  ingreso: 'Ingreso',
  gasto: 'Gasto',
  ahorro: 'Apartar',
  retirada: 'Sacar del ahorro',
}
export const SCOPE_LABELS: Record<Movement['scope'], string> = { personal: 'Personal', llc: 'LLC' }

/** Céntimos como se escriben en un campo («1234,5» o «1234.50» según el idioma). */
export const asText = (cents: number) =>
  (cents / 100).toFixed(cents % 100 ? 2 : 0).replace('.', getLocale() === 'en' ? '.' : ',')

/** Alta y edición de un movimiento: tipo, importe y poco más. */
export function MovementForm({
  initial,
  categories,
  submit,
  onSave,
  onCancel,
}: {
  /** Sin importe (0): uno nuevo. */
  initial: Movement
  categories: string[]
  submit: string
  onSave: (m: Movement) => Promise<unknown>
  onCancel?: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const [amount, setAmount] = useState(initial.amount ? asText(initial.amount) : '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<Movement>) => setDraft((d) => ({ ...d, ...p }))
  const saving = draft.type === 'ahorro' || draft.type === 'retirada'
  const own = [...CATEGORIES[draft.type].map((c) => t(c)), ...categories]

  const send = async (e: FormEvent) => {
    e.preventDefault()
    const n = parseNumberEs(amount)
    const cents = n === null ? 0 : Math.round(n * 100)
    if (cents < 1) return setError(t('Escribe un importe mayor que cero.'))
    if (!draft.date) return setError(t('Elige una fecha.'))
    setBusy(true)
    setError(null)
    try {
      await onSave({ ...draft, amount: cents, category: saving ? '' : draft.category.trim() })
    } catch {
      setError(t('No se ha podido guardar.'))
      setBusy(false)
    }
  }
  return (
    <form className="mov-form" onSubmit={(e) => void send(e)} data-testid="movement-form">
      <div className="segmented segmented-wrap" role="radiogroup" aria-label={t('Tipo')}>
        {MOVEMENT_TYPES.map((x) => (
          <button
            key={x}
            type="button"
            role="radio"
            aria-checked={draft.type === x}
            onClick={() => set({ type: x, category: '' })}
            data-testid={`mov-type-${x}`}
          >
            {t(TYPE_LABELS[x])}
          </button>
        ))}
      </div>
      <div className="mov-fields">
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
              data-testid="mov-amount"
            />
            <select
              className="input"
              value={draft.currency}
              aria-label={t('Moneda')}
              onChange={(e) => set({ currency: e.target.value })}
              data-testid="mov-currency"
            >
              {[...new Set([...CURRENCIES, draft.currency])].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </span>
        </label>
        <label>
          <span>{t('Fecha')}</span>
          <input
            className="input"
            type="date"
            value={draft.date}
            onChange={(e) => set({ date: e.target.value })}
            data-testid="mov-date"
          />
        </label>
        <label>
          <span>{t('Concepto')}</span>
          <input
            className="input"
            value={draft.concept}
            maxLength={200}
            onChange={(e) => set({ concept: e.target.value })}
            data-testid="mov-concept"
          />
        </label>
        {!saving && (
          <label>
            <span>{t('Categoría')}</span>
            <input
              className="input"
              list="mov-categories"
              value={draft.category}
              maxLength={60}
              onChange={(e) => set({ category: e.target.value })}
              data-testid="mov-category"
            />
            <datalist id="mov-categories">
              {[...new Set(own)].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
        )}
        <label>
          <span>{t('De quién es')}</span>
          <select
            className="input"
            value={draft.scope}
            onChange={(e) => set({ scope: e.target.value as Movement['scope'] })}
            data-testid="mov-scope"
          >
            {SCOPES.map((s) => (
              <option key={s} value={s}>
                {t(SCOPE_LABELS[s])}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy} data-testid="mov-save">
          {submit}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {t('Cancelar')}
          </button>
        )}
      </div>
    </form>
  )
}
