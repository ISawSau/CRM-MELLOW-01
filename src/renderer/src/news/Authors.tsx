import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { t, tn } from '@shared/i18n'
import { BOOK_AUTHORS, type NewsSettings } from '@shared/news'
import { useNav } from '../data/nav'
import { call } from '../lib/ipc'
import { useToast } from '../ui/Toast'
import { NewsItem } from './NewsItem'

/** Ficha de un autor: lo que tienes, lo que ha escrito y dónde se le nombra (D-143). */
function Author({
  name,
  zone,
  settings,
  onBack,
}: {
  name: string
  zone: string
  settings: NewsSettings
  onBack: () => void
}) {
  const nav = useNav()
  const q = useQuery({
    queryKey: ['news', 'author', name],
    queryFn: () => call('news:author', { name }),
  })
  const a = q.data
  return (
    <div className="news-author" data-testid="author">
      <div className="news-author-head">
        <button type="button" className="btn" onClick={onBack} data-testid="author-back">
          ← {t('Autores')}
        </button>
        <h2>{name}</h2>
      </div>
      {q.isPending ? (
        <p className="muted">{t('Mirando…')}</p>
      ) : !a ? (
        <p className="muted">{t('No se ha podido abrir la ficha.')}</p>
      ) : (
        <>
          <section>
            <h3 className="panel-subtitle">{t('En tu biblioteca')}</h3>
            {a.owned.length === 0 ? (
              <p className="faint">{t('Aún no tienes ningún libro suyo.')}</p>
            ) : (
              <ul className="home-list">
                {a.owned.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      className="home-item"
                      onClick={() => nav.openRecord('libro', b.id)}
                    >
                      {b.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3 className="panel-subtitle">{t('Sus libros')}</h3>
            {a.works === null ? (
              <p className="faint">{t('No se han podido mirar: hace falta conexión.')}</p>
            ) : a.works.length === 0 ? (
              <p className="faint">{t('Open Library no tiene libros suyos.')}</p>
            ) : (
              <ul className="news-works">
                {a.works.map((w) => (
                  <li key={w.url}>
                    <a href={w.url} target="_blank" rel="noreferrer noopener">
                      {w.title}
                    </a>
                    <span className="faint">
                      {[w.year, w.owned ? t('lo tienes') : null].filter(Boolean).join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3 className="panel-subtitle">{t('Vídeos y artículos recientes')}</h3>
            {a.news.length === 0 ? (
              <p className="faint">{t('Nada reciente.')}</p>
            ) : (
              <ul className="news-list">
                {a.news.map((n) => (
                  <NewsItem key={n.id} n={n} zone={zone} settings={settings} />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}

export function Authors({ zone, settings }: { zone: string; settings: NewsSettings }) {
  const toast = useToast()
  const [open, setOpen] = useState<string | null>(null)
  const [name, setName] = useState('')
  const save = (authors: string[]) =>
    void call('news:setSettings', { ...settings, authors }).catch(() =>
      toast.show(t('No se ha podido guardar.'), 'error'),
    )
  if (open)
    return <Author name={open} zone={zone} settings={settings} onBack={() => setOpen(null)} />
  const all = [...BOOK_AUTHORS, ...settings.authors]
  return (
    <div className="news-authors" data-testid="authors">
      <p className="muted">{tn(all.length, '{n} autor', '{n} autores')}</p>
      <ul className="news-chips">
        {all.map((a) => (
          <li key={a}>
            <button type="button" className="btn" onClick={() => setOpen(a)}>
              {a}
            </button>
            {settings.authors.includes(a) && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Quitar {title}', { title: a })}
                onClick={() => save(settings.authors.filter((x) => x !== a))}
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        className="news-add"
        onSubmit={(e) => {
          e.preventDefault()
          const n = name.trim()
          if (n.length < 2 || all.includes(n)) return
          save([...settings.authors, n])
          setName('')
        }}
      >
        <input
          className="input"
          value={name}
          maxLength={60}
          placeholder={t('Añadir un autor (nombre y apellidos)')}
          aria-label={t('Añadir un autor (nombre y apellidos)')}
          onChange={(e) => setName(e.target.value)}
          data-testid="author-name"
        />
        <button type="submit" className="btn" data-testid="author-add">
          {t('Añadir')}
        </button>
      </form>
    </div>
  )
}
