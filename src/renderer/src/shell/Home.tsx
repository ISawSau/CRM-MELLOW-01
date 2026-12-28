import { useQuery, useQueryClient } from '@tanstack/react-query'
import { todayIn } from '@shared/data/dates'
import { weekToShow } from '@shared/week'
import { WeekCard } from './WeekCard'
import { NewsCard } from '../news/NewsCard'
import { FinanceCard } from '../finance/FinanceCard'
import { ReadingCard } from '../books/ReadingStats'
import { useState } from 'react'
import { parseFieldConfig, type FieldDef } from '@shared/data/fields'
import type { RecordRow } from '@shared/data/records'
import { useFields, useRecords } from '../data/hooks'
import { useNav, useProfile, useTimeZone } from '../data/nav'
import { DEFAULT_HOME_LAYOUT, HOME_CARD_LABELS, HOME_CARDS, type HomeCard } from '@shared/home'
import { call, IpcCallError } from '../lib/ipc'
import { useToast } from '../ui/Toast'
import { t } from '@shared/i18n'

const RECENT = {
  filters: [],
  match: 'all' as const,
  sorts: [{ fieldId: 'updatedAt', dir: 'desc' } as const],
}

const byKey = (fields: FieldDef[] | undefined, key: string) => fields?.find((f) => f.key === key)

function RecordList({ rows, empty, entity }: { rows: RecordRow[]; empty: string; entity: string }) {
  const nav = useNav()
  if (rows.length === 0) return <p className="faint">{empty}</p>
  return (
    <ul className="home-list">
      {rows.map((r) => (
        <li key={r.id}>
          <button type="button" className="home-item" onClick={() => nav.openRecord(entity, r.id)}>
            {r.title}
          </button>
        </li>
      ))}
    </ul>
  )
}

function TasksCard({ onNavigate }: { onNavigate: (section: string) => void }) {
  const fields = useFields('tarea')
  const due = byKey(fields.data, 'fecha_limite')
  const estado = byKey(fields.data, 'estado')
  const doneIds =
    estado?.type === 'select'
      ? parseFieldConfig('select', estado.config)
          .options.filter((o) => o.done)
          .map((o) => o.id)
      : []
  const base =
    estado && doneIds.length ? [{ fieldId: estado.id, op: 'none_of' as const, value: doneIds }] : []
  const q = (op: 'today' | 'before_today') => ({
    filters: due ? [{ fieldId: due.id, op, value: null }, ...base] : [],
    match: 'all' as const,
    sorts: due ? [{ fieldId: due.id, dir: 'asc' as const }] : [],
  })
  const today = useRecords('tarea', q('today'))
  const overdue = useRecords('tarea', q('before_today'))
  const ready = !!due
  return (
    <section className="home-card" data-testid="home-tasks">
      <div className="home-card-head">
        <h2 className="home-card-title">{t('Tareas')}</h2>
        <button type="button" className="btn-link" onClick={() => onNavigate('tareas')}>
          {t('Ver tareas →')}
        </button>
      </div>
      <h3 className="panel-subtitle">
        {t('Atrasadas')} · {ready ? (overdue.data?.length ?? 0) : 0}
      </h3>
      <RecordList
        rows={ready ? (overdue.data ?? []).slice(0, 6) : []}
        empty={t('Nada atrasado.')}
        entity="tarea"
      />
      <h3 className="panel-subtitle">
        {t('Hoy')} · {ready ? (today.data?.length ?? 0) : 0}
      </h3>
      <RecordList
        rows={ready ? (today.data ?? []).slice(0, 6) : []}
        empty={t('Nada para hoy.')}
        entity="tarea"
      />
    </section>
  )
}

function NotesCard({ onNavigate }: { onNavigate: (section: string) => void }) {
  const nFields = useFields('nota')
  const notes = useRecords('nota', RECENT)
  const fijada = byKey(nFields.data, 'fijada')
  const nt = notes.data ?? []
  const pinned = fijada ? nt.filter((r) => r.values[fijada.id] === true).slice(0, 6) : []
  return (
    <section className="home-card" data-testid="home-notes">
      <div className="home-card-head">
        <h2 className="home-card-title">{t('Notas recientes')}</h2>
        <button type="button" className="btn-link" onClick={() => onNavigate('notas')}>
          {t('Ver notas →')}
        </button>
      </div>
      <RecordList rows={nt.slice(0, 6)} empty={t('Aún no hay notas.')} entity="nota" />
      {pinned.length > 0 && (
        <>
          <h3 className="panel-subtitle">{t('Fijadas')}</h3>
          <RecordList rows={pinned} empty="" entity="nota" />
        </>
      )}
    </section>
  )
}

