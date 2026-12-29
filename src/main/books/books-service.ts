import {
  BOOK_ENTITY,
  FINISHED_FRACTION,
  bookProgressSchema,
  readerPrefsFromStored,
  readerPrefsSchema,
  readingGoalSchema,
  readingSessionSchema,
  type BookProgress,
  type BookProgressInput,
  type BookStats,
  type ReaderPrefs,
  type ReadingDay,
  type ReadingCuriosities,
  type ReadingGoal,
  type ReadingSession,
  type ReadingStats,
} from '@shared/books'
import { deflateSync, inflateSync } from 'node:zlib'
import { bookFormat } from '@shared/books'
import { countWords, searchSections, tidyText, type LibraryResult } from '@shared/library-search'
import type { BookSection } from '@shared/reader-messages'
import { localDateOf, shiftDate, todayIn } from '@shared/data/dates'
import type { FileRef } from '@shared/data/fields'
import { AppError } from '@shared/errors'
import type { SqliteDb } from '../db/connection'
import { CHANGES_KEY } from '../sync/sync-service'
import type { VaultService } from '../vault/vault-service'

/**
 * Biblioteca (fase 15, D-123): por dónde va cada libro, los ratos de lectura y sus
 * estadísticas. Los libros son registros de la entidad `libro` (motor de datos); esto
 * guarda lo que cambia con cada página, fuera del historial de cambios.
 */

const GOAL_KEY = 'books.goal'
/** Uno por libro, para que lo cambiado en dos equipos se junte (D-150). */
const OFF_AVERAGE = 'books.fueraDeMedia.'
const PREFS_KEY = (device: 'escritorio' | 'movil') => `books.prefs.${device}`
/** Un día cuenta para la racha con al menos un minuto de lectura. */
const STREAK_MIN_SECONDS = 60
const DAYS_SHOWN = 365

/** Una página de papel. */
const WORDS_PER_PAGE = 300
/** Con menos palabras por página que estas, un PDF está escaneado. */
const SCANNED_BELOW = 40
const PAGES_PER_MOVE = 3

interface BookSize {
  words: number | null
  length: number | null
}

/** Cuántas por hora o por minuto (`per`, en segundos); null si se ha leído menos de `min`. */
function pace(seconds: number, read: number, per: number, min: number): number | null {
  return seconds >= min && read > 0 ? Math.round(read / (seconds / per)) : null
}

interface ProgressRow {
  record_id: string
  location: string
  fraction: number
  page: number | null
  pages: number | null
  chapter: string | null
  updated_at: string
}

export interface BooksServiceOptions {
  now?: () => Date
  onChange?: () => void
}

export class BooksService {
  /** Palabras de cada libro, por archivo (el id sale de su contenido: no cambian). */
  private readonly words = new Map<string, number>()

  constructor(
    private readonly vault: VaultService,
    private readonly opts: BooksServiceOptions = {},
  ) {}

  private get db(): SqliteDb {
    return this.vault.sqlite
  }

  private now(): Date {
    return this.opts.now?.() ?? new Date()
  }

  private zone(): string {
    return this.vault.data.getProfile().timeZone
  }

  private read(key: string): unknown {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      { value: string } | undefined
    return r ? JSON.parse(r.value) : undefined
  }

