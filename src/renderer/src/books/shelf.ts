import { norm } from '@shared/data/text'
import type { BookProgress } from '@shared/books'
import type { FileRef } from '@shared/data/fields'

export interface ReaderBook {
  id: string
  title: string
  author: string | null
  file: FileRef
  state: string | null
  progress: BookProgress | null
}

/** Lo que la estantería sabe de cada libro para buscar, ordenar y agrupar. */
export interface ShelfBook extends ReaderBook {
  series: string | null
  seriesNumber: number | null
  /** Ids de sus etiquetas. */
  tags: string[]
  createdAt: string
  updatedAt: string
}

export const SHELF_SORTS = ['reciente', 'titulo', 'autor', 'serie', 'avance', 'nuevo'] as const
export type ShelfSort = (typeof SHELF_SORTS)[number]

const cmp = new Intl.Collator('es', { sensitivity: 'base', numeric: true }).compare
const last = (b: ShelfBook) => b.progress?.updatedAt ?? b.updatedAt

/** Busca en título, autor y serie; con varias palabras, tienen que estar todas. */
export function shelfFilter(books: ShelfBook[], query: string, tag: string | null): ShelfBook[] {
  const words = norm(query).split(/\s+/).filter(Boolean)
  return books.filter((b) => {
    if (tag && !b.tags.includes(tag)) return false
    if (!words.length) return true
    const text = norm(`${b.title} ${b.author ?? ''} ${b.series ?? ''}`)
    return words.every((w) => text.includes(w))
  })
}

export function shelfSort(books: ShelfBook[], sort: ShelfSort): ShelfBook[] {
  const list = [...books]
  switch (sort) {
    case 'reciente':
      return list.sort((a, b) => (last(b) > last(a) ? 1 : last(b) < last(a) ? -1 : 0))
    case 'titulo':
      return list.sort((a, b) => cmp(a.title, b.title))
    case 'autor':
      // Sin autor, al final.
      return list.sort(
        (a, b) =>
          Number(!a.author) - Number(!b.author) ||
          cmp(a.author ?? '', b.author ?? '') ||
          cmp(a.title, b.title),
      )
    case 'serie':
      // Las series juntas y en su orden; los libros sueltos, detrás.
      return list.sort(
        (a, b) =>
          Number(!a.series) - Number(!b.series) ||
          cmp(a.series ?? '', b.series ?? '') ||
          (a.seriesNumber ?? Infinity) - (b.seriesNumber ?? Infinity) ||
          cmp(a.title, b.title),
      )
    case 'avance':
      return list.sort(
        (a, b) =>
          (b.progress?.fraction ?? 0) - (a.progress?.fraction ?? 0) || cmp(a.title, b.title),
      )
    case 'nuevo':
      return list.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
  }
}
