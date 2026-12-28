import { useState } from 'react'
import { t } from '@shared/i18n'
import { morningNews, NEWS_SOURCES, newsHeadline } from '@shared/news'
import { useNews } from './hooks'
import { LEVEL_LABELS } from './labels'

/** Tarjeta de Inicio: lo importante de las últimas 24 horas, primero lo rojo (D-143). */
export function NewsCard({ onNavigate }: { onNavigate: (section: string) => void }) {
  const data = useNews()
  const [now] = useState(() => Date.now())
  const list = data ? morningNews(data.items, now) : []
  return (
    <section className="home-card" data-testid="home-news">
      <div className="home-card-head">
        <h2 className="home-card-title">{t('Lo importante de hoy')}</h2>
        <button type="button" className="btn-link" onClick={() => onNavigate('noticias')}>
          {t('Ver noticias →')}
        </button>
      </div>
      {data && list.length === 0 && (
        <p className="faint">{t('Nada importante en las últimas 24 horas.')}</p>
      )}
      <ul className="news-brief">
        {list.map((n) => (
          <li key={n.id} data-level={n.level}>
            <span className="news-level">{t(LEVEL_LABELS[n.level])}</span>
            <a href={n.url} target="_blank" rel="noreferrer noopener">
              {newsHeadline(n)}
            </a>
            <span className="faint">
              {NEWS_SOURCES.find((s) => s.id === n.source)?.name}
              {n.others.length > 0 ? ` +${n.others.length}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
