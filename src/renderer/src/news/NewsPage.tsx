import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { intlLocale, t } from '@shared/i18n'
import {
  NEWS_LEVELS,
  NEWS_REASONS,
  NEWS_SOURCES,
  NEWS_TOPICS,
  type NewsLevel,
  type NewsRow,
  type NewsTopic,
} from '@shared/news'
import { useTimeZone } from '../data/nav'
import { call, subscribe } from '../lib/ipc'
import { useToast } from '../ui/Toast'

const LEVEL_LABELS: Record<NewsLevel, string> = {
  peligro: 'Peligro',
  atencion: 'Atención',
  favorable: 'Buena señal',
  neutral: 'Informativa',
}
const TOPIC_LABELS: Record<NewsTopic, string> = {
  metales: 'Oro y plata',
  tipos: 'Tipos e inflación',
  estado: 'Deuda e impuestos',
  bolsa: 'Bolsa',
  materias: 'Materias primas',
}
const SOURCES = new Map(NEWS_SOURCES.map((s) => [s.id, s]))

/** La nota oficial no dice en el titular qué han decidido: se dice aquí. */
function headline(n: NewsRow): string {
  const bank = SOURCES.get(n.source)?.bank
  if (!n.decision || !bank) return n.title
  const b = { bank: t(bank) }
  return n.decision === 'baja'
    ? t('{bank} baja los tipos de interés', b)
    : n.decision === 'sube'
      ? t('{bank} sube los tipos de interés', b)
      : t('{bank} mantiene los tipos de interés', b)
}

function Item({ n, zone }: { n: NewsRow; zone: string }) {
  const s = SOURCES.get(n.source)!
  const title = headline(n)
  const time = new Intl.DateTimeFormat(intlLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: zone,
  }).format(new Date(n.publishedAt))
  return (
    <li className="news-item" data-level={n.level} data-testid="news-item">
      <span className="news-level">{t(LEVEL_LABELS[n.level])}</span>
      <div className="news-body">
        <a href={n.url} target="_blank" rel="noreferrer noopener" className="news-title">
          {title}
        </a>
        {title !== n.title && <span className="faint">{n.title}</span>}
        {n.reason && (
          <span className="news-reason">
            {n.maybe && <strong>{t('Se comenta, aún no es un hecho.')} </strong>}
            {t(NEWS_REASONS[n.reason]!)}
          </span>
        )}
        <span className="faint">
          {[time, s.name, t(TOPIC_LABELS[n.topic]), s.lang === 'en' ? t('en inglés') : null]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
    </li>
  )
}

/** Noticias de bolsa, oro y bancos centrales, marcadas según la escuela austriaca (D-139). */
export function NewsPage() {
  const qc = useQueryClient()
  const toast = useToast()
  const zone = useTimeZone()
  const [level, setLevel] = useState<NewsLevel | null>(null)
  const [topic, setTopic] = useState<NewsTopic | null>(null)
  const [busy, setBusy] = useState(false)
  const data = useQuery({ queryKey: ['news'], queryFn: () => call('news:list') }).data

  useEffect(
    () => subscribe('news:changed', () => void qc.invalidateQueries({ queryKey: ['news'] })),
    [qc],
  )
  // Al entrar mira si hay algo nuevo (como mucho cada 20 minutos).
  useEffect(() => {
    void call('news:refresh', { force: false }).catch(() => {})
  }, [])

  if (!data) return <div className="page" aria-busy="true" />

  const refresh = () => {
    setBusy(true)
    void call('news:refresh', { force: true })
      .catch(() => toast.show(t('No se han podido mirar las noticias.'), 'error'))
      .finally(() => setBusy(false))
  }
  const byTopic = data.items.filter((n) => !topic || n.topic === topic)
  const shown = byTopic.filter((n) => !level || n.level === level)
  const dayOf = new Intl.DateTimeFormat(intlLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: zone,
  })
  const days: [string, NewsRow[]][] = []
  for (const n of shown) {
    const d = dayOf.format(new Date(n.publishedAt))
    if (days.at(-1)?.[0] === d) days.at(-1)![1].push(n)
    else days.push([d, [n]])
  }
  return (
    <div className="page news" data-testid="page-noticias">
      <div className="section-head section-head-actions">
        <h1 className="title">{t('Noticias')}</h1>
        <button
          type="button"
          className="btn"
          onClick={refresh}
          disabled={busy}
          data-testid="news-refresh"
        >
          {busy ? t('Mirando…') : t('Actualizar')}
        </button>
      </div>

      <div className="news-filters">
        <div className="segmented segmented-wrap" role="group" aria-label={t('Nivel')}>
          {([null, ...NEWS_LEVELS] as const).map((l) => (
            <button
              key={l ?? 'todas'}
              type="button"
              aria-pressed={level === l}
              onClick={() => setLevel(l)}
              data-testid={`news-level-${l ?? 'todas'}`}
            >
              {l ? t(LEVEL_LABELS[l]) : t('Todas')}{' '}
              <span className="num">
                {l ? byTopic.filter((n) => n.level === l).length : byTopic.length}
              </span>
            </button>
          ))}
        </div>
        <select
          className="input"
          aria-label={t('Tema')}
          value={topic ?? ''}
          onChange={(e) => setTopic((e.target.value || null) as NewsTopic | null)}
          data-testid="news-topic"
        >
          <option value="">{t('Todos los temas')}</option>
          {NEWS_TOPICS.map((x) => (
            <option key={x} value={x}>
              {t(TOPIC_LABELS[x])}
            </option>
          ))}
        </select>
      </div>

      {data.failed.length > 0 && (
        <p className="muted" role="status">
          {t('No han respondido: {list}.', { list: data.failed.join(', ') })}
        </p>
      )}

      {shown.length === 0 ? (
        <div className="empty">
          <h2>{data.items.length ? t('Nada con estos filtros') : t('Aún no hay noticias')}</h2>
          {data.items.length === 0 && (
            <p className="muted">{t('Hace falta conexión a internet. Pulsa «Actualizar».')}</p>
          )}
        </div>
      ) : (
        days.map(([d, list]) => (
          <section key={d}>
            <h2 className="panel-subtitle">{d}</h2>
            <ul className="news-list">
              {list.map((n) => (
                <Item key={n.id} n={n} zone={zone} />
              ))}
            </ul>
          </section>
        ))
      )}

      <details className="news-about">
        <summary>{t('Fuentes y cómo se marcan')}</summary>
        <p className="muted">
          {t(
            'La marca es automática: unas reglas leen el titular y, en las decisiones de la Fed y el BCE, la nota oficial. Se basa en la escuela austriaca y puede equivocarse. No es un consejo de inversión.',
          )}
        </p>
        <div className="news-sources">
          {NEWS_SOURCES.map((s) => (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={!data.settings.off.includes(s.id)}
                onChange={(e) =>
                  void call('news:setSettings', {
                    off: e.target.checked
                      ? data.settings.off.filter((x) => x !== s.id)
                      : [...data.settings.off, s.id],
                  }).catch(() => toast.show(t('No se ha podido guardar.'), 'error'))
                }
                data-testid={`news-source-${s.id}`}
              />
              <span>
                {s.name}
                {s.kind === 'austriaca' && (
                  <span className="faint"> · {t('escuela austriaca y liberal')}</span>
                )}
              </span>
            </label>
          ))}
        </div>
      </details>
    </div>
  )
}
