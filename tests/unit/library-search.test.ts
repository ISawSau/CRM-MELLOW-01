import { afterEach, describe, expect, it } from 'vitest'
import { countWords, HITS_PER_BOOK, searchSections, tidyText } from '@shared/library-search'
import { Peek } from '../../src/renderer/src/books/peek'
import { weekToShow } from '@shared/week'
import { BooksService } from '../../src/main/books/books-service'
import { FinanceService } from '../../src/main/finance/finance-service'
import { NewsService } from '../../src/main/news/news-service'
import { Notifier } from '../../src/main/notifier'
import type { Platform } from '../../src/main/platform'
import { VaultService } from '../../src/main/vault/vault-service'
import { WeekService } from '../../src/main/week-service'
import { TEST_KDF, tempDir } from './helpers'

const vaults: VaultService[] = []
afterEach(() => {
  for (const v of vaults.splice(0)) v.dispose()
})

async function setup() {
  const vault = new VaultService({ kdf: TEST_KDF })
  vaults.push(vault)
  await vault.create(tempDir(), 'Boveda', 'contraseña de prueba')
  // Domingo.
  let now = new Date('2026-06-14T17:00:00Z')
  const books = new BooksService(vault, { now: () => now })
  const fields = vault.data.listFields('libro')
  const id = (k: string) => fields.find((f) => f.key === k)!.id
  const add = (title: string, name: string, extra: Record<string, unknown> = {}) => {
    const file = vault.data.importBuffer(name, Buffer.from(`contenido de ${title}`))
    const rec = vault.data.create('libro', { [id('archivo')]: [file], ...extra }, { title })
    return { file: file.id, record: rec.id }
  }
  return { vault, books, add, id, setNow: (s: string) => (now = new Date(s)), now: () => now }
}

describe('buscar en toda la biblioteca (D-147)', () => {
  it('sin tildes ni mayúsculas, con su sitio exacto y el texto de verdad', () => {
    const { hits, total } = searchSections(
      [
        [0, 'Uno', tidyText('El interés  es\n el precio del tiempo.')],
        [4, null, tidyText('INTERÉS compuesto y otro inte\u00adrés; el de\u0301bil.')],
      ],
      'interes',
    )
    expect(total).toBe(3)
    expect(hits.map((h) => [h.section, h.label, h.nth, h.match])).toEqual([
      [0, 'Uno', 0, 'interés'],
      [4, null, 0, 'INTERÉS'],
      [4, null, 1, 'interés'],
    ])
    expect(hits[0]).toMatchObject({ pre: 'El ', post: ' es el precio del tiempo.' })
    expect(searchSections([[0, null, tidyText('de\u0301bil')]], 'débil').total).toBe(1)
    expect(searchSections([[0, null, 'a a a']], 'a').total).toBe(0)
    expect(countWords(tidyText('El  cálculo — «económico»,\n1920 .'))).toBe(4)
    const many = searchSections([[0, null, 'oro '.repeat(100)]], 'oro')
    expect([many.hits.length, many.total]).toEqual([HITS_PER_BOOK, 100])
  })

  it('prepara cada libro una vez, busca en todos y rehace lo dañado', async () => {
    const { vault, books, add } = await setup()
    const a = add('Socialismo', 'a.epub')
    const b = add('Manual', 'b.pdf')
    expect(books.textStatus()).toMatchObject({
      missing: [{ fileId: expect.any(String) }, { fileId: expect.any(String) }],
      away: 0,
    })
    books.saveText(a.file, [[0, 'Cap. 1', 'El cálculo económico es imposible.']])
    books.saveText(b.file, [
      [3, null, 'Cálculo, y más cálculo.'],
      [9, null, 'Nada.'],
    ])
    expect(books.textStatus().missing).toEqual([])
    expect(
      (await books.searchAll('CALCULO')).map((r) => [r.title, r.total, r.pdf, r.hits[0]?.section]),
    ).toEqual([
      ['Manual', 2, true, 3],
      ['Socialismo', 1, false, 0],
    ])
    expect(await books.searchAll('inexistente')).toEqual([])
    vault.data.files.saveText(a.file, Buffer.from('roto'))
    expect((await books.searchAll('calculo')).map((r) => r.title)).toEqual(['Manual'])
    expect(books.textStatus().missing.map((m) => m.fileId)).toEqual([a.file])
    expect(() => books.saveText('0'.repeat(64), [])).toThrow()
  })
})

