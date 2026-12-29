import { useMemo, useState } from 'react'
import { BOOK_ENTITY, FINISHED_FRACTION, type BookProgress } from '@shared/books'
import type { RecordRow } from '@shared/data/records'
import { parseFieldConfig } from '@shared/data/fields'
import { formatNumber } from '@shared/format'
import { t, tn } from '@shared/i18n'
import { DataPage } from '../data/DataPage'
import { FileThumb } from '../data/files'
import { useFields, useRecords } from '../data/hooks'
import { RecordPanel } from '../data/RecordPanel'
import { IpcCallError } from '../lib/ipc'
import { useToast } from '../ui/Toast'
import { durationLabel, percentLabel } from './format'
import { useBookProgress, useBooksEvents, useReaderUrl, useReadingStats } from './hooks'
import { addBooks, bookFieldIds, bookFile } from './import'
import { ReadingGoalEditor } from './ReadingStats'
import { Curiosities } from './Curiosities'
import { LibrarySearch } from './LibrarySearch'
import { Reader } from './Reader'
import { SHELF_SORTS, shelfFilter, shelfSort, type ShelfBook, type ShelfSort } from './shelf'

type Tab = 'leyendo' | 'por-leer' | 'leido' | 'todos' | 'lista'
const TABS: { id: Tab; label: string }[] = [
  { id: 'leyendo', label: 'Leyendo' },
  { id: 'por-leer', label: 'Por leer' },
  { id: 'leido', label: 'Leídos' },
  { id: 'todos', label: 'Todos' },
  { id: 'lista', label: 'Lista' },
]
const SORT_LABELS: Record<ShelfSort, string> = {
  reciente: 'Lo último leído',
  titulo: 'Título',
  autor: 'Autor',
  serie: 'Serie',
  avance: 'Avance',
  nuevo: 'Lo último añadido',
}
/** A partir de cuántos libros sale el buscador (con menos, se ven todos). */
const SEARCH_FROM = 5
const NO_SORT = [{ fieldId: 'updatedAt', dir: 'desc' as const }]

