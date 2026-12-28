import { useEffect, useRef, useState } from 'react'
import { bookFormat } from '@shared/books'
import { t, tn } from '@shared/i18n'
import type { LibraryHit, LibraryResult } from '@shared/library-search'
import { fileUrl } from '../data/files'
import { call } from '../lib/ipc'
import { Dialog } from '../ui/Dialog'
import { ebookText } from './frame'
import { pdfText } from './pdf'

/**
 * Buscar dentro de todos los libros (D-147). La primera vez se lee cada libro para sacar su
 * texto; después se busca al momento.
 */
export function LibrarySearch({
  readerUrl,
  hidden,
  onOpen,
  onClose,
}: {
  readerUrl: string
  /** Con un resultado abierto en el lector: sigue ahí, sin verse, para volver a él. */
  hidden: boolean
  onOpen: (recordId: string, find: { query: string; hit: LibraryHit }) => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [prep, setPrep] = useState<{ done: number; total: number; name: string } | null>(null)
  const [away, setAway] = useState(0)
  /** Sube cada vez que hay un libro más preparado: lo buscado se vuelve a mirar. */
  const [ready, setReady] = useState(0)
  const [found, setFound] = useState<{ query: string; books: LibraryResult[] } | null>(null)
  const [error, setError] = useState(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    const run = async () => {
      const status = await call('books:textStatus')
      if (!alive.current) return
      setAway(status.away)
      for (const [i, b] of status.missing.entries()) {
        setPrep({ done: i, total: status.missing.length, name: b.name })
        const sections = await (
          bookFormat(b.name) === 'pdf'
            ? pdfText(b.fileId, b.size)
            : fetch(fileUrl(b.fileId))
                .then((r) => r.arrayBuffer())
                .then((data) => ebookText(readerUrl, b.name, data))
        )
          // Un libro que no se puede leer se guarda vacío: no se intenta cada vez.
          .catch(() => [])
        if (!alive.current) return
        await call('books:saveText', { fileId: b.fileId, sections }).catch(() => {})
        if (!alive.current) return
        setReady((n) => n + 1)
      }
      setPrep(null)
    }
    void run().catch(() => alive.current && setPrep(null))
    return () => {
      alive.current = false
    }
  }, [readerUrl])

  const query = text.trim()
  useEffect(() => {
    if (query.length < 2) return
    let live = true
    const timer = setTimeout(() => {
      call('books:searchAll', { query })
        .then((books) => {
          if (!live) return
          setFound({ query, books })
          setError(false)
        })
        .catch(() => live && setError(true))
    }, 350)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, ready])

  if (hidden) return null
  const total = found?.books.reduce((n, b) => n + b.total, 0) ?? 0
  return (
    <Dialog title={t('Buscar en todos tus libros')} onClose={onClose} wide testId="library-find">
      <input
        className="input"
        type="search"
        autoFocus
        value={text}
        maxLength={200}
        placeholder={t('Palabra o frase')}
        aria-label={t('Buscar en todos tus libros')}
        onChange={(e) => setText(e.target.value)}
        data-testid="library-find-input"
      />
      {prep && (
        <p className="muted" role="status" data-testid="library-find-prep">
          {t('Preparando los libros, solo esta vez: {n} de {total}…', {
            n: prep.done + 1,
            total: prep.total,
          })}
        </p>
      )}
      <p className="faint" role="status" data-testid="library-find-status">
        {error
          ? t('No se ha podido buscar.')
          : query.length < 2
            ? t('No importan las tildes ni las mayúsculas.')
            : found?.query !== query
              ? t('Buscando…')
              : total === 0
                ? t('Nada.')
                : `${tn(total, '{n} resultado', '{n} resultados')} · ${tn(found.books.length, '{n} libro', '{n} libros')}`}
      </p>
      {away > 0 && (
        <p className="faint">
          {tn(
            away,
            '{n} libro aún no está en este equipo: no se busca en él.',
            '{n} libros aún no están en este equipo: no se busca en ellos.',
          )}
        </p>
      )}
      <div className="library-hits">
        {query.length >= 2 &&
          found?.books.map((b) => (
            <details
              key={b.recordId}
              open={found.books.length <= 3}
              data-testid="library-find-book"
            >
              <summary>
                <strong>{b.title}</strong>
                <span className="faint">
                  {[b.author, tn(b.total, '{n} resultado', '{n} resultados')]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </summary>
              <ul className="reader-search-list">
                {b.hits.map((h) => (
                  <li key={`${h.section}-${h.nth}`}>
                    <button
                      type="button"
                      className="reader-search-item"
                      onClick={() => onOpen(b.recordId, { query: found.query, hit: h })}
                      data-testid="library-find-hit"
                    >
                      <span className="faint">
                        {b.pdf ? t('Página {page}', { page: h.section }) : h.label}
                      </span>
                      <span>
                        {h.pre}
                        <mark>{h.match}</mark>
                        {h.post}
                      </span>
                    </button>
                  </li>
                ))}
                {b.total > b.hits.length && (
                  <li className="faint">
                    {t('Y {n} más: ábrelo y búscalo dentro.', { n: b.total - b.hits.length })}
                  </li>
                )}
              </ul>
            </details>
          ))}
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('Cerrar')}
        </button>
      </div>
    </Dialog>
  )
}