function HomeCardView({ id, onNavigate }: { id: HomeCard; onNavigate: (s: string) => void }) {
  switch (id) {
    case 'semana':
      return <WeekCard />
    case 'lectura':
      return <ReadingCard onNavigate={onNavigate} />
    case 'tareas':
      return <TasksCard onNavigate={onNavigate} />
    case 'noticias':
      return <NewsCard onNavigate={onNavigate} />
    case 'finanzas':
      return <FinanceCard onNavigate={onNavigate} />
    case 'notas':
      return <NotesCard onNavigate={onNavigate} />
  }
}

/** Inicio (SPEC §7.1): lo de hoy en unas pocas tarjetas, que se ordenan o se quitan. */
export function Home({ onNavigate }: { onNavigate: (section: string) => void }) {
  const profile = useProfile()
  const qc = useQueryClient()
  const toast = useToast()
  const layoutQ = useQuery({
    queryKey: ['data', 'home', 'layout'],
    queryFn: () => call('home:layout'),
  })
  const [editing, setEditing] = useState(false)
  const weekend = weekToShow(todayIn(useTimeZone())).fresh
  const name = profile.data?.name.trim()
  const photo = profile.data?.photo
  const cards = layoutQ.data?.cards ?? DEFAULT_HOME_LAYOUT.cards
  const hidden = HOME_CARDS.filter((c) => !cards.includes(c))

  const save = (next: HomeCard[] | null) =>
    call('home:setLayout', { layout: next === null ? null : { cards: next } })
      .then((l) => qc.setQueryData(['data', 'home', 'layout'], l))
      .catch((e: unknown) =>
        toast.show(e instanceof IpcCallError ? e.message : t('No se ha podido guardar.'), 'error'),
      )
  const move = (i: number, d: -1 | 1) => {
    const next = [...cards]
    const [it] = next.splice(i, 1)
    next.splice(i + d, 0, it!)
    void save(next)
  }

  return (
    <div className="page page-wide" data-testid="page-inicio">
      <div className="section-head section-head-actions">
        <div className="home-hello">
          {photo && <img src={photo} alt="" className="avatar" />}
          <h1 className="title">
            {name ? t('Hola, {name}', { name: name.split(' ')[0] ?? '' }) : t('Inicio')}
          </h1>
        </div>
        <button
          type="button"
          className={editing ? 'btn btn-primary' : 'btn'}
          onClick={() => setEditing(!editing)}
          data-testid="home-customize"
        >
          {editing ? t('Listo') : t('Personalizar')}
        </button>
      </div>

      {editing && (
        <div className="home-editor" data-testid="home-editor">
          <p className="muted">
            {t('Ordena o quita tarjetas con los botones de cada una, y añade las que falten.')}
          </p>
          <div className="form-actions">
            {hidden.map((c) => (
              <button
                key={c}
                type="button"
                className="btn"
                onClick={() => void save([...cards, c])}
              >
                + {t(HOME_CARD_LABELS[c])}
              </button>
            ))}
            <button type="button" className="btn-link" onClick={() => void save(null)}>
              {t('Restablecer Inicio')}
            </button>
          </div>
        </div>
      )}

      {cards.length === 0 && (
        <div className="empty">
          <h2>{t('Inicio vacío')}</h2>
          <p className="muted">{t('Pulsa «Personalizar» para añadir tarjetas.')}</p>
        </div>
      )}
      <div className="home-grid">
        {cards.map((id, i) => {
          // El resumen de la semana solo sale el domingo y el lunes.
          if (id === 'semana' && !editing && !weekend) return null
          const label = t(HOME_CARD_LABELS[id])
          return (
            <div
              key={id}
              className="home-item-cell"
              data-wide={id === 'lectura' || id === 'semana' || undefined}
            >
              {editing && (
                <div className="home-item-tools" role="group" aria-label={label}>
                  <span className="faint">{label}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t('Subir {label}', { label })}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t('Bajar {label}', { label })}
                    disabled={i === cards.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t('Quitar {label}', { label })}
                    onClick={() => void save(cards.filter((c) => c !== id))}
                  >
                    ×
                  </button>
                </div>
              )}
              <HomeCardView id={id} onNavigate={onNavigate} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
