import { useState } from 'react'
import { intlLocale, t, tn } from '@shared/i18n'
import {
  inBarcelona,
  matchedText,
  NEWS_LEVELS,
  NEWS_REASONS,
  NEWS_SOURCES,
  newsHeadline,
  type NewsLevel,
  type NewsMark,
  type NewsRow,
  type NewsSettings,
} from '@shared/news'
import { useNav } from '../data/nav'
import { call } from '../lib/ipc'
import { Dialog } from '../ui/Dialog'
import { useToast } from '../ui/Toast'
import { LANG_LABELS, LEVEL_LABELS, SCOPE_LABELS, TOPIC_LABELS, TYPE_LABELS } from './labels'

const SOURCES = new Map(NEWS_SOURCES.map((s) => [s.id, s]))
const failed = () => t('No se ha podido guardar.')

/** Cambiar la marca de una noticia, o de todas las que digan lo mismo (D-143). */
function MarkDialog({
  n,
  settings,
  onClose,
}: {
  n: NewsRow
  settings: NewsSettings
  onClose: () => void
}) {
  const toast = useToast()
  const [level, setLevel] = useState<NewsLevel>(n.level)
  const [all, setAll] = useState(false)
  const [text, setText] = useState(() => matchedText(n.title) || n.title.slice(0, 120))
  const [error, setError] = useState(false)
  const save = () => {
    if (all && text.trim().length < 3) return setError(true)
    const mark: NewsMark = all
      ? { id: null, text: text.trim(), level }
      : { id: n.id, text: null, level }
    const same = (m: NewsMark) => m.id === mark.id && m.text === mark.text
    // Una marca para todas sustituye a la que tuviera solo esta.
    const marks = settings.marks.filter((m) => !same(m) && !(all && m.id === n.id))
    void call('news:setSettings', { ...settings, marks: [...marks, mark].slice(-300) })
      .then(onClose)
      .catch(() => toast.show(failed(), 'error'))
  }
  return (
    <Dialog title={t('Cambiar la marca')} onClose={onClose} testId="news-mark-dialog">
      <p className="muted">{newsHeadline(n)}</p>
      <div className="segmented segmented-wrap" role="radiogroup" aria-label={t('Nivel')}>
        {NEWS_LEVELS.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={level === l}
            onClick={() => setLevel(l)}
            data-testid={`mark-${l}`}
          >
            {t(LEVEL_LABELS[l])}
          </button>
        ))}
      </div>
      {/* Las notas oficiales se titulan todas igual: solo se cambia esta. */}
      {!n.decision && (
        <label className="check">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => setAll(e.target.checked)}
            data-testid="mark-all"
          />
          <span>{t('Marcar así todas las que digan:')}</span>
        </label>
      )}
      {all && (
        <>
          <input
            className="input"
            value={text}
            maxLength={120}
            aria-label={t('Palabras del titular')}
            onChange={(e) => setText(e.target.value)}
            data-testid="mark-text"
          />
          <p className="hint">
            {t('Cuanto más corto, más noticias cambia. No importan los acentos ni las mayúsculas.')}
          </p>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {t('Escribe al menos 3 letras.')}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={save} data-testid="mark-save">
          {t('Guardar')}
        </button>
        <button type="button" className="btn" onClick={onClose}>
          {t('Cancelar')}
        </button>
      </div>
    </Dialog>
  )
}

/** Apuntar una charla en Tareas. */
function TalkDialog({ n, onClose }: { n: NewsRow; onClose: () => void }) {
  const toast = useToast()
  const nav = useNav()
  const [title, setTitle] = useState(newsHeadline(n))
  const [date, setDate] = useState('')
  return (
    <Dialog title={t('Apuntar en Tareas')} onClose={onClose} testId="talk-dialog">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void call('news:addTalk', { id: n.id, title: title.trim(), date })
            .then((id) => {
              onClose()
              nav.openRecord('tarea', id)
            })
            .catch(() => toast.show(failed(), 'error'))
        }}
      >
        <label className="fin-field">
          <span>{t('Título')}</span>
          <input
            className="input"
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="fin-field">
          <span>{t('Día de la charla')}</span>
          <input
            className="input"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            data-testid="talk-date"
          />
        </label>
        <p className="hint">{t('Mira la fecha en la noticia. Te avisaré el día antes.')}</p>
        <div className="form-actions">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!title.trim() || !date}
            data-testid="talk-save"
          >
            {t('Apuntar')}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancelar')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