function toBook(
  r: RecordRow,
  f: Record<string, string>,
  progress: Map<string, BookProgress>,
): ShelfBook | null {
  const file = bookFile(r, f['archivo'])
  if (!file) return null
  const author = f['autor'] ? r.values[f['autor']] : undefined
  const state = f['estado'] ? r.values[f['estado']] : undefined
  const text = (k: string) => {
    const v = f[k] ? r.values[f[k]] : undefined
    return typeof v === 'string' && v.trim() ? v.trim() : null
  }
  const number = f['numero'] ? r.values[f['numero']] : undefined
  const tags = f['etiquetas'] ? r.values[f['etiquetas']] : undefined
  return {
    id: r.id,
    title: r.title || file.name,
    author: typeof author === 'string' && author ? author : null,
    file,
    state: typeof state === 'string' ? state : null,
    progress: progress.get(r.id) ?? null,
    series: text('serie'),
    seriesNumber: typeof number === 'number' ? number : null,
    tags: Array.isArray(tags) ? (tags as string[]) : [],
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

function BookCard({
  book,
  seconds,
  onRead,
  onDetails,
}: {
  book: ShelfBook
  /** Tiempo leyéndolo (D-150). */
  seconds: number
  onRead: () => void
  onDetails: () => void
}) {
  const fraction = book.progress?.fraction ?? 0
  return (
    <li className="book-card" data-testid="book-card">
      <button
        type="button"
        className="book-open"
        onClick={onRead}
        aria-label={t('Leer {title}', { title: book.title })}
      >
        <span className="book-cover">
          <FileThumb file={book.file} className="book-cover-img" />
          <span className="book-cover-title" aria-hidden="true">
            {book.title}
          </span>
        </span>
        {book.progress && (
          <span className="book-bar" aria-hidden="true">
            <span style={{ width: `${Math.round(fraction * 100)}%` }} />
          </span>
        )}
      </button>
      <span className="book-meta">
        <span className="book-title">{book.title}</span>
        {book.author && <span className="faint book-author">{book.author}</span>}
        {book.series && (
          <span className="faint book-author">
            {book.series}
            {book.seriesNumber !== null && ` · ${formatNumber(book.seriesNumber)}`}
          </span>
        )}
        <span className="faint num book-pct">
          {book.state === 'leido'
            ? t('Leído')
            : book.progress
              ? percentLabel(fraction)
              : t('Sin empezar')}
        </span>
        {seconds >= 60 && (
          <span className="faint num book-time" data-testid="book-time">
            {durationLabel(seconds)}
          </span>
        )}
      </span>
      <button
        type="button"
        className="icon-btn book-more"
        onClick={onDetails}
        aria-label={t('Ficha de {title}', { title: book.title })}
        data-testid="book-details"
      >
        ⋯
      </button>
    </li>
  )
}

/**
 * Biblioteca (fase 15, D-123): estantería con portadas, «seguir leyendo», tu racha y el
 * objetivo del año. Tocar un libro lo abre en el lector; ⋯ abre su ficha (estado,
 * valoración, notas…). «Lista» muestra los libros con las vistas del motor de datos.
 */
export function LibraryPage({
  openRecordId,
  onOpenRecord,
}: {
  openRecordId: string | null
  onOpenRecord: (id: string | null) => void
}) {
  useBooksEvents()
  const toast = useToast()
  const fields = useFields(BOOK_ENTITY)
  const records = useRecords(BOOK_ENTITY, { filters: [], match: 'all', sorts: NO_SORT })
  const progress = useBookProgress()
  const stats = useReadingStats()
  const spent = new Map(stats.data?.books.map((b) => [b.recordId, b.seconds]))
  const readerUrl = useReaderUrl()
  const [tab, setTab] = useState<Tab>('leyendo')
  const [reading, setReading] = useState<ShelfBook | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<ShelfSort>('reciente')
  const [tag, setTag] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'buscar' | 'curiosidades' | null>(null)
  const [find, setFind] = useState<{ query: string; section: number; nth: number }>()

  const f = useMemo(() => bookFieldIds(fields.data ?? []), [fields.data])
  const books = useMemo(() => {
    const p = new Map((progress.data ?? []).map((x) => [x.recordId, x]))
    return (records.data ?? [])
      .map((r) => toBook(r, f, p))
      .filter((b): b is ShelfBook => b !== null)
  }, [records.data, progress.data, f])

  // Seguir leyendo: el último que has abierto y no has terminado.
  const current = useMemo(
    () =>
      [...books]
        .filter(
          (b) =>
            b.progress &&
            b.progress.fraction < FINISHED_FRACTION &&
            b.state !== 'leido' &&
            b.state !== 'abandonado',
        )
        .sort((a, b) => (b.progress!.updatedAt > a.progress!.updatedAt ? 1 : -1))[0] ?? null,
    [books],
  )
  // Solo las etiquetas que lleva algún libro.
  const tagField = fields.data?.find((x) => x.key === 'etiquetas')
  const tags =
    tagField?.type === 'multiselect'
      ? parseFieldConfig('multiselect', tagField.config).options.filter((o) =>
          books.some((b) => b.tags.includes(o.id)),
        )
      : []
  const activeTag = tags.some((o) => o.id === tag) ? tag : null
  const searching = query.trim() !== '' || activeTag !== null
  const shown =
    tab === 'todos' || tab === 'lista'
      ? books
      : books.filter((b) => (b.state ?? 'por-leer') === tab)
  const effectiveTab: Tab =
    tab === 'leyendo' && shown.length === 0 && books.length > 0 && !current ? 'todos' : tab

  const add = async () => {
    if (!readerUrl.data) return
    try {
      const r = await addBooks(readerUrl.data, (name) => setAdding(name))
      // Un solo aviso con todo (los avisos se sustituyen unos a otros).
      const parts: string[] = []
      if (r.added.length) parts.push(tn(r.added.length, 'Libro añadido.', '{n} libros añadidos.'))
      if (r.duplicated.length)
        parts.push(
          tn(
            r.duplicated.length,
            'Ya estaba en la biblioteca.',
            '{n} ya estaban en la biblioteca.',
          ),
        )
      if (r.skipped.length)
        parts.push(
          t('No es un libro: {names}. Formatos: PDF, EPUB, MOBI, AZW3, FB2 y CBZ.', {
            names: r.skipped.join(', '),
          }),
        )
      if (parts.length) toast.show(parts.join(' '), r.skipped.length ? 'error' : 'info')
      if (r.added.length && tab === 'leyendo' && !current) setTab('por-leer')
    } catch (e) {
      toast.show(e instanceof IpcCallError ? e.message : t('No se ha podido añadir.'), 'error')
    } finally {
      setAdding(null)
    }
  }

  const tabs = (
    <div className="tabs library-tabs" role="tablist" aria-label={t('Biblioteca')}>
      {TABS.map((x) => (
        <button
          key={x.id}
          type="button"
          role="tab"
          aria-selected={effectiveTab === x.id}
          onClick={() => setTab(x.id)}
          data-testid={`library-tab-${x.id}`}
        >
          {t(x.label)}
          {x.id !== 'lista' && x.id !== 'todos' && (
            <span className="faint num">
              {' '}
              {books.filter((b) => (b.state ?? 'por-leer') === x.id).length}
            </span>
          )}
        </button>
      ))}
    </div>
  )

  const reader = reading && (
    <Reader
      key={reading.id}
      book={reading}
      find={find}
      onClose={() => {
        setReading(null)
        // Al cerrar un resultado se vuelve a la búsqueda.
        setFind(undefined)
      }}
    />
  )
  const search = dialog === 'buscar' && readerUrl.data && (
    <LibrarySearch
      readerUrl={readerUrl.data}
      hidden={!!reading}
      onOpen={(id, f) => {
        const b = books.find((x) => x.id === id)
        if (!b) return
        setFind({ query: f.query, section: f.hit.section, nth: f.hit.nth })
        setReading(b)
      }}
      onClose={() => setDialog(null)}
    />
  )

  if (tab === 'lista')
    return (
      <div className="library-list" data-testid="page-biblioteca">
        <div className="library-switch">{tabs}</div>
        <DataPage
          entity={BOOK_ENTITY}
          num="01"
          openRecordId={openRecordId}
          onOpenRecord={onOpenRecord}
        />
        {reader}
      </div>
    )

  const s = stats.data
  // Al buscar o filtrar por etiqueta se mira en toda la biblioteca, no solo en la pestaña.
  const list = shelfSort(
    shelfFilter(searching ? books : effectiveTab === tab ? shown : books, query, activeTag),
    sort,
  )
  return (
    <div className="data-page" data-testid="page-biblioteca">
      <div className="page library">
        <div className="section-head">
          <span className="eyebrow">
            <span className="num">01</span> {t('biblioteca')}
          </span>
          <h1 className="title">{t('Biblioteca')}</h1>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void add()}
              disabled={adding !== null || !readerUrl.data}
              data-testid="add-books"
            >
              {adding ? t('Añadiendo «{name}»…', { name: adding }) : t('+ Añadir libros')}
            </button>
            {books.length > 0 && (
              <button
                type="button"
                className="btn"
                onClick={() => setDialog('buscar')}
                disabled={!readerUrl.data}
                data-testid="library-find-open"
              >
                {t('Buscar dentro')}
              </button>
            )}
          </div>
        </div>

        {s && (
          <div className="library-stats" data-testid="reading-stats">
            <span>
              <strong className="num">{s.streak}</strong>{' '}
              {tn(s.streak, 'día seguido', 'días seguidos')}
            </span>
            <span>
              {t('Hoy')}: <strong className="num">{durationLabel(s.today.seconds)}</strong>
            </span>
            <ReadingGoalEditor stats={s} />
          </div>
        )}

        {current && (
          <section className="library-current" data-testid="continue-reading">
            <button type="button" className="book-open" onClick={() => setReading(current)}>
              <span className="book-cover">
                <FileThumb file={current.file} className="book-cover-img" />
                <span className="book-cover-title" aria-hidden="true">
                  {current.title}
                </span>
              </span>
            </button>
            <div className="library-current-info">
              <span className="eyebrow">{t('seguir leyendo')}</span>
              <strong>{current.title}</strong>
              {current.author && <span className="faint">{current.author}</span>}
              {current.progress?.chapter && (
                <span className="faint">{current.progress.chapter}</span>
              )}
              <span className="book-bar" aria-hidden="true">
                <span
                  style={{ width: `${Math.round((current.progress?.fraction ?? 0) * 100)}%` }}
                />
              </span>
              <span className="faint num">{percentLabel(current.progress?.fraction ?? 0)}</span>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setReading(current)}
                data-testid="continue-button"
              >
                {t('Seguir leyendo')}
              </button>
            </div>
          </section>
        )}

        {tabs}

        {books.length >= SEARCH_FROM && (
          <div className="library-tools">
            <input
              className="input"
              type="search"
              value={query}
              placeholder={t('Buscar título, autor o serie')}
              aria-label={t('Buscar en la biblioteca')}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="library-search"
            />
            <label>
              <span className="faint">{t('Ordenar por')}</span>
              <select
                className="input"
                value={sort}
                onChange={(e) => setSort(e.target.value as ShelfSort)}
                data-testid="library-sort"
              >
                {SHELF_SORTS.map((x) => (
                  <option key={x} value={x}>
                    {t(SORT_LABELS[x])}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {tags.length > 0 && (
          <div className="library-tags" role="group" aria-label={t('Etiquetas')}>
            {tags.map((o) => (
              <button
                key={o.id}
                type="button"
                className="btn"
                aria-pressed={activeTag === o.id}
                onClick={() => setTag(activeTag === o.id ? null : o.id)}
              >
                {t(o.label)}
              </button>
            ))}
          </div>
        )}
        {books.length > 0 && searching && list.length === 0 && (
          <p className="muted">{t('Ningún libro coincide.')}</p>
        )}

        {records.isSuccess && books.length === 0 ? (
          <div className="empty">
            <h2>{t('Tu biblioteca está vacía')}</h2>
            <p className="muted">
              {t(
                'Añade libros en PDF, EPUB, MOBI, AZW3, FB2 o CBZ (sin DRM). Se guardan cifrados en la bóveda y se sincronizan con tus otros equipos, también el móvil.',
              )}
            </p>
          </div>
        ) : (
          <ul className="book-grid" data-testid="book-grid">
            {list.map((b) => (
              <BookCard
                key={b.id}
                book={b}
                seconds={spent.get(b.id) ?? 0}
                onRead={() => setReading(b)}
                onDetails={() => onOpenRecord(b.id)}
              />
            ))}
          </ul>
        )}
        {books.length > 0 && (
          <button
            type="button"
            className="btn-link library-curious"
            onClick={() => setDialog('curiosidades')}
            data-testid="curiosities-open"
          >
            {t('curiosidades')}
          </button>
        )}
      </div>
      {search}
      {dialog === 'curiosidades' && <Curiosities onClose={() => setDialog(null)} />}
      {openRecordId && fields.data && (
        <RecordPanel
          id={openRecordId}
          fields={fields.data}
          onClose={() => onOpenRecord(null)}
          onOpen={onOpenRecord}
        />
      )}
      {reader}
    </div>
  )
}
