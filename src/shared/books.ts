import { z } from 'zod'
import { idSchema } from './data/fields'

/**
 * Biblioteca y lector (fase 15, D-123). Los libros son registros de la entidad `libro`
 * con su archivo en el almacén cifrado; la posición y los ratos de lectura van en tablas
 * propias (no en el historial de cambios del registro: cada página pasada no es un
 * cambio que deshacer).
 */

export const BOOK_ENTITY = 'libro'

/** Formatos que se abren: PDF con pdf.js; el resto con foliate-js. */
export const BOOK_EXTENSIONS = ['pdf', 'epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz'] as const
export type BookFormat = 'pdf' | 'ebook'

export function bookExtension(name: string): string {
  return name.toLowerCase().split('.').pop() ?? ''
}

export function isBookName(name: string): boolean {
  return (BOOK_EXTENSIONS as readonly string[]).includes(bookExtension(name))
}

export function bookFormat(name: string): BookFormat {
  return bookExtension(name) === 'pdf' ? 'pdf' : 'ebook'
}

/** Estados del libro (opciones del campo `estado`). */
export const BOOK_STATES = ['por-leer', 'leyendo', 'leido', 'abandonado'] as const
export type BookState = (typeof BOOK_STATES)[number]

/** A partir de aquí se da por terminado (los créditos y el índice final no cuentan). */
export const FINISHED_FRACTION = 0.985

// --- Posición ---------------------------------------------------------------------

export const bookProgressSchema = z.object({
  recordId: idSchema,
  /** CFI del ebook o número de página del PDF (como texto). */
  location: z.string().min(1).max(2000),
  fraction: z.number().min(0).max(1),
  page: z.number().int().min(0).max(1_000_000).nullable(),
  pages: z.number().int().min(0).max(1_000_000).nullable(),
  chapter: z.string().max(300).nullable(),
})
export type BookProgressInput = z.infer<typeof bookProgressSchema>
export interface BookProgress extends BookProgressInput {
  updatedAt: string
}

// --- Ratos de lectura ---------------------------------------------------------------

/** Un rato de lectura (se guarda mientras se lee y al cerrar). */
export const readingSessionSchema = z.object({
  /** Lo genera la interfaz: así guardar varias veces el mismo rato no lo duplica. */
  id: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/),
  recordId: idSchema,
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  /** Tiempo leyendo de verdad (sin los ratos sin pasar página). */
  seconds: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600),
  fromFraction: z.number().min(0).max(1),
  toFraction: z.number().min(0).max(1),
  /** Páginas pasadas. */
  pages: z.number().int().min(0).max(100_000),
})
export type ReadingSession = z.infer<typeof readingSessionSchema>

/** Sin pasar página en este tiempo, el rato deja de contar (te has ido a otra cosa). */
export const IDLE_LIMIT_SECONDS = 3 * 60
/** Un rato de menos de esto no se guarda (abrir y cerrar). */
export const MIN_SESSION_SECONDS = 20

export interface ReadingDay {
  /** AAAA-MM-DD en la zona horaria del perfil. */
  day: string
  seconds: number
  pages: number
}

export interface BookStats {
  recordId: string
  seconds: number
  sessions: number
  /** Fracción del libro leída por hora, con los ratos de este libro (null: sin datos). */
  fractionPerHour: number | null
}

export interface ReadingStats {
  today: ReadingDay
  /** Días seguidos leyendo (al menos un minuto), contando hoy o, si hoy aún no, ayer. */
  streak: number
  bestStreak: number
  /** Últimos 365 días, del más antiguo al más reciente (con ceros). */
  days: ReadingDay[]
  /** Libros terminados por año de la fecha «Terminado». */
  finishedByYear: Record<string, number>
  year: { year: number; finished: number; goal: number | null }
  totalSeconds: number
  /** Por libro, para el tiempo que queda. */
  books: BookStats[]
}

/** Datos curiosos de cómo lees (D-148): no son una meta, solo se miran. */
export interface ReadingCuriosities {
  /** Segundos leídos en cada hora del día (0…23) y cada día de la semana (lunes, 0). */
  hours: number[]
  weekdays: number[]
  /** El rato más largo sin parar, en segundos. */
  longest: number
  totalSeconds: number
  /** Medias de los libros que cuentan. */
  wordsPerMinute: number | null
  pagesPerHour: number | null
  /** Días del último año en los que has leído. */
  readingDays: number
  bestStreak: number
  /** Media de los últimos 30 días, en segundos. */
  perDay: number
  /** Tiempo dedicado a cada libro, de más a menos (D-150). */
  spent: {
    recordId: string
    title: string
    seconds: number
    /** Páginas que tiene (null: aún no se sabe). */
    length: number | null
    /** Null si no se saben sus palabras (un PDF escaneado no tiene texto). */
    wordsPerMinute: number | null
    pagesPerHour: number | null
    /** Cuenta para la media. */
    counts: boolean
  }[]
  /** Libros leídos de los que falta contar las palabras. */
  toMeasure: { fileId: string; name: string; size: number }[]
  /** Lo que queda de cada libro empezado, a tu ritmo. */
  books: { title: string; left: number; days: number | null }[]
}

