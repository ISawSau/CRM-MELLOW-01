import { useEffect, useMemo, useState } from 'react'
import { BOOK_ENTITY, FINISHED_FRACTION } from '@shared/books'
import { useFields, useRecords } from '../data/hooks'
import { useBookProgress, useReaderPrefsQuery } from './hooks'
import { bookFieldIds, bookFile } from './import'
import { Reader } from './Reader'
import type { ReaderBook } from './shelf'

const ALL = { filters: [], match: 'all' as const, sorts: [] }

/** El libro que estás leyendo: el último abierto que no has terminado. */
export function useCurrentBook(): { book: ReaderBook | null; ready: boolean } {
  const progress = useBookProgress()
  const fields = useFields(BOOK_ENTITY)
  const records = useRecords(BOOK_ENTITY, ALL)
  const book = useMemo(() => {
    const f = bookFieldIds(fields.data ?? [])
    const byId = new Map((records.data ?? []).map((r) => [r.id, r]))
    const p = [...(progress.data ?? [])]
      .filter((x) => x.fraction < FINISHED_FRACTION)
      .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1))
    for (const x of p) {
      const r = byId.get(x.recordId)
      const file = r ? bookFile(r, f['archivo']) : null
      const state = r && f['estado'] ? r.values[f['estado']] : null
      if (!r || !file || state === 'leido' || state === 'abandonado') continue
      const author = f['autor'] ? r.values[f['autor']] : null
      return {
        id: r.id,
        title: r.title || file.name,
        author: typeof author === 'string' ? author : null,
        file,
        state: typeof state === 'string' ? state : null,
        progress: x,
      } satisfies ReaderBook
    }
    return null
  }, [fields.data, records.data, progress.data])
  return { book, ready: progress.isSuccess && fields.isSuccess && records.isSuccess }
}

/** Si hace más de estos días que no se abre, no se está leyendo de verdad. */
const RESUME_DAYS = 14

/** ¿La página se ha recargado (cambio de idioma) en lugar de abrir la bóveda? */
const reloaded = () =>
  (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)
    ?.type === 'reload'

/**
 * Al desbloquear, directo al libro que se está leyendo (D-137). Una vez por apertura; se
 * apaga en Apariencia, dentro del lector.
 */
export function ResumeReading() {
  const { book, ready } = useCurrentBook()
  const prefs = useReaderPrefsQuery()
  const [state, setState] = useState<{ decided: boolean; book: ReaderBook | null }>(() => ({
    decided: reloaded(),
    book: null,
  }))
  useEffect(() => {
    if (state.decided || !ready || !prefs.isSuccess) return
    const at = book?.progress ? Date.parse(book.progress.updatedAt) : 0
    const recent = Date.now() - at < RESUME_DAYS * 86_400_000
    // eslint-disable-next-line react-hooks/set-state-in-effect -- se decide una vez, al llegar los datos
    setState({ decided: true, book: prefs.data.resume && recent ? book : null })
  }, [state.decided, ready, prefs.isSuccess, prefs.data, book])
  if (!state.book) return null
  return <Reader book={state.book} onClose={() => setState({ decided: true, book: null })} />
}
