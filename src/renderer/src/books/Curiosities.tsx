import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import type { ReadingCuriosities } from '@shared/books'
import { formatNumber } from '@shared/format'
import { intlLocale, t, tn } from '@shared/i18n'
import { call } from '../lib/ipc'
import { Dialog } from '../ui/Dialog'
import { useToast } from '../ui/Toast'
import { prepareText } from './book-text'
import { durationLabel } from './format'
import { useReaderUrl } from './hooks'

function Bars({ values, labels, title }: { values: number[]; labels: string[]; title: string }) {
  const max = Math.max(...values, 1)
  return (
    <figure className="curious-bars">
      <figcaption>{title}</figcaption>
      <div className="curious-plot">
        {values.map((v, i) => (
          <span key={i} className="curious-col" title={`${labels[i]}: ${durationLabel(v)}`}>
            <span className="curious-bar" style={{ height: `${Math.round((v / max) * 100)}%` }} />
          </span>
        ))}
      </div>
      <div className="curious-labels faint" aria-hidden="true">
        {labels.map((l, i) => (
          <span key={i}>{values.length === 24 && i % 6 !== 0 ? '' : l}</span>
        ))}
      </div>
    </figure>
  )
}

const SHOWN = 8

/** Horas de cada libro, y cuáles cuentan para la media de páginas por hora (D-150). */
function Spent({ books, measuring }: { books: ReadingCuriosities['spent']; measuring: boolean }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [all, setAll] = useState(false)
  const set = (recordId: string, counts: boolean) =>
    call('books:setCounts', { recordId, counts })
      .then(() => qc.invalidateQueries({ queryKey: ['books', 'curiosities'] }))
      .catch(() => toast.show(t('No se ha podido guardar.'), 'error'))
  return (
    <>
      <h3 className="panel-subtitle">{t('Tiempo en cada libro')}</h3>
      <p className="faint">
        {t('Desmarca los que no quieras en tu media. Sus horas se conservan.')}
      </p>
      <p className="faint">
        {t(
          '«ppm» son palabras por minuto. Las páginas son las del PDF o, en los demás libros, de unas 300 palabras.',
        )}
      </p>
      {measuring && (
        <p className="muted" role="status">
          {t('Contando las palabras de tus libros, solo esta vez…')}
        </p>
      )}
      <ul className="curious-books">
        {(all ? books : books.slice(0, SHOWN)).map((b) => (
          <li key={b.recordId} data-testid="curious-book">
            <label className="check">
              <input
                type="checkbox"
                checked={b.counts}
                aria-label={t('«{title}» cuenta para la media', { title: b.title })}
                onChange={(e) => void set(b.recordId, e.target.checked)}
              />
              <span>
                {b.title}
                {b.length !== null && (
                  <span className="faint">
                    {' '}
                    · {tn(b.length, '{n} página', '{n} páginas', { n: formatNumber(b.length, 0) })}
                  </span>
                )}
              </span>
            </label>
            <span className="num">
              <strong>{durationLabel(b.seconds)}</strong>
              <span className="faint">
                {[
                  b.wordsPerMinute !== null &&
                    t('{n} ppm', { n: formatNumber(b.wordsPerMinute, 0) }),
                  b.pagesPerHour !== null &&
                    t('{n} pág./h', { n: formatNumber(b.pagesPerHour, 0) }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {!all && books.length > SHOWN && (
        <button type="button" className="btn-link" onClick={() => setAll(true)}>
          {t('Ver los {n} libros', { n: books.length })}
        </button>
      )}
    </>
  )
}

/** Datos curiosos de cómo lees (D-148). No es una función principal: está medio escondida. */
export function Curiosities({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const readerUrl = useReaderUrl().data
  const [measuring, setMeasuring] = useState(false)
  const started = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const c = useQuery({
    queryKey: ['books', 'curiosities'],
    queryFn: () => call('books:curiosities'),
  }).data
  // Para contar las palabras de un libro hay que leer su texto una vez.
  const pending = c?.toMeasure.length ?? 0
  useEffect(() => {
    if (!pending || !readerUrl || started.current) return
    started.current = true
    void (async () => {
      setMeasuring(true)
      for (const b of c!.toMeasure) {
        await prepareText(readerUrl, b, () => alive.current)
        if (!alive.current) return
        await qc.invalidateQueries({ queryKey: ['books', 'curiosities'] })
      }
      setMeasuring(false)
    })().catch(() => alive.current && setMeasuring(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la lista se mira una vez
  }, [pending, readerUrl])
  const dayName = (i: number, style: 'short' | 'long') =>
    // El 1 de enero de 2024 fue lunes.
    new Intl.DateTimeFormat(intlLocale(), { weekday: style, timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, 0, 1 + i)),
    )
  const top = (v: number[]) => v.indexOf(Math.max(...v))
  return (
    <Dialog title={t('Curiosidades')} onClose={onClose} testId="curiosities">
      {!c ? (
        <p className="muted">{t('Mirando…')}</p>
      ) : c.totalSeconds < 60 ? (
        <p className="muted">{t('Lee un rato y aquí saldrán cosas curiosas sobre cómo lees.')}</p>
      ) : (
        <>
          <ul className="curious-facts">
            <li>
              {tn(
                c.readingDays,
                'Has leído {time} en total, en {n} día del último año.',
                'Has leído {time} en total, en {n} días distintos del último año.',
                { time: durationLabel(c.totalSeconds) },
              )}
            </li>
            <li>
              {t('Tu hora de leer son las {h}:00 y tu día, el {day}.', {
                h: top(c.hours),
                day: dayName(top(c.weekdays), 'long'),
              })}
            </li>
            <li>{t('Tu rato más largo sin parar: {time}.', { time: durationLabel(c.longest) })}</li>
            {c.wordsPerMinute !== null && (
              <li data-testid="curious-ppm">
                {t('Lees unas {n} palabras por minuto.', {
                  n: formatNumber(c.wordsPerMinute, 0),
                })}
              </li>
            )}
            {c.pagesPerHour !== null && (
              <li data-testid="curious-pace">
                {t('Son unas {n} páginas por hora.', { n: formatNumber(c.pagesPerHour, 0) })}
              </li>
            )}
            <li>{tn(c.bestStreak, 'Tu mejor racha: {n} día.', 'Tu mejor racha: {n} días.')}</li>
          </ul>
          {c.spent.length > 0 && <Spent books={c.spent} measuring={measuring} />}
          <Bars
            title={t('A qué hora lees')}
            values={c.hours}
            labels={c.hours.map((_, i) => `${i}h`)}
          />
          <Bars
            title={t('Qué días lees')}
            values={c.weekdays}
            labels={c.weekdays.map((_, i) => dayName(i, 'short'))}
          />
          {c.books.length > 0 && (
            <>
              <h3 className="panel-subtitle">{t('Lo que te queda, a tu ritmo')}</h3>
              <ul className="curious-facts">
                {c.books.map((b) => (
                  <li key={b.title}>
                    <strong>{b.title}</strong>: {durationLabel(b.left)}
                    {b.days !== null &&
                      ` · ${tn(b.days, 'lo acabas en {n} día', 'lo acabas en {n} días')}`}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <div className="form-actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('Cerrar')}
        </button>
      </div>
    </Dialog>
  )
}