describe('mirar un resultado no es leer (D-147)', () => {
  it('recolocar el texto no cuenta; pasar páginas con calma, sí', () => {
    let now = 0
    const peek = new Peek(() => now)
    // El lector se recoloca varias veces al abrir.
    for (let i = 0; i < 10; i++) {
      now += 200
      expect(peek.moved(`sitio-${i}`)).toBe(false)
    }
    // Avisos repetidos del mismo sitio.
    for (let i = 0; i < 10; i++) {
      now += 5000
      expect(peek.moved('sitio-9')).toBe(false)
    }
    expect(peek.moved('pagina-1')).toBe(false)
    now += 40_000
    expect(peek.moved('pagina-2')).toBe(false)
    now += 40_000
    expect(peek.moved('pagina-3')).toBe(true)
  })
})

describe('curiosidades (D-148)', () => {
  it('horas, días, ritmo y lo que queda', async () => {
    const { books, add } = await setup()
    const a = add('Socialismo', 'a.epub')
    const session = (id: string, startedAt: string, minutes: number, from: number, to: number) =>
      books.saveSession({
        id: `sesion-${id}-0000`,
        recordId: a.record,
        startedAt,
        endedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
        seconds: minutes * 60,
        fromFraction: from,
        toFraction: to,
        pages: minutes,
      })
    // Sábado y domingo a las 22:00 y a las 9:00 de Madrid.
    session('1', '2026-06-13T20:00:00Z', 40, 0, 0.1)
    session('2', '2026-06-14T07:00:00Z', 20, 0.1, 0.25)
    books.setProgress({
      recordId: a.record,
      location: 'x',
      fraction: 0.25,
      page: null,
      pages: null,
      chapter: null,
    })
    const c = books.curiosities()
    expect([c.hours[22], c.hours[9], c.weekdays[5], c.weekdays[6]]).toEqual([
      2400, 1200, 2400, 1200,
    ])
    expect(c).toMatchObject({
      longest: 2400,
      totalSeconds: 3600,
      pagesPerHour: null,
      readingDays: 2,
    })
    // Sin saber lo largo que es, no se inventa un ritmo (D-151).
    expect(c.toMeasure).toMatchObject([{ fileId: a.file, name: 'a.epub' }])
    books.saveText(a.file, [[0, null, 'x '.repeat(100 * 300)]])
    // 25 de sus 100 páginas en una hora, aunque la pantalla se haya movido 60 veces.
    expect(books.curiosities()).toMatchObject({
      wordsPerMinute: 125,
      pagesPerHour: 25,
      toMeasure: [],
    })
    // Un libro que solo se hojea se puede sacar de la media; sus horas se quedan (D-150).
    const b = add('Hojeado', 'b.epub')
    books.saveText(b.file, [[0, null, 'x '.repeat(300 * 300)]])
    books.saveSession({
      id: 'sesion-hojeado-1',
      recordId: b.record,
      startedAt: '2026-06-14T10:00:00Z',
      endedAt: '2026-06-14T11:00:00Z',
      seconds: 3600,
      fromFraction: 0,
      toFraction: 1,
      pages: 300,
    })
    expect(books.curiosities().pagesPerHour).toBe(163)
    books.setCounts(b.record, false)
    expect(books.curiosities()).toMatchObject({
      pagesPerHour: 25,
      totalSeconds: 7200,
      spent: [
        {
          title: 'Socialismo',
          seconds: 3600,
          length: 100,
          wordsPerMinute: 125,
          pagesPerHour: 25,
          counts: true,
        },
        { title: 'Hojeado', seconds: 3600, pagesPerHour: 300, counts: false },
      ],
    })
    books.setCounts(a.record, false)
    expect(books.curiosities().pagesPerHour).toBeNull()
    books.setCounts(b.record, true)
    expect(books.curiosities().pagesPerHour).toBe(300)
    expect(() => books.setCounts('no-existe', false)).toThrow()
    // Un salto por el índice no son páginas leídas.
    const j = add('Con salto', 'c.pdf')
    books.setProgress({
      recordId: j.record,
      location: '1',
      fraction: 0.9,
      page: 180,
      pages: 200,
      chapter: null,
    })
    books.saveSession({
      id: 'sesion-salto-1',
      recordId: j.record,
      startedAt: '2026-06-14T12:00:00Z',
      endedAt: '2026-06-14T13:00:00Z',
      seconds: 3600,
      fromFraction: 0,
      toFraction: 0.9,
      pages: 2,
    })
    expect(books.curiosities().spent.find((x) => x.title === 'Con salto')).toMatchObject({
      length: 200,
      // Sin su texto (o escaneado) no hay palabras, pero sí páginas.
      wordsPerMinute: null,
      pagesPerHour: 6,
    })
    // Escaneado con cuatro palabras sueltas: tampoco.
    const jump = () => books.curiosities().spent.find((x) => x.title === 'Con salto')
    expect(books.curiosities().toMeasure).toMatchObject([{ fileId: j.file }])
    books.saveText(j.file, [[1, null, 'Sello de la biblioteca']])
    expect(jump()).toMatchObject({ wordsPerMinute: null, pagesPerHour: 6 })
    // Un cuarto del libro por hora: quedan 3 horas.
    expect(c.books).toMatchObject([{ title: 'Socialismo', left: 10_800 }])
  })
})