  private write(key: string, value: unknown): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), this.now().toISOString())
  }

  /** Cambio que cuenta para la sincronización entre equipos. */
  private touched(): void {
    const n = this.read(CHANGES_KEY)
    this.write(CHANGES_KEY, (typeof n === 'number' ? n : 0) + 1)
  }

  private requireBook(recordId: string): void {
    const r = this.db
      .prepare('SELECT entity FROM records WHERE id = ? AND deleted_at IS NULL')
      .get(recordId) as { entity: string } | undefined
    if (r?.entity !== BOOK_ENTITY) throw new AppError('INVALID_INPUT')
  }

  // --- Posición -----------------------------------------------------------------------

  private toProgress(r: ProgressRow): BookProgress {
    return {
      recordId: r.record_id,
      location: r.location,
      fraction: r.fraction,
      page: r.page,
      pages: r.pages,
      chapter: r.chapter,
      updatedAt: r.updated_at,
    }
  }

  progress(recordId: string): BookProgress | null {
    const r = this.db.prepare('SELECT * FROM book_progress WHERE record_id = ?').get(recordId) as
      ProgressRow | undefined
    return r ? this.toProgress(r) : null
  }

  allProgress(): BookProgress[] {
    const rows = this.db.prepare('SELECT * FROM book_progress').all() as ProgressRow[]
    return rows.map((r) => this.toProgress(r))
  }

  setProgress(input: BookProgressInput): BookProgress {
    const p = bookProgressSchema.parse(input)
    this.requireBook(p.recordId)
    const at = this.now().toISOString()
    this.db
      .prepare(
        `INSERT INTO book_progress (record_id, location, fraction, page, pages, chapter, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(record_id) DO UPDATE SET location = excluded.location,
           fraction = excluded.fraction, page = excluded.page, pages = excluded.pages,
           chapter = excluded.chapter, updated_at = excluded.updated_at`,
      )
      .run(p.recordId, p.location, p.fraction, p.page, p.pages, p.chapter, at)
    this.touched()
    this.opts.onChange?.()
    return { ...p, updatedAt: at }
  }

  /**
   * Al abrir un libro «Por leer» (o sin estado) pasa a «Leyendo» con la fecha de hoy.
   * Devuelve por dónde iba.
   */
  open(recordId: string): BookProgress | null {
    this.requireBook(recordId)
    const fields = this.fieldIds()
    const rec = this.vault.data.get(recordId)
    const state = rec.values[fields.estado]
    const patch: Record<string, unknown> = {}
    if (state === undefined || state === null || state === 'por-leer')
      patch[fields.estado] = 'leyendo'
    if (!rec.values[fields.empezado]) patch[fields.empezado] = todayIn(this.zone(), this.now())
    if (Object.keys(patch).length) this.vault.data.update(recordId, patch)
    return this.progress(recordId)
  }

  /** Terminado: estado «Leído» y la fecha de hoy (si no la tenía). */
  finish(recordId: string): void {
    this.requireBook(recordId)
    const fields = this.fieldIds()
    const rec = this.vault.data.get(recordId)
    const patch: Record<string, unknown> = { [fields.estado]: 'leido' }
    if (!rec.values[fields.terminado]) patch[fields.terminado] = todayIn(this.zone(), this.now())
    this.vault.data.update(recordId, patch)
  }

  private fieldIds(): Record<'estado' | 'empezado' | 'terminado' | 'archivo', string> {
    const byKey = new Map(this.vault.data.listFields(BOOK_ENTITY).map((f) => [f.key, f.id]))
    const get = (k: string) => {
      const id = byKey.get(k)
      if (!id) throw new AppError('INVALID_INPUT')
      return id
    }
    return {
      estado: get('estado'),
      empezado: get('empezado'),
      terminado: get('terminado'),
      archivo: get('archivo'),
    }
  }

  /**
   * Archivos de los libros (fuera de la papelera). En el móvil se bajan siempre aunque
   * pasen del límite de descarga automática: son para leerlos allí.
   */
  bookFileIds(): Set<string> {
    let archivo: string
    try {
      archivo = this.fieldIds().archivo
    } catch {
      return new Set()
    }
    const rows = this.db
      .prepare(`SELECT data FROM records WHERE entity = ? AND deleted_at IS NULL`)
      .all(BOOK_ENTITY) as { data: string }[]
    const ids = new Set<string>()
    for (const r of rows) {
      const files = (JSON.parse(r.data) as Record<string, unknown>)[archivo]
      if (Array.isArray(files)) for (const f of files as FileRef[]) ids.add(f.id)
    }
    return ids
  }

  // --- Buscar en toda la biblioteca (D-147) ---------------------------------------------

  /** Los libros con su primer archivo. */
  private shelf(): { id: string; title: string; author: string | null; file: FileRef }[] {
    const fields = this.vault.data.listFields(BOOK_ENTITY)
    const autor = fields.find((f) => f.key === 'autor')?.id ?? ''
    const archivo = this.fieldIds().archivo
    return this.vault.data.query(BOOK_ENTITY, { filters: [] }).flatMap((r) => {
      const file = (r.values[archivo] as FileRef[] | undefined)?.[0]
      const author = r.values[autor]
      return file
        ? [{ id: r.id, title: r.title, author: typeof author === 'string' ? author : null, file }]
        : []
    })
  }

  /** Libros de los que aún no se ha sacado el texto, y los que no están en este equipo. */
  textStatus(): { missing: { fileId: string; name: string; size: number }[]; away: number } {
    const store = this.vault.data.files
    const all = this.shelf().filter((b) => !store.exists(b.file.id, 'text'))
    const here = all.filter((b) => store.exists(b.file.id))
    return {
      missing: here.map((b) => ({ fileId: b.file.id, name: b.file.name, size: b.file.size })),
      away: all.length - here.length,
    }
  }

  /** Guarda el texto de un libro, comprimido y cifrado. Vacío si no se ha podido leer. */
  saveText(fileId: string, sections: BookSection[]): void {
    if (!this.shelf().some((b) => b.file.id === fileId)) throw new AppError('INVALID_INPUT')
    const tidy = sections.map(([i, label, text]): BookSection => [i, label, tidyText(text)])
    this.words.delete(fileId)
    this.vault.data.files.saveText(fileId, deflateSync(JSON.stringify(tidy)))
  }

  /** Busca en todos los libros. De uno en uno, sin parar lo demás. */
  async searchAll(query: string): Promise<LibraryResult[]> {
    const out: LibraryResult[] = []
    const store = this.vault.data.files
    for (const b of this.shelf()) {
      if (!store.exists(b.file.id, 'text')) continue
      let sections: BookSection[]
      try {
        sections = JSON.parse(
          inflateSync(store.read(b.file.id, 'text')).toString(),
        ) as BookSection[]
      } catch {
        // Un texto dañado se rehace la próxima vez.
        store.removeText(b.file.id)
        continue
      }
      const { hits, total } = searchSections(sections, query)
      if (total)
        out.push({
          recordId: b.id,
          title: b.title,
          author: b.author,
          pdf: bookFormat(b.file.name) === 'pdf',
          hits,
          total,
        })
      await new Promise((r) => setTimeout(r))
      if (this.vault.status().state !== 'unlocked') return []
    }
    return out.sort((a, b) => b.total - a.total)
  }

  // --- Curiosidades (D-148) ---------------------------------------------------------------

  curiosities(): ReadingCuriosities {
    const tz = this.zone()
    const rows = this.db
      .prepare(
        `SELECT record_id AS id, started_at AS at, seconds, pages,
           MAX(to_fraction - from_fraction, 0) AS advanced FROM reading_sessions`,
      )
      .all() as { id: string; at: string; seconds: number; pages: number; advanced: number }[]
    const hours = Array.from({ length: 24 }, () => 0)
    const weekdays = Array.from({ length: 7 }, () => 0)
    const hourOf = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: tz,
    })
    let longest = 0
    let seconds = 0
    const progressOf = new Map(this.allProgress().map((p) => [p.recordId, p]))
    const shelf = new Map(this.shelf().map((b) => [b.id, b]))
    const perBook = new Map<string, BookSize & { seconds: number; read: number }>()
    for (const r of rows) {
      const h = Number(hourOf.format(new Date(r.at)))
      if (h >= 0 && h < 24) hours[h]! += r.seconds
      const day = localDateOf(r.at, tz)
      // Lunes, 0.
      weekdays[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7]! += r.seconds
      longest = Math.max(longest, r.seconds)
      seconds += r.seconds
      let b = perBook.get(r.id)
      if (!b) {
        const file = shelf.get(r.id)?.file
        b = {
          seconds: 0,
          read: 0,
          ...(file
            ? this.sizeOf(file, progressOf.get(r.id)?.pages ?? null)
            : { words: null, length: null }),
        }
        perBook.set(r.id, b)
      }
      b.seconds += r.seconds
      // Parte del libro leída. Un salto (índice, barra) avanza mucho con un solo movimiento:
      // como mucho, unas páginas por cada vez que se ha movido.
      if (b.length) b.read += Math.min(r.advanced, (r.pages * PAGES_PER_MOVE) / b.length)
    }
    const s = this.stats()
    const titles = new Map(
      this.vault.data.query(BOOK_ENTITY, { filters: [] }).map((b) => [b.id, b.title]),
    )
    const spent = [...perBook]
      .flatMap(([recordId, b]) => {
        const title = titles.get(recordId)
        if (!title || b.seconds < 60) return []
        return [
          {
            recordId,
            title,
            seconds: b.seconds,
            length: b.length,
            wordsPerMinute: pace(b.seconds, b.read * (b.words ?? 0), 60, 300),
            pagesPerHour: pace(b.seconds, b.read * (b.length ?? 0), 3600, 300),
            counts: this.read(OFF_AVERAGE + recordId) !== true,
            read: b.read,
            words: b.words,
          },
        ]
      })
      .sort((a, b) => b.seconds - a.seconds)
    // La media sale solo de los libros de esta lista que cuentan: se puede comprobar a ojo.
    const average = (k: 'words' | 'length', per: number) => {
      const counted = spent.filter((b) => b.counts && b[k])
      return pace(
        counted.reduce((n, b) => n + b.seconds, 0),
        counted.reduce((n, b) => n + b.read * b[k]!, 0),
        per,
        // Con menos de media hora no hay ritmo fiable.
        1800,
      )
    }
    const last = [...new Set(s.days.filter((d) => d.seconds > 0).map((d) => d.day))]
    const recent = s.days.slice(-30).reduce((n, d) => n + d.seconds, 0) / 30
    return {
      hours,
      weekdays,
      longest,
      totalSeconds: seconds,
      wordsPerMinute: average('words', 60),
      pagesPerHour: average('length', 3600),
      spent: spent.map(({ read: _, words: __, ...b }) => b),
      // Los libros leídos de los que aún no se han contado las palabras.
      toMeasure: spent.flatMap((b) => {
        const f = shelf.get(b.recordId)?.file
        const files = this.vault.data.files
        return f && files.exists(f.id) && !files.exists(f.id, 'text')
          ? [{ fileId: f.id, name: f.name, size: f.size }]
          : []
      }),
      readingDays: last.length,
      bestStreak: s.bestStreak,
      perDay: Math.round(recent),
      books: s.books
        .flatMap((b) => {
          const fraction = progressOf.get(b.recordId)?.fraction ?? 0
          const title = titles.get(b.recordId)
          if (!title || !b.fractionPerHour || fraction >= FINISHED_FRACTION) return []
          const left = ((1 - fraction) / b.fractionPerHour) * 3600
          return [
            { title, left: Math.round(left), days: recent >= 60 ? Math.ceil(left / recent) : null },
          ]
        })
        .sort((a, b) => a.left - b.left)
        .slice(0, 5),
    }
  }

  /**
   * Lo largo que es un libro (D-151): sus palabras y sus páginas (las del PDF o, en los demás,
   * como en papel). Null si aún no se sabe, o si es un PDF escaneado, que no tiene texto.
   */
  private sizeOf(file: FileRef, pdfPages: number | null): BookSize {
    const words = this.wordsOf(file)
    if (bookFormat(file.name) === 'pdf') {
      const length = pdfPages || null
      // Escaneado con algún texto suelto (portada, sellos): esas palabras no son el libro.
      const sparse = !words || !length || words / length < SCANNED_BELOW
      return { words: sparse ? null : words, length }
    }
    return { words, length: words && Math.max(1, Math.round(words / WORDS_PER_PAGE)) }
  }

  private wordsOf(file: FileRef): number | null {
    const known = this.words.get(file.id)
    if (known !== undefined) return known || null
    const store = this.vault.data.files
    if (!store.exists(file.id, 'text')) return null
    try {
      const sections = JSON.parse(
        inflateSync(store.read(file.id, 'text')).toString(),
      ) as BookSection[]
      const n = sections.reduce((sum, [, , text]) => sum + countWords(text), 0)
      this.words.set(file.id, n)
      return n || null
    } catch {
      store.removeText(file.id)
      return null
    }
  }

  /** Que un libro cuente o no para la media (D-150). */
  setCounts(recordId: string, counts: boolean): void {
    this.requireBook(recordId)
    this.write(OFF_AVERAGE + recordId, !counts)
    this.touched()
    this.opts.onChange?.()
  }

  // --- Ratos de lectura ----------------------------------------------------------------

  /** Guarda (o actualiza, mismo id) un rato de lectura. */
  saveSession(input: ReadingSession): void {
    const s = readingSessionSchema.parse(input)
    this.requireBook(s.recordId)
    if (Date.parse(s.endedAt) < Date.parse(s.startedAt)) throw new AppError('INVALID_INPUT')
    const day = localDateOf(s.startedAt, this.zone())
    this.db
      .prepare(
        `INSERT INTO reading_sessions (id, record_id, day, started_at, ended_at, seconds,
           from_fraction, to_fraction, pages)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET ended_at = excluded.ended_at, seconds = excluded.seconds,
           to_fraction = excluded.to_fraction, pages = excluded.pages
         WHERE reading_sessions.record_id = excluded.record_id`,
      )
      .run(
        s.id,
        s.recordId,
        day,
        s.startedAt,
        s.endedAt,
        s.seconds,
        s.fromFraction,
        s.toFraction,
        s.pages,
      )
    this.touched()
    this.opts.onChange?.()
  }

  // --- Objetivo y apariencia ------------------------------------------------------------

  goal(): ReadingGoal {
    const r = readingGoalSchema.safeParse(this.read(GOAL_KEY))
    return r.success ? r.data : { booksPerYear: null }
  }

  setGoal(goal: ReadingGoal): ReadingGoal {
    const g = readingGoalSchema.parse(goal)
    this.write(GOAL_KEY, g)
    this.touched()
    this.opts.onChange?.()
    return g
  }

  /** La apariencia se guarda por tipo de equipo: el móvil y el ordenador no se leen igual. */
  prefs(device: 'escritorio' | 'movil'): ReaderPrefs {
    return readerPrefsFromStored(this.read(PREFS_KEY(device)))
  }

  setPrefs(device: 'escritorio' | 'movil', prefs: ReaderPrefs): ReaderPrefs {
    const p = readerPrefsSchema.parse(prefs)
    this.write(PREFS_KEY(device), p)
    this.touched()
    return p
  }

  // --- Estadísticas ------------------------------------------------------------------

  stats(): ReadingStats {
    const tz = this.zone()
    const today = todayIn(tz, this.now())
    const first = shiftDate(today, -(DAYS_SHOWN - 1))
    const perDay = new Map(
      (
        this.db
          .prepare(
            `SELECT day, SUM(seconds) AS seconds, SUM(pages) AS pages FROM reading_sessions
             GROUP BY day`,
          )
          .all() as { day: string; seconds: number; pages: number }[]
      ).map((r) => [r.day, r]),
    )
    const days: ReadingDay[] = []
    for (let d = first; d <= today; d = shiftDate(d, 1)) {
      const r = perDay.get(d)
      days.push({ day: d, seconds: r?.seconds ?? 0, pages: r?.pages ?? 0 })
    }

    // Racha: días seguidos con lectura hasta hoy (o hasta ayer si hoy aún no has leído).
    const read = (d: string) => (perDay.get(d)?.seconds ?? 0) >= STREAK_MIN_SECONDS
    let streak = 0
    let d = read(today) ? today : shiftDate(today, -1)
    while (read(d)) {
      streak++
      d = shiftDate(d, -1)
    }
    let bestStreak = 0
    let run = 0
    let prev: string | null = null
    for (const day of [...perDay.keys()].filter(read).sort()) {
      run = prev && shiftDate(prev, 1) === day ? run + 1 : 1
      bestStreak = Math.max(bestStreak, run)
      prev = day
    }

    const books: BookStats[] = (
      this.db
        .prepare(
          `SELECT record_id, SUM(seconds) AS seconds, COUNT(*) AS n,
             SUM(MAX(to_fraction - from_fraction, 0)) AS advanced
           FROM reading_sessions GROUP BY record_id`,
        )
        .all() as { record_id: string; seconds: number; n: number; advanced: number }[]
    ).map((r) => ({
      recordId: r.record_id,
      seconds: r.seconds,
      sessions: r.n,
      // Con menos de 5 minutos leídos no hay ritmo fiable.
      fractionPerHour: r.seconds >= 300 && r.advanced > 0 ? r.advanced / (r.seconds / 3600) : null,
    }))

    const finishedByYear: Record<string, number> = {}
    let terminado: string | null
    try {
      terminado = this.fieldIds().terminado
    } catch {
      terminado = null
    }
    if (terminado) {
      const rows = this.db
        .prepare(`SELECT data FROM records WHERE entity = ? AND deleted_at IS NULL`)
        .all(BOOK_ENTITY) as { data: string }[]
      for (const r of rows) {
        const v = (JSON.parse(r.data) as Record<string, unknown>)[terminado]
        if (typeof v === 'string' && /^\d{4}-/.test(v)) {
          const y = v.slice(0, 4)
          finishedByYear[y] = (finishedByYear[y] ?? 0) + 1
        }
      }
    }
    const year = Number(today.slice(0, 4))
    const total = this.db
      .prepare('SELECT COALESCE(SUM(seconds), 0) AS s FROM reading_sessions')
      .get() as { s: number }

    return {
      today: days.at(-1)!,
      streak,
      bestStreak: Math.max(bestStreak, streak),
      days,
      finishedByYear,
      year: { year, finished: finishedByYear[String(year)] ?? 0, goal: this.goal().booksPerYear },
      totalSeconds: total.s,
      books,
    }
  }
}
