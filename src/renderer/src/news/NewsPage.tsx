import { useState } from 'react'
import { intlLocale, t } from '@shared/i18n'
import {
  KEEP_DAYS_OPTIONS,
  NEWS_LEVELS,
  NEWS_SCOPES,
  NEWS_SECTIONS,
  NEWS_SOURCES,
  NEWS_TOPICS,
  NEWS_TYPES,
  TALK_LINKS,
  type NewsLevel,
  type NewsRow,
  type NewsSection,
  type NewsSettings,
} from '@shared/news'
import { useTimeZone } from '../data/nav'
import { call } from '../lib/ipc'
import { useToast } from '../ui/Toast'
import { Authors } from './Authors'
import { useNews } from './hooks'
import { LEVEL_LABELS, SCOPE_LABELS, SECTION_LABELS, TOPIC_LABELS, TYPE_LABELS } from './labels'
import { NewsItem } from './NewsItem'

type Tab = NewsSection | 'seguidos' | 'guardadas'
const TABS: [Tab, string][] = [
  ...NEWS_SECTIONS.map((x): [Tab, string] => [x, SECTION_LABELS[x]]),
  ['seguidos', 'Temas que sigo'],
  ['guardadas', 'Guardadas'],
]

/** Noticias de economía, política y escuela austriaca, con su marca (D-139, D-142, D-143). */
export function NewsPage() {
  const toast = useToast()
  const zone = useTimeZone()
  const [level, setLevel] = useState<NewsLevel | null>(null)
  const [section, setSection] = useState<Tab>('economia')
  /** Tema, ámbito, tipo o tema seguido, según la pestaña. */
  const [filter, setFilter] = useState('')
  const [topic, setTopic] = useState('')
  const [busy, setBusy] = useState(false)
  const data = useNews()

  if (!data) return <div className="page" aria-busy="true" />

  const { settings } = data
  const save = (p: Partial<NewsSettings>) =>
    void call('news:setSettings', { ...settings, ...p }).catch(() =>
      toast.show(t('No se ha podido guardar.'), 'error'),
    )
  const refresh = () => {
    setBusy(true)
    void call('news:refresh', { force: true })
      .catch(() => toast.show(t('No se han podido mirar las noticias.'), 'error'))
      .finally(() => setBusy(false))
  }
  const OPTIONS: Record<NewsSection, { all: string; list: [string, string][] }> = {
    economia: { all: t('Todos los temas'), list: NEWS_TOPICS.map((x) => [x, TOPIC_LABELS[x]]) },
    politica: { all: t('Todas partes'), list: NEWS_SCOPES.map((x) => [x, SCOPE_LABELS[x]]) },
    austriaca: {
      all: t('De todo'),
      list: [
        ...NEWS_TYPES.map((x): [string, string] => [x, TYPE_LABELS[x]]),
        ['autores', 'Autores'],
      ],
    },
  }
  const options = section === 'seguidos' || section === 'guardadas' ? null : OPTIONS[section]
  const marked = section === 'economia' || section === 'politica'
  const byTopic: NewsRow[] =
    section === 'guardadas'
      ? data.saved
      : section === 'seguidos'
        ? data.items.filter((n) => (filter ? n.follows.includes(filter) : n.follows.length > 0))
        : data.items.filter(
            (n) =>
              n.section === section &&
              (!filter || [n.topic, n.scope, n.type].some((x) => x === filter)),
          )
  const shown = byTopic.filter((n) => !marked || !level || n.level === level)
  const dayOf = new Intl.DateTimeFormat(intlLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: zone,
  })
  const days: [string, NewsRow[]][] = []
  for (const n of section === 'guardadas' ? [] : shown) {
    const d = n.source === 'libros' ? t('Libros nuevos') : dayOf.format(new Date(n.publishedAt))
    if (days.at(-1)?.[0] === d) days.at(-1)![1].push(n)
    else days.push([d, [n]])
  }
  const authors = section === 'austriaca' && filter === 'autores'
  const follow = topic.trim()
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

      <div className="tabs" role="tablist" aria-label={t('Noticias')}>
        {TABS.map(([x, label]) => (
          <button
            key={x}
            type="button"
            role="tab"
            aria-selected={section === x}
            onClick={() => {
              setSection(x)
              setFilter('')
              setLevel(null)
            }}
            data-testid={`news-tab-${x}`}
          >
            {t(label)}
          </button>
        ))}
      </div>

      {options && (
        <div className="news-filters">
          {marked && (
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
          )}
          <select
            className="input"
            aria-label={t('Filtrar')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            data-testid="news-topic"
          >
            <option value="">{options.all}</option>
            {options.list.map(([x, label]) => (
              <option key={x} value={x}>
                {t(label)}
              </option>
            ))}
          </select>
        </div>
      )}

      {section === 'seguidos' && (
        <div className="news-follow">
          <form
            className="news-add"
            onSubmit={(e) => {
              e.preventDefault()
              if (follow.length < 2 || settings.follows.includes(follow)) return
              save({ follows: [...settings.follows, follow] })
              setTopic('')
            }}
          >
            <input
              className="input"
              value={topic}
              maxLength={60}
              placeholder={t('vivienda, autónomos, Shopify…')}
              aria-label={t('Tema que quieres seguir')}
              onChange={(e) => setTopic(e.target.value)}
              data-testid="follow-text"
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={follow.length < 2}
              data-testid="follow-add"
            >
              {t('Seguir')}
            </button>
          </form>
          <ul className="news-chips">
            {settings.follows.map((f) => (
              <li key={f}>
                <button
                  type="button"
                  className="btn"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(filter === f ? '' : f)}
                  data-testid="follow"
                >
                  {f}{' '}
                  <span className="num">
                    {data.items.filter((n) => n.follows.includes(f)).length}
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('Dejar de seguir {title}', { title: f })}
                  onClick={() => {
                    if (filter === f) setFilter('')
                    save({ follows: settings.follows.filter((x) => x !== f) })
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {section === 'austriaca' && !authors && (
        <p className="muted news-talks">
          {t('Charlas en Barcelona, para mirar a mano:')}{' '}
          {TALK_LINKS.map((l, i) => (
            <span key={l.url}>
              {i > 0 && ' · '}
              <a href={l.url} target="_blank" rel="noreferrer noopener">
                {l.name}
              </a>
            </span>
          ))}
        </p>
      )}

      {data.failed.length > 0 && (
        <p className="muted" role="status">
          {t('No han respondido: {list}.', { list: data.failed.join(', ') })}
        </p>
      )}

      {authors ? (
        <Authors zone={zone} settings={settings} />
      ) : shown.length === 0 ? (
        <div className="empty">
          <h2>
            {section === 'guardadas'
              ? t('Aún no has guardado ninguna')
              : section === 'seguidos' && settings.follows.length === 0
                ? t('Aún no sigues ningún tema')
                : byTopic.length || filter || section === 'seguidos'
                  ? t('Nada con estos filtros')
                  : t('Aún no hay noticias')}
          </h2>
          <p className="muted">
            {section === 'guardadas'
              ? t('Pulsa la estrella de una noticia: se queda aquí con tu nota y no caduca.')
              : section === 'seguidos'
                ? t('Escribe un tema y verás toda su historia, de cualquier medio.')
                : data.items.length === 0
                  ? t('Hace falta conexión a internet. Pulsa «Actualizar».')
                  : null}
          </p>
        </div>
      ) : section === 'guardadas' ? (
        <ul className="news-list">
          {data.saved.map((n) => (
            <NewsItem key={n.id} n={n} zone={zone} settings={settings} note={n.note} />
          ))}
        </ul>
      ) : (
        days.map(([d, list]) => (
          <section key={d}>
            <h2 className="panel-subtitle">{d}</h2>
            <ul className="news-list">
              {list.map((n) => (
                <NewsItem key={n.id} n={n} zone={zone} settings={settings} />
              ))}
            </ul>
          </section>
        ))
      )}

      <details className="news-about">
        <summary>{t('Fuentes, marcas y cuánto se guarda')}</summary>
        <p className="muted">
          {t(
            'La marca es automática: unas reglas leen el titular y, en las decisiones de la Fed y el BCE, la nota oficial. Se basa en la escuela austriaca y puede equivocarse. No es un consejo de inversión.',
          )}
        </p>
        <label className="fin-field news-keep">
          <span>{t('Guardar las noticias durante')}</span>
          <select
            className="input"
            value={settings.keepDays}
            onChange={(e) => save({ keepDays: Number(e.target.value) })}
            data-testid="news-keep"
          >
            {[...new Set<number>([...KEEP_DAYS_OPTIONS, settings.keepDays])]
              .sort((a, b) => a - b)
              .map((d) => (
                <option key={d} value={d}>
                  {t('{n} días', { n: d })}
                </option>
              ))}
          </select>
        </label>
        {settings.marks.length > 0 && (
          <>
            <h3 className="panel-subtitle">{t('Marcas que has cambiado')}</h3>
            <ul className="news-marks">
              {settings.marks.map((m, i) => (
                <li key={`${m.id ?? ''}${m.text ?? ''}`} data-testid="news-my-mark">
                  <span>
                    {m.text ? `«${m.text}»` : t('Una noticia')} → {t(LEVEL_LABELS[m.level])}
                  </span>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => save({ marks: settings.marks.filter((_, j) => j !== i) })}
                  >
                    {t('Quitar')}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <h3 className="panel-subtitle">{t('Fuentes')}</h3>
        <div className="news-sources">
          {NEWS_SOURCES.map((s) => (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={!settings.off.includes(s.id)}
                onChange={(e) =>
                  save({
                    off: e.target.checked
                      ? settings.off.filter((x) => x !== s.id)
                      : [...settings.off, s.id],
                  })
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
