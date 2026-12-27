import { describe, expect, it } from 'vitest'
import {
  DEFAULT_READER_PREFS,
  lookOf,
  readerPrefsFromStored,
  savedLook,
  type BookProgress,
} from '../../src/shared/books'
import { findText, speechChunks } from '../../src/shared/text-search'
import { shelfFilter, shelfSort, type ShelfBook } from '../../src/renderer/src/books/shelf'

describe('buscar en el libro (D-137)', () => {
  it('sin tildes ni mayúsculas, a través de etiquetas y saltos de línea', () => {
    const parts = ['La ', 'PALABRA', '\n   escóndida', ' del capítulo.']
    const [m, ...rest] = findText(parts, 'palabra  escondida')
    expect(rest).toEqual([])
    expect(m).toMatchObject({
      start: [1, 0],
      end: [2, 13],
      pre: 'La ',
      match: 'PALABRA escóndida',
      post: ' del capítulo.',
    })
  })

  it('ignora guiones opcionales y tildes sueltas, y respeta el límite', () => {
    expect(findText(['camio\u00adneta'], 'camioneta')).toHaveLength(1)
    expect(findText(['cafe\u0301 solo'], 'café')[0]).toMatchObject({ start: [0, 0], end: [0, 4] })
    expect(findText(['a a a a a'], 'a', 3)).toHaveLength(3)
    expect(findText(['algo'], '   ')).toEqual([])
    expect(findText(['uno (dos) [tres]'], '(DOS) [')).toHaveLength(1)
  })

  it('un libro largo se busca deprisa', () => {
    const parts = Array.from({ length: 20_000 }, (_, i) => `Párrafo ${i} con algo de texto. `)
    const t0 = Date.now()
    expect(findText(parts, 'parrafo 19999')).toHaveLength(1)
    expect(Date.now() - t0).toBeLessThan(3000)
  })
})

describe('voz: el texto en frases', () => {
  it('corta por frases y, si son largas, por comas o espacios', () => {
    expect(speechChunks('Hola, ¿qué tal? Bien.  «Y tú.» Fin')).toEqual([
      'Hola, ¿qué tal?',
      'Bien.',
      '«Y tú.»',
      'Fin',
    ])
    const long = speechChunks(`${'palabra '.repeat(80)}final`, 100)
    expect(long.every((c) => c.length <= 100)).toBe(true)
    expect(long.join(' ')).toBe(`${'palabra '.repeat(80)}final`)
    expect(speechChunks('x'.repeat(500), 100)).toHaveLength(5)
    expect(speechChunks('  ')).toEqual([])
  })
})

describe('«El mío»', () => {
  it('guarda y recupera solo la apariencia; lo nuevo no cambia lo guardado antes', () => {
    const p = { ...DEFAULT_READER_PREFS, theme: 'azul' as const, width: 40, voiceRate: 1.5 }
    const stored = readerPrefsFromStored({ ...DEFAULT_READER_PREFS, mine: lookOf(p) })
    const look = savedLook(stored)!
    expect(look).toMatchObject({ theme: 'azul', width: 40 })
    expect(look).not.toHaveProperty('voiceRate')
    expect(savedLook({ ...stored, mine: { theme: 'no-existe' } })).toBeNull()
    expect(savedLook(DEFAULT_READER_PREFS)).toBeNull()
    // Unas preferencias de la 0.20.5 (sin lo nuevo) siguen valiendo.
    expect(readerPrefsFromStored({ v: 2, theme: 'sepia', fontSize: 120 })).toMatchObject({
      theme: 'sepia',
      fontSize: 120,
      width: 34,
      resume: true,
    })
  })
})

describe('estantería', () => {
  const book = (o: Partial<ShelfBook> & { title: string }): ShelfBook => ({
    id: o.title,
    author: null,
    file: { id: 'a', name: 'a.epub', size: 1, mime: '' },
    state: null,
    progress: null,
    series: null,
    seriesNumber: null,
    tags: [],
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    ...o,
  })
  const books = [
    book({ title: 'Suelto', author: 'Ávila' }),
    book({ title: 'Diez', series: 'Saga', seriesNumber: 10, tags: ['x'] }),
    book({ title: 'Dos', series: 'Saga', seriesNumber: 2 }),
    book({
      title: 'Árbol',
      author: 'Zeta',
      progress: { fraction: 0.5, updatedAt: '2026-05-01' } as BookProgress,
    }),
  ]
  const titles = (b: ShelfBook[]) => b.map((x) => x.title)
  it('busca, filtra y ordena', () => {
    expect(titles(shelfFilter(books, 'saga', null))).toEqual(['Diez', 'Dos'])
    expect(titles(shelfFilter(books, 'arbol zeta', null))).toEqual(['Árbol'])
    expect(titles(shelfFilter(books, '', 'x'))).toEqual(['Diez'])
    expect(titles(shelfSort(books, 'serie'))).toEqual(['Dos', 'Diez', 'Árbol', 'Suelto'])
    expect(titles(shelfSort(books, 'titulo'))).toEqual(['Árbol', 'Diez', 'Dos', 'Suelto'])
    expect(titles(shelfSort(books, 'autor')).slice(0, 2)).toEqual(['Suelto', 'Árbol'])
    expect(titles(shelfSort(books, 'reciente'))[0]).toBe('Árbol')
  })
})