export function NewsItem({
  n,
  zone,
  settings,
  note,
}: {
  n: NewsRow
  zone: string
  settings: NewsSettings
  /** En «Guardadas»: la nota del usuario. */
  note?: string
}) {
  const toast = useToast()
  const [dialog, setDialog] = useState<'mark' | 'talk' | null>(null)
  const [others, setOthers] = useState(false)
  const [text, setText] = useState(note ?? '')
  const s = SOURCES.get(n.source)
  const title = newsHeadline(n)
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(intlLocale(), {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: zone,
      // En «Guardadas» no hay cabeceras por día.
      ...(note !== undefined ? { day: 'numeric', month: 'short', year: 'numeric' } : {}),
    }).format(new Date(iso))
  const lang = s && LANG_LABELS[s.lang]
  const book = n.source === 'libros'
  const act = (p: Promise<unknown>) => void p.catch(() => toast.show(failed(), 'error'))
  // En la parte austriaca son artículos, charlas y libros: no se marcan como peligro.
  return (
    <li
      className="news-item"
      data-level={n.type ? 'neutral' : n.level}
      data-type={n.type ?? undefined}
      data-testid="news-item"
    >
      <span className="news-level">
        {n.type ? (
          t(TYPE_LABELS[n.type])
        ) : (
          <button
            type="button"
            className="news-mark"
            title={t('Cambiar la marca')}
            onClick={() => setDialog('mark')}
            data-testid="news-mark"
          >
            {t(LEVEL_LABELS[n.level])}
          </button>
        )}
      </span>
      <div className="news-body">
        <a href={n.url} target="_blank" rel="noreferrer noopener" className="news-title">
          {title}
        </a>
        {title !== n.title && <span className="faint">{n.title}</span>}
        {n.type === 'charla' && inBarcelona(`${n.title} ${s?.name ?? ''}`) && (
          <strong className="news-near">{t('En Barcelona')}</strong>
        )}
        {!n.type && n.mine && <span className="news-reason">{t('La has marcado tú.')}</span>}
        {!n.type && n.reason && (
          <span className="news-reason">
            {n.maybe && <strong>{t('Se comenta, aún no es un hecho.')} </strong>}
            {t(NEWS_REASONS[n.reason]!)}
          </span>
        )}
        <span className="faint">
          {[
            // De los libros solo se sabe el año.
            book ? n.publishedAt.slice(0, 4) : fmt(n.publishedAt),
            book ? 'Open Library' : (s?.name ?? n.source),
            n.topic && t(TOPIC_LABELS[n.topic]),
            n.scope && t(SCOPE_LABELS[n.scope]),
            lang && !book && t(lang),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {n.others.length > 0 && (
          <button
            type="button"
            className="btn-link news-others-btn"
            aria-expanded={others}
            onClick={() => setOthers((o) => !o)}
            data-testid="news-others"
          >
            {tn(n.others.length, 'Lo cuenta {n} medio más', 'Lo cuentan {n} medios más')}
          </button>
        )}
        {others && (
          <ul className="news-others" data-testid="news-versions">
            {[n, ...n.others].map((o) => (
              <li key={o.id}>
                <strong>{SOURCES.get(o.source)?.name ?? o.source}</strong>
                <a href={o.url} target="_blank" rel="noreferrer noopener">
                  {newsHeadline(o)}
                </a>
                <span className="faint">{fmt(o.publishedAt)}</span>
              </li>
            ))}
          </ul>
        )}
        {note !== undefined && (
          <textarea
            className="input news-note"
            rows={2}
            maxLength={2000}
            placeholder={t('Tu nota…')}
            aria-label={t('Nota')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text !== note && act(call('news:save', { id: n.id, note: text }))}
            data-testid="news-note"
          />
        )}
      </div>
      <div className="news-actions">
        {n.type === 'charla' && (
          <button
            type="button"
            className="btn-link"
            onClick={() => setDialog('talk')}
            data-testid="news-talk"
          >
            {t('Apuntar')}
          </button>
        )}
        {!book && (
          <button
            type="button"
            className="icon-btn news-star"
            aria-pressed={n.saved}
            aria-label={n.saved ? t('Quitar de guardadas') : t('Guardar')}
            title={n.saved ? t('Quitar de guardadas') : t('Guardar')}
            onClick={() =>
              act(
                n.saved
                  ? call('news:unsave', { id: n.id })
                  : call('news:save', { id: n.id, note: '' }),
              )
            }
            data-testid="news-star"
          >
            {n.saved ? '★' : '☆'}
          </button>
        )}
      </div>
      {dialog === 'mark' && (
        <MarkDialog n={n} settings={settings} onClose={() => setDialog(null)} />
      )}
      {dialog === 'talk' && <TalkDialog n={n} onClose={() => setDialog(null)} />}
    </li>
  )
}