describe('resumen de la semana (D-149)', () => {
  it('de lunes a domingo; se ve el domingo y el lunes', () => {
    expect(weekToShow('2026-06-14')).toEqual({ from: '2026-06-08', to: '2026-06-14', fresh: true })
    expect(weekToShow('2026-06-15')).toEqual({ from: '2026-06-08', to: '2026-06-14', fresh: true })
    expect(weekToShow('2026-06-17')).toEqual({ from: '2026-06-08', to: '2026-06-14', fresh: false })
  })

  it('junta lectura, dinero, tareas y lo que viene, y avisa una vez', async () => {
    const { vault, books, add, id, setNow, now } = await setup()
    const finance = new FinanceService(vault, { now, ecbUrl: null })
    const news = new NewsService(vault, { now, baseUrl: null })
    const week = new WeekService(vault, books, finance, news, now)
    expect(week.ready()).toBe(false)
    const a = add('Socialismo', 'a.epub', { [id('terminado')]: '2026-06-10' })
    books.saveSession({
      id: 'sesion-semana-1',
      recordId: a.record,
      startedAt: '2026-06-10T10:00:00Z',
      endedAt: '2026-06-10T10:30:00Z',
      seconds: 1800,
      fromFraction: 0,
      toFraction: 0.1,
      pages: 12,
    })
    const mov = (mid: string, date: string, amount: number) =>
      finance.save({
        id: `movimiento-${mid}`,
        date,
        type: 'gasto',
        amount,
        currency: 'EUR',
        scope: 'personal',
        concept: '',
        category: '',
      })
    mov('1', '2026-06-09', 1000)
    mov('2', '2026-06-07', 5000)
    finance.saveSubscription({
      id: 'suscripcion-1',
      name: 'Editor',
      amount: 1000,
      currency: 'EUR',
      period: 'mensual',
      anchor: '2026-01-17',
      scope: 'llc',
      category: '',
      notifyDays: null,
      active: true,
    })
    const due = vault.data.listFields('tarea').find((f) => f.key === 'fecha_limite')!.id
    vault.data.create('tarea', { [due]: '2026-06-16' }, { title: 'Llamar' })
    vault.data.create('tarea', { [due]: '2026-06-01' }, { title: 'Vieja' })
    expect(week.summary()).toMatchObject({
      from: '2026-06-08',
      reading: { seconds: 1800, pages: 12, days: 1, previous: 0, finished: ['Socialismo'] },
      money: { expense: 1000, income: 0 },
      tasks: { pending: 2, overdue: 1 },
      next: [
        { date: '2026-06-16', title: 'Llamar', kind: 'tarea' },
        { date: '2026-06-17', title: 'Editor', kind: 'suscripcion' },
      ],
    })
    const sent: string[] = []
    const platform = { notify: (_: string, b: string) => sent.push(b) } as unknown as Platform
    const notifier = new Notifier(
      vault,
      platform,
      undefined,
      now,
      undefined,
      undefined,
      undefined,
      () => week.ready(),
    )
    setNow('2026-06-14T10:00:00Z')
    notifier.checkWeek()
    expect(sent).toEqual([])
    setNow('2026-06-14T17:00:00Z')
    notifier.checkWeek()
    notifier.checkWeek()
    expect(sent).toEqual(['Tu resumen de la semana está listo en Inicio.'])
    setNow('2026-06-15T17:00:00Z')
    notifier.checkWeek()
    expect(sent).toHaveLength(1)
  })
})