export const readingGoalSchema = z.object({
  /** Libros al año (null: sin objetivo). */
  booksPerYear: z.number().int().min(1).max(1000).nullable(),
})
export type ReadingGoal = z.infer<typeof readingGoalSchema>

// --- Apariencia del lector ------------------------------------------------------------

export const READER_THEMES = [
  'app',
  'papel',
  'crema',
  'sepia',
  'gris',
  'azul',
  'noche',
  'negro',
  'propio',
] as const
export type ReaderTheme = (typeof READER_THEMES)[number]
/**
 * Tipos de letra (D-124): el del libro, los del sistema y cinco que van dentro de la app
 * (licencia OFL) para leer mejor: Tinos (la clásica, del estilo de Times, D-135), EB Garamond
 * (de libro antiguo), Literata
 * (hecha para leer en pantalla), Atkinson Hyperlegible (letras que no se confunden) y
 * OpenDyslexic (para dislexia o letra cansada).
 */
export const READER_FONTS = [
  'clasica',
  'garamond',
  'libro',
  'literata',
  'serif',
  'atkinson',
  'sans',
  'dislexia',
] as const
export type ReaderFont = (typeof READER_FONTS)[number]
export const BUNDLED_FONTS = ['clasica', 'garamond', 'literata', 'atkinson', 'dislexia'] as const
export type BundledFont = (typeof BUNDLED_FONTS)[number]
export function isBundledFont(f: string): f is BundledFont {
  return (BUNDLED_FONTS as readonly string[]).includes(f)
}
/** Tamaño de la letra (%): hasta 400 para quien lo necesite muy grande. */
export const FONT_SIZE_MIN = 60
export const FONT_SIZE_MAX = 400

/**
 * Versión de las preferencias guardadas. Las de antes de la 2 tenían el formato anterior por
 * defecto (colores de la app, la letra del libro y dos páginas si caben); al leerlas pasan
 * al clásico (D-135), que sigue a un toque en «Formato» → «El de antes».
 */
export const READER_PREFS_VERSION = 2

const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i)

export const readerPrefsSchema = z.object({
  v: z.number().int().default(READER_PREFS_VERSION),
  /** Por defecto, el formato clásico (D-135): papel blanco, letra de libro impreso, una página. */
  theme: z.enum(READER_THEMES).default('papel'),
  font: z.enum(READER_FONTS).default('clasica'),
  /** Tamaño del texto en %. */
  fontSize: z.number().int().min(FONT_SIZE_MIN).max(FONT_SIZE_MAX).default(100),
  /** Grosor: 0 normal, 1 más gruesa (trazo), 2 negrita. */
  weight: z.number().int().min(0).max(2).default(0),
  /** Espacio entre letras y palabras: 0 normal … 3 mucho más. */
  spacing: z.number().int().min(0).max(3).default(0),
  lineHeight: z.number().min(1).max(2.4).default(1.4),
  /** Márgenes laterales: 0 estrechos … 3 anchos. */
  margin: z.number().int().min(0).max(3).default(1),
  /** Márgenes de arriba y abajo: 0 estrechos … 3 muy anchos. */
  marginY: z.number().int().min(0).max(3).default(1),
  /** Ancho de la página, en veces el tamaño de la letra (34: unas 75-80 letras por línea). */
  width: z.number().int().min(20).max(80).default(34),
  /** Párrafos: como en el libro, con sangría o con hueco entre ellos. */
  paragraphs: z.enum(['libro', 'sangria', 'espacio']).default('libro'),
  /** Partir palabras con guiones al final de la línea. */
  hyphens: z.boolean().default(true),
  /** Colores del tema «A tu gusto». */
  ownBg: hexColor.default('#f7f1e3'),
  ownFg: hexColor.default('#2b2622'),
  justify: z.boolean().default(true),
  /** Página a página o desplazamiento continuo. */
  flow: z.enum(['paginado', 'continuo']).default('paginado'),
  /** Dos páginas a la vez si caben (ordenador y tableta en horizontal); por defecto, una. */
  spread: z.boolean().default(false),
  /** Movimiento al pasar página. */
  animate: z.boolean().default(true),
  /** Línea discreta abajo cuando los controles están ocultos. */
  info: z.enum(['nada', 'pagina', 'porcentaje', 'capitulo', 'libro']).default('pagina'),
  /** Qué hace tocar el libro: a los lados, casi todo avanza (una mano) o al revés. */
  taps: z.enum(['lados', 'avanza', 'reves']).default('lados'),
  /** Al abrir la app, seguir con el libro que se está leyendo. */
  resume: z.boolean().default(true),
  /** Voz: velocidad. */
  voiceRate: z.number().min(0.5).max(2.5).default(1),
  /** «El mío»: la apariencia guardada por el usuario (null: aún no hay). */
  mine: z.record(z.string().max(40), z.unknown()).nullable().default(null),
  /** Diccionario: buscar en internet lo que no esté en el equipo (D-152). */
  dictOnline: z.boolean().default(true),
  /** Atenuar la pantalla (0 nada … 70 %). */
  dim: z.number().int().min(0).max(70).default(0),
  /** Android: pasar página con los botones de volumen. */
  volumeKeys: z.boolean().default(true),
  /** PDF: invertir colores con los temas oscuros. */
  pdfInvert: z.boolean().default(true),
  /** PDF escaneado: realzar el texto (gris y más contraste) para páginas gastadas. */
  pdfEnhance: z.enum(['no', 'nitido', 'contraste']).default('no'),
  /** PDF: recortar los márgenes blancos (0 nada … 3 mucho) para que el texto salga mayor. */
  pdfCrop: z.number().int().min(0).max(3).default(0),
})
export type ReaderPrefs = z.infer<typeof readerPrefsSchema>
export const DEFAULT_READER_PREFS: ReaderPrefs = readerPrefsSchema.parse({})

