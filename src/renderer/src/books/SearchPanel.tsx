import { useEffect, useRef, useState } from 'react'
import { t, tn } from '@shared/i18n'
import type { BookMatch } from '@shared/reader-messages'

export interface SearchState {
  id: number
  query: string
  items: BookMatch[]
  progress: number
  done: boolean
}

export const NO_SEARCH: SearchState = { id: 0, query: '', items: [], progress: 0, done: true }

/** Buscar dentro del libro (D-137): los resultados van saliendo, con su capítulo y su contexto. */
export function SearchPanel({
  state,
  onSearch,
  onGo,
  pdf,
}: {
  state: SearchState
  onSearch: (query: string) => void
  onGo: (m: BookMatch) => void
  pdf: boolean
}) {
  const [text, setText] = useState(state.query)
  const first = useRef(true)
  const search = useRef(onSearch)
  useEffect(() => {
    search.current = onSearch
  })
  // Busca solo al dejar de escribir.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const timer = setTimeout(() => search.current(text), 350)
    return () => clearTimeout(timer)
  }, [text])
  return (
    <div className="reader-search">
      <input
        className="input"
        type="search"
        autoFocus
        value={text}
        placeholder={t('Palabra o frase')}
        aria-label={t('Buscar en el libro')}
        maxLength={200}
        onChange={(e) => setText(e.target.value)}
        data-testid="reader-search-input"
      />
      <p className="faint" role="status" data-testid="reader-search-status">
        {!state.query.trim()
          ? t('No importan las tildes ni las mayúsculas.')
          : !state.done
            ? t('Buscando… {percent} %', { percent: Math.round(state.progress * 100) })
            : state.items.length === 0
              ? pdf
                ? t('Nada. Si el PDF está escaneado, no tiene texto en el que buscar.')
                : t('Nada.')
              : tn(state.items.length, '{n} resultado', '{n} resultados')}
      </p>
      <ul className="reader-search-list">
        {state.items.map((m, i) => (
          <li key={`${m.target}-${i}`}>
            <button
              type="button"
              className="reader-search-item"
              onClick={() => onGo(m)}
              data-testid="reader-search-hit"
            >
              <span className="faint">
                {pdf ? t('Página {page}', { page: m.target }) : m.chapter}
                {pdf && m.chapter ? ` · ${m.chapter}` : ''}
              </span>
              <span>
                {m.pre}
                <mark>{m.match}</mark>
                {m.post}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