/**
 * Formatos de un toque (D-135): el clásico (como un libro impreso, por defecto) y el de antes
 * de la 0.20.5 (los colores de la app, la letra del libro y dos páginas si caben).
 */
export const READER_FORMATS = {
  clasico: { theme: 'papel', font: 'clasica', lineHeight: 1.4, justify: true, spread: false },
  anterior: { theme: 'app', font: 'libro', lineHeight: 1.5, justify: true, spread: true },
} as const satisfies Record<string, Partial<ReaderPrefs>>
export type ReaderFormat = keyof typeof READER_FORMATS

/** Lo que guarda «El mío»: cómo se ve la página, no cómo se maneja el lector. */
const LOOK_KEYS = [
  'theme',
  'ownBg',
  'ownFg',
  'font',
  'fontSize',
  'weight',
  'spacing',
  'lineHeight',
  'margin',
  'marginY',
  'width',
  'paragraphs',
  'hyphens',
  'justify',
  'flow',
  'spread',
] as const satisfies readonly (keyof ReaderPrefs)[]

export function lookOf(p: ReaderPrefs): Partial<ReaderPrefs> {
  return Object.fromEntries(LOOK_KEYS.map((k) => [k, p[k]])) as Partial<ReaderPrefs>
}

/** La apariencia guardada, comprobada (null si no hay o ya no vale). */
export function savedLook(p: ReaderPrefs): Partial<ReaderPrefs> | null {
  if (!p.mine) return null
  const r = readerPrefsSchema.partial().safeParse(p.mine)
  if (!r.success) return null
  const known = new Set<string>(LOOK_KEYS)
  return Object.fromEntries(
    Object.entries(r.data).filter(([k]) => known.has(k) && k in p.mine!),
  ) as Partial<ReaderPrefs>
}

/** El formato de un toque que coincide con estas preferencias (null: uno a medida). */
export function readerFormatOf(p: ReaderPrefs): ReaderFormat | null {
  for (const [k, f] of Object.entries(READER_FORMATS) as [ReaderFormat, Partial<ReaderPrefs>][])
    if (Object.entries(f).every(([key, v]) => p[key as keyof ReaderPrefs] === v)) return k
  return null
}

/** Las preferencias guardadas, al día: las de antes de la versión 2 pasan al formato clásico. */
export function readerPrefsFromStored(raw: unknown): ReaderPrefs {
  const old =
    raw !== null && typeof raw === 'object' && !('v' in raw) && Object.keys(raw).length > 0
  const r = readerPrefsSchema.safeParse(
    old ? { ...raw, ...READER_FORMATS.clasico, v: READER_PREFS_VERSION } : (raw ?? {}),
  )
  return r.success ? r.data : DEFAULT_READER_PREFS
}

/** Colores de cada tema del lector («app» usa los de la interfaz y «propio», los elegidos). */
export const READER_THEME_COLORS: Record<
  Exclude<ReaderTheme, 'app' | 'propio'>,
  { bg: string; fg: string }
> = {
  papel: { bg: '#ffffff', fg: '#1d1b19' },
  crema: { bg: '#fbf7ee', fg: '#2b2622' },
  sepia: { bg: '#f4ecd8', fg: '#3b2f22' },
  gris: { bg: '#dedede', fg: '#222222' },
  azul: { bg: '#141c2b', fg: '#c9d3e3' },
  noche: { bg: '#1f1d1b', fg: '#d8d2c8' },
  negro: { bg: '#000000', fg: '#bdb7ad' },
}

export function isDarkReaderTheme(theme: ReaderTheme, appDark: boolean): boolean {
  return theme === 'app' || theme === 'propio'
    ? appDark
    : theme === 'azul' || theme === 'noche' || theme === 'negro'
}
