import { z } from 'zod'
import { t } from './i18n'

/**
 * Noticias de bolsa, oro y bancos centrales (fase 18 bis, SPEC §7.6, D-139). Se leen de los
 * canales RSS públicos de cada medio y se marcan con unas reglas a la vista, según la
 * escuela austriaca. No es una IA ni un consejo de inversión: mira las palabras del titular
 * y, en las decisiones de tipos de la Fed y el BCE, la nota oficial.
 */

export const NEWS_LEVELS = ['peligro', 'atencion', 'favorable', 'neutral'] as const
export type NewsLevel = (typeof NEWS_LEVELS)[number]

export const NEWS_TOPICS = ['metales', 'tipos', 'estado', 'bolsa', 'materias'] as const
export type NewsTopic = (typeof NEWS_TOPICS)[number]

export type RateDecision = 'baja' | 'sube' | 'mantiene'

export const NEWS_SECTIONS = ['economia', 'politica', 'austriaca'] as const
export type NewsSection = (typeof NEWS_SECTIONS)[number]

/** A quién afecta un movimiento político. */
export const NEWS_SCOPES = ['catalunya', 'espana', 'ue', 'mundo'] as const
export type NewsScope = (typeof NEWS_SCOPES)[number]

/** Qué es cada cosa de la parte de la escuela austriaca. */
export const NEWS_TYPES = ['charla', 'libro', 'video', 'articulo'] as const
export type NewsType = (typeof NEWS_TYPES)[number]

export interface NewsSource {
  id: string
  name: string
  kind: 'oficial' | 'prensa' | 'austriaca'
  lang: 'es' | 'en' | 'ca'
  feeds: readonly string[]
  /** Banco central: cómo se llama en los titulares propios. */
  bank?: string
  /** De dónde son sus noticias si el titular no lo dice. */
  scope?: NewsScope
  /** Se mira también en segundo plano, para los avisos. */
  watch?: true
  /** Se enseña todo; en los demás, solo lo que va de economía o de la escuela austriaca. */
  all?: true
}

/** Comprobadas el 28/12/2026: responden sin clave y traen noticias recientes. */
export const NEWS_SOURCES: readonly NewsSource[] = [
  {
    id: 'bce',
    name: 'BCE',
    kind: 'oficial',
    lang: 'en',
    feeds: ['https://www.ecb.europa.eu/rss/press.html'],
    bank: 'El BCE',
    watch: true,
  },
  {
    id: 'fed',
    name: 'Reserva Federal',
    kind: 'oficial',
    lang: 'en',
    feeds: ['https://www.federalreserve.gov/feeds/press_monetary.xml'],
    bank: 'La Reserva Federal',
    watch: true,
  },
  {
    id: 'boe',
    name: 'Banco de Inglaterra',
    kind: 'oficial',
    lang: 'en',
    feeds: ['https://www.bankofengland.co.uk/rss/news'],
    bank: 'El Banco de Inglaterra',
    watch: true,
  },
  {
    id: 'investing',
    name: 'Investing.com',
    kind: 'prensa',
    lang: 'es',
    // Materias primas y oro, bolsa, economía, indicadores y política mundial.
    feeds: [11, 25, 14, 95, 287].map((n) => `https://es.investing.com/rss/news_${n}.rss`),
    scope: 'mundo',
    watch: true,
  },
  {
    id: 'expansion',
    name: 'Expansión',
    kind: 'prensa',
    lang: 'es',
    feeds: ['mercados', 'economia', 'economia/politica'].map(
      (x) => `https://e00-expansion.uecdn.es/rss/${x}.xml`,
    ),
    scope: 'espana',
    watch: true,
  },
  {
    id: 'expansioncat',
    name: 'Expansión Catalunya',
    kind: 'prensa',
    lang: 'es',
    feeds: ['https://e00-expansion.uecdn.es/rss/catalunya.xml'],
    scope: 'catalunya',
  },
  {
    id: 'ara',
    name: 'Ara',
    kind: 'prensa',
    lang: 'ca',
    feeds: ['https://www.ara.cat/rss/politica/'],
    scope: 'catalunya',
    watch: true,
  },
  {
    id: 'naciodigital',
    name: 'Nació Digital',
    kind: 'prensa',
    lang: 'ca',
    feeds: ['https://www.naciodigital.cat/rss'],
    scope: 'catalunya',
  },
  {
    id: 'moncloa',
    name: 'La Moncloa',
    kind: 'prensa',
    lang: 'es',
    feeds: ['https://www.lamoncloa.gob.es/Paginas/rss.aspx'],
    scope: 'espana',
  },
  {
    id: 'libertaddigital',
    name: 'Libertad Digital',
    kind: 'prensa',
    lang: 'es',
    feeds: ['https://feeds2.feedburner.com/libertaddigital/portada'],
    scope: 'espana',
  },
  {
    id: 'theobjective',
    name: 'The Objective',
    kind: 'prensa',
    lang: 'es',
    feeds: ['https://theobjective.com/feed/'],
    scope: 'espana',
  },
  {
    id: 'comision',
    name: 'Comisión Europea',
    kind: 'prensa',
    lang: 'en',
    feeds: ['https://ec.europa.eu/commission/presscorner/api/rss?language=es&pagesize=10'],
    scope: 'ue',
  },
  {
    id: 'eurocamara',
    name: 'Parlamento Europeo',
    kind: 'prensa',
    lang: 'en',
    feeds: ['https://www.europarl.europa.eu/rss/doc/press-releases/es.xml'],
    scope: 'ue',
  },
  {
    id: 'euronews',
    name: 'Euronews',
    kind: 'prensa',
    lang: 'es',
    feeds: ['https://es.euronews.com/rss'],
    scope: 'mundo',
  },
  {
    id: 'juandemariana',
    name: 'Instituto Juan de Mariana',
    kind: 'austriaca',
    lang: 'es',
    feeds: ['https://juandemariana.org/feed/'],
    all: true,
  },
  {
    id: 'mises',
    name: 'Instituto Mises (YouTube)',
    kind: 'austriaca',
    lang: 'en',
    // Su web rechaza los lectores automáticos; su canal de YouTube tiene RSS propio.
    feeds: ['https://www.youtube.com/feeds/videos.xml?user=misesmedia'],
    all: true,
  },
  {
    id: 'ostrom',
    name: 'Institut Ostrom (Barcelona)',
    kind: 'austriaca',
    lang: 'ca',
    feeds: ['https://institutostrom.org/feed/'],
    all: true,
  },
  {
    id: 'cobden',
    name: 'The Cobden Centre',
    kind: 'austriaca',
    lang: 'en',
    feeds: ['https://www.cobdencentre.org/feed/'],
    all: true,
  },
  {
    id: 'woods',
    name: 'Tom Woods Show',
    kind: 'austriaca',
    lang: 'en',
    feeds: ['https://tomwoods.com/feed/'],
  },
  {
    id: 'bases',
    name: 'Fundación Bases',
    kind: 'austriaca',
    lang: 'es',
    feeds: ['https://fundacionbases.org/feed/'],
    all: true,
  },
  {
    id: 'elcato',
    name: 'El Cato',
    kind: 'austriaca',
    lang: 'es',
    feeds: ['https://www.elcato.org/rss.xml'],
  },
  {
    id: 'aier',
    name: 'AIER',
    kind: 'austriaca',
    lang: 'en',
    feeds: ['https://www.aier.org/feed/'],
  },
  {
    id: 'sfl',
    name: 'Students for Liberty',
    kind: 'austriaca',
    lang: 'en',
    feeds: ['https://studentsforliberty.org/feed/'],
  },
  {
    // Sin canal RSS: el servicio pregunta por los autores (BOOK_AUTHORS).
    id: 'libros',
    name: 'Open Library (libros nuevos)',
    kind: 'austriaca',
    lang: 'es',
    feeds: [],
    all: true,
  },
]

/** Autores de los que se buscan libros nuevos. */
export const BOOK_AUTHORS: readonly string[] = [
  'Jesús Huerta de Soto',
  'Philipp Bagus',
  'Juan Ramón Rallo',
  'Miguel Anxo Bastos',
  'Hans-Hermann Hoppe',
  'Ludwig von Mises',
  'Friedrich Hayek',
  'Murray Rothbard',
  'Carl Menger',
  'Walter Block',
  'Thomas E. Woods',
  'Robert P. Murphy',
  'Guido Hülsmann',
  'Per Bylund',
  'Saifedean Ammous',
  'Stephan Kinsella',
  'Daniel Lacalle',
  'Axel Kaiser',
  'Javier Milei',
]

/** Dónde mirar a mano las charlas de Barcelona: ninguna de estas agendas se puede leer sola. */
export const TALK_LINKS: readonly { name: string; url: string }[] = [
  { name: 'Institut Ostrom', url: 'https://institutostrom.org/' },
  { name: 'Instituto Juan de Mariana', url: 'https://juandemariana.org/' },
  {
    name: 'Meetup',
    url: 'https://www.meetup.com/find/?keywords=libertarian&location=es--Barcelona',
  },
  { name: 'Eventbrite', url: 'https://www.eventbrite.es/d/spain--barcelona/economia/' },
]

/** Días que se guardan los titulares (lo guardado con la estrella no caduca). */
export const KEEP_DAYS_OPTIONS = [7, 15, 30, 60, 90, 180] as const

/** Una marca cambiada por el usuario: de una noticia, o de todas las que digan algo (D-143). */
export const newsMarkSchema = z
  .object({
    id: z.string().max(64).nullable(),
    text: z.string().trim().min(3).max(120).nullable(),
    level: z.enum(NEWS_LEVELS),
  })
  .refine((m) => (m.id === null) !== (m.text === null))
export type NewsMark = z.infer<typeof newsMarkSchema>

const name = z.string().trim().min(2).max(60)
export const newsSettingsSchema = z.object({
  /** Medios apagados (los nuevos salen encendidos). */
  off: z.array(z.string().max(40)).max(50).default([]),
  keepDays: z.number().int().min(1).max(365).default(30),
  /** Temas que se siguen: palabras que tienen que salir en el titular. */
  follows: z.array(name).max(30).default([]),
  marks: z.array(newsMarkSchema).max(300).default([]),
  /** Autores añadidos a los de serie. */
  authors: z.array(name).max(30).default([]),
  /** Tareas creadas desde una charla: se avisa el día antes. */
  talks: z.array(z.string().max(64)).max(200).default([]),
})
export type NewsSettings = z.infer<typeof newsSettingsSchema>

/** Lo que se guarda de cada noticia: titular y enlace, nunca el artículo. */
export interface NewsItem {
  id: string
  source: string
  title: string
  url: string
  /** Fecha de publicación (ISO, UTC). */
  publishedAt: string
  /** Lo que dice la nota oficial de un banco central, si es una decisión de tipos. */
  decision: RateDecision | null
}

export interface NewsRow extends NewsItem {
  /** null: no encaja en ninguna pestaña y solo sale por un tema que se sigue. */
  section: NewsSection | null
  /** De qué va (economía). */
  topic: NewsTopic | null
  /** A quién afecta (política). */
  scope: NewsScope | null
  /** Qué es (escuela austriaca). */
  type: NewsType | null
  level: NewsLevel
  /** Regla que la ha marcado (clave de `NEWS_REASONS`), o null. */
  reason: string | null
  /** Se comenta, pero aún no es un hecho. */
  maybe: boolean
  /** La marca la ha puesto el usuario. */
  mine: boolean
  saved: boolean
  /** Temas seguidos con los que coincide. */
  follows: string[]
  /** La misma historia en otros medios. */
  others: Pick<NewsItem, 'id' | 'source' | 'title' | 'url' | 'publishedAt' | 'decision'>[]
}

export interface SavedNews extends NewsRow {
  note: string
  savedAt: string
}

/** Lo que se sabe de un autor (D-143). */
export interface AuthorInfo {
  name: string
  /** Sus libros que ya están en la biblioteca. */
  owned: { id: string; title: string; state: string | null }[]
  /** Sus libros en Open Library, del más nuevo al más antiguo; null: no se ha podido mirar. */
  works: { title: string; year: number | null; url: string; owned: boolean }[] | null
  news: NewsRow[]
}

export interface NewsList {
  items: NewsRow[]
  saved: SavedNews[]
  settings: NewsSettings
  /** Última vez que se han mirado las fuentes en esta sesión (ISO). */
  checkedAt: string | null
  /** Medios que no han respondido la última vez. */
  failed: string[]
}

/**
 * Sin `\p{…}`: el Node de Android no trae ICU y no lo entiende (D-101).
 * Minúsculas y sin acentos, con «bajó» distinto de la preposición «bajo».
 */
export function plain(s: string): string {
  return s
    .toLowerCase()
    .replace(/\bbajó(?![a-záéíóúüñ])/g, 'bajan')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`]/g, "'")
}

const TOPICS: readonly [NewsTopic, RegExp][] = [
  [
    'metales',
    /\b(oro(?! negro)|plata|platino|paladio|lingotes?|gold|silver|bullion|platinum|metal(es)? preciosos?|precious metals?)\b/,
  ],
  [
    'tipos',
    /\b(bce|ecb|fed|fomc|banxico|bancos? central(es)?|central bank(s|ing)?|federal (reserve|open market)|reserva federal|bank of (england|japan)|banco de (espana|japon|inglaterra)|tipos? de interes|tasas? de interes|interest rates?|bank rate|(subida|bajada|recorte|alza)s? de (los )?tipos|euribor|monetar(y|ia|io|ias|ios)|money supply|inflaci\w+|inflation\w*|deflaci\w+|deflation\w*|ipc|cpi|pce|euro digital|digital euro|cbdcs?)\b/,
  ],
  [
    'estado',
    /\b(deuda|deficit|superavit|el tesoro|bonos?|bund|letras del tesoro|treasur(y|ies)|bonds?|debt|impuestos?|tax(es|ation)?|fiscal\w*|arancel\w*|tariffs?|presupuest\w+|gasto publico|government spending|subsid\w+|subvenci\w+|rescates? (bancari\w+|publico)|bailouts?|expropia\w*|nacionaliz\w+|price (caps?|controls?)|control de precios|corralito|capital controls)\b/,
  ],
  [
    'materias',
    /\b(petroleo|crudo|brent|wti|gas (natural|europeo)|gnl|cobre|trigo|opep|oil|crude|copper|commodit\w+|materias primas)\b/,
  ],
  [
    'bolsa',
    /\b(bolsas?|ibex|wall street|nasdaq|s&p ?500|dow jones|stoxx|dax|nikkei|bursatil\w*|acciones|mercados|mercado de valores|stocks?|stock markets?|equit(y|ies)|recesion|recession|burbujas?|bubbles?)\b/,
  ],
]

/**
 * De los bancos centrales solo interesa la política monetaria: publican mucho más (cargos,
 * actas de comités, calendarios).
 */
const OFFICIAL =
  /\b(monetary policy(?! committee dates)|fomc|open market committee|interest rates?|bank rate|inflation|cpi|asset purchase|quantitative|money supply|digital euro|cbdc)\b/
const OFFICIAL_NOISE = /\b(schedule|dates for|exchange of letters|appoint\w*)\b/

/** De qué va, o null si no es de estos temas (y entonces no se enseña). */
export function newsTopic(title: string, official = false): NewsTopic | null {
  const p = plain(title)
  if (official) return OFFICIAL.test(p) && !OFFICIAL_NOISE.test(p) ? 'tipos' : null
  const topic = TOPICS.find(([, re]) => re.test(p))?.[0]
  if (topic) return topic
  // «Suiza baja los tipos», «limita los precios de la luz»: sin más pistas, pero importan.
  const danger = RULES.find((r) => r.level === 'peligro' && r.re.test(p))
  if (!danger) return null
  return danger.rates ? (/\btipos\b/.test(p) ? 'tipos' : null) : 'estado'
}

const DOWN =
  '\\b(?:baj(?!o\\b|os?\\b|as?\\b(?= (?:temper|natal)))\\w+|recort\\w+|rebaj\\w+|reduc\\w+|reduj\\w+|abaix\\w+|retall\\w+|redue\\w+|cuts?|cutting|lower(?:s|ed|ing)?|slash\\w*|eas(?:es|ed|ing))\\b'
const UP =
  '\\b(?:a?puj\\w+|augment\\w+|sub(?:e|en|io|ir|ira|iran|ieron|idas?|iendo)|elev\\w+|aument\\w+|alzas?|encarec\\w+|increment\\w+|repunt\\w+|dispar\\w+|salta\\w*|aceler\\w+|rais\\w+|hik\\w+|increas\\w+|ris(?:es?|ing)|rose|surg\\w+|jump\\w+|soar\\w+|accelerat\\w+|climb\\w+)\\b'
const RATES =
  '(?:\\btipos?\\b(?! (?:de (?!inter)|impositiv|medio))|\\btipus d.interes|\\btasas?(?: de (?:interes|referencia|fondos))|(?<!\\b(?:tax|unemployment|jobless|growth|birth|mortgage|exchange|freight|default|inflation) )\\brates?\\b)'
const INFLATION = '\\b(?:inflacion|ipc|inflation|cpi|pce|consumer prices|inflacio)\\b'
const TAXES = '\\b(?:impuestos?|impost(?:os)?|irpf|iva|cotizaciones|taxes|tax)\\b'
const DEBT =
  '\\b(?:deuda (?:publica|del estado|nacional)|deficit|emision neta|national debt|public debt|budget deficit)\\b'
const SPEND = '\\b(?:gasto publico|government spending|public spending)\\b'

/** Las dos cosas en la misma frase y cerca, en cualquier orden. */
const near = (a: string, b: string, gap = 32) =>
  new RegExp(`(?:${a})[^.,;:?]{0,${gap}}(?:${b})|(?:${b})[^.,;:?]{0,${gap}}(?:${a})`)

interface Rule {
  id: string
  level: NewsLevel
  re: RegExp
  /** De tipos: «mantiene», «descarta»… la deja en informativa. */
  rates?: boolean
}

/** De más a menos grave; gana la primera que encaja. En español, catalán e inglés. */
const RULES: readonly Rule[] = [
  { id: 'bajan-tipos', level: 'peligro', re: near(DOWN, RATES), rates: true },
  {
    id: 'imprimir',
    level: 'peligro',
    re: /\b(quantitative easing|qe|flexibilizacion cuantitativa|expansion monetaria|monetary (expansion|stimulus)|estimulos? monetarios?|print(s|ing)? money|money printing|imprim\w+ (dinero|billetes)|(compras?|comprar\w*) (masivas? )?de (deuda|bonos|activos)|(asset|bond)[- ](purchase|buying)s?(?! facility)|iny(eccion|ecta\w*) (de )?liquidez)\b/,
  },
  {
    id: 'precios',
    level: 'peligro',
    re: /\b(control(es)? de precios|price (controls?|caps?|ceilings?)|top(e|a|ar|es) (de |a |al |los )?(los )?(precios?|alquiler(es)?|gas)|limit(a|ar|e|es) (los |el )?(precios?|alquiler(es)?)|(limit\w*|topa(ll|r)\w*) (els |el |al |de )?(preus?|lloguers?)|rent controls?)\b/,
  },
  {
    id: 'propiedad',
    level: 'peligro',
    re: /\b(expropia\w*|nationali[sz]\w+|nacionaliz(a|ar|acion|aciones|ara)|corralito|controles? de capital(es)?|capital controls|confisca\w*)\b/,
  },
  {
    id: 'rescates',
    level: 'peligro',
    re: /\b(rescates? (bancarios?|publicos?|a la banca|de la banca)|rescata\w* (a |al )?(un |los |el )?bancos?|bailouts?|bail(s|ed)? out)\b/,
  },
  { id: 'suben-tipos', level: 'atencion', re: near(UP, RATES), rates: true },
  {
    id: 'masa-monetaria',
    level: 'atencion',
    re: near(
      `${UP}|\\bcrec\\w+|\\bgrow(?:s|n|ing|th)?\\b`,
      '\\b(?:masa monetaria|oferta monetaria|money supply|money is)\\b',
    ),
  },
  {
    id: 'inflacion',
    level: 'atencion',
    re: near(
      `${UP}|\\bmas alt[oa]\\b|\\brebasa\\w*|\\bmala sorpresa\\b|\\bhigher\\b|\\bhighest\\b`,
      INFLATION,
      40,
    ),
  },
  { id: 'deuda', level: 'atencion', re: near(`${UP}|\\brecord\\b|\\bmaximos?\\b`, DEBT) },
  { id: 'gasto', level: 'atencion', re: near(UP, SPEND) },
  { id: 'impuestos', level: 'atencion', re: near(`${UP}|\\bnuevos?\\b`, TAXES, 24) },
  {
    id: 'aranceles',
    level: 'atencion',
    re: near(
      `${UP}|\\b(?:impon\\w+|impus\\w+|nuevos?|new|amenaza\\w*|threat\\w*|impos\\w+)\\b`,
      '\\b(?:arancel\\w*|tariffs?)\\b',
    ),
  },
  {
    id: 'moneda-digital',
    level: 'atencion',
    re: /\b(euro digital|digital euro|cbdcs?|central bank digital)\b/,
  },
  {
    id: 'refugio',
    level: 'atencion',
    re: near('\\b(?:oro|gold)\\b', '\\b(?:record|maximos?(?: historicos?)?|all-time high)\\b', 40),
  },
  {
    id: 'burbuja',
    level: 'atencion',
    re: near(
      '\\bdesplom\\w+|\\bhund\\w+',
      '\\b(?:bolsas?|mercados|acciones|wall street|ibex|nasdaq)\\b',
    ),
  },
  {
    id: 'burbuja',
    level: 'atencion',
    re: /\b(recesion|recession|burbujas?|bubbles?|crash|panico (en|bursatil)|quiebras? (de bancos|bancarias?|en cadena)|curva invertida|inverted yield)\b/,
  },
  {
    id: 'salario-minimo',
    level: 'atencion',
    re: near(UP, '\\b(?:salario minimo|salari minim|smi|minimum wage)\\b'),
  },
  {
    id: 'decreto',
    level: 'atencion',
    re: /\b(decretazo|(real(es)? )?decretos?[- ]ley(es)?|reales decretos|decrets?[- ]lleis?|executive orders?)\b/,
  },
  {
    id: 'subsidios',
    level: 'atencion',
    re: /\b(subsidi\w+|subvenci\w+|escudo social|escut social|ayudas publicas|ajuts publics|state aid)\b/,
  },
  {
    id: 'sanciones',
    level: 'atencion',
    re: /\b(sanciones|sancions|sanctions|embargo|bloqueo naval|guerra comercial|trade war)\b/,
  },
  {
    id: 'regulacion',
    level: 'atencion',
    re: near(
      '\\b(?:nuev[oa]s?|nou|nova|noves|new|endurec\\w+|aprueba\\w*|aprova\\w*|obliga\\w*|prohib\\w+)\\b',
      '\\b(?:regulaci\\w+|regulations?|normativ\\w+|ley de vivienda|llei d.habitatge|directiva|directive)\\b',
    ),
  },
  {
    id: 'inflacion-baja',
    level: 'favorable',
    // «La inflación ayuda a reducir la deuda» no es que baje.
    re: new RegExp(`^(?!.*inflacion (?:ayuda|permite))(?:.*)(?:${near(DOWN, INFLATION).source})`),
  },
  { id: 'menos-impuestos', level: 'favorable', re: near(DOWN, TAXES, 24) },
  { id: 'menos-gasto', level: 'favorable', re: near(DOWN, `${SPEND}|${DEBT}`) },
  {
    id: 'comercio',
    level: 'favorable',
    re: /\b(acuerdo (comercial|de libre comercio)|acord comercial|(free )?trade (deal|agreement))\b/,
  },
  {
    id: 'menos-estado',
    level: 'favorable',
    re: /\b(superavit (fiscal|presupuestario)|budget surplus|desregul\w+|deregulat\w+|privatiz\w+|quantitative tightening|endurecimiento cuantitativo)\b/,
  },
  {
    id: 'elecciones',
    level: 'neutral',
    re: /\b(elecciones|eleccions|elections?|investidura|moci(on|o) de censura|referend\w+)\b/,
  },
]

/** Por qué se marca así, según la escuela austriaca (se traduce al pintarlo). */
export const NEWS_REASONS: Record<string, string> = {
  'bajan-tipos':
    'Crédito más barato de lo que permite el ahorro real: anima a invertir donde no toca y prepara la siguiente crisis (ciclo de Mises y Hayek).',
  imprimir:
    'Dinero nuevo de la nada: pierde valor el que ya tienes y gana quien lo recibe primero (efecto Cantillon).',
  precios: 'Un precio puesto por ley deja de informar: suele acabar en escasez.',
  propiedad: 'Ataca la propiedad privada, la base del ahorro y de la inversión.',
  rescates: 'Las pérdidas las paga otro: premia el riesgo y mantiene vivas las malas inversiones.',
  'suben-tipos':
    'Frena el crédito artificial, pero saca a la luz las malas inversiones: puede haber caídas.',
  'masa-monetaria': 'Más dinero para los mismos bienes: la subida de precios llega después.',
  inflacion: 'Tu dinero compra menos. El origen suele estar en el dinero creado antes.',
  deuda: 'La deuda de hoy se paga con impuestos o con inflación mañana.',
  gasto: 'Lo que gasta el Estado sale del ahorro y de la inversión privada.',
  impuestos: 'Menos ahorro y menos inversión privada.',
  aranceles: 'Encarecen lo que compras y rompen la división del trabajo.',
  'moneda-digital': 'Más control del banco central sobre el dinero de cada uno.',
  refugio: 'Cuando el oro marca máximos suele ser por desconfianza en las monedas.',
  burbuja: 'Suele ser la resaca del crédito barato: se corrigen las malas inversiones.',
  'salario-minimo': 'Un salario mínimo por ley deja sin empleo a quien aún produce menos que eso.',
  decreto: 'Cambiar las reglas por decreto da inseguridad a quien ahorra e invierte.',
  subsidios: 'Lo pagan otros con sus impuestos y sostiene lo que no se sostiene solo.',
  sanciones: 'Cortan el comercio: todos pagan más y se rompe la división del trabajo.',
  regulacion: 'Más normas: cuesta más emprender y salen ganando los que ya están dentro.',
  comercio: 'Más comercio y más división del trabajo.',
  elecciones: 'Puede cambiar los impuestos, el gasto y la regulación.',
  'inflacion-baja': 'Tu dinero pierde valor más despacio.',
  'menos-impuestos': 'Deja más ahorro en manos de la gente. Mejor aún si también baja el gasto.',
  'menos-gasto': 'Menos deuda que pagar después con impuestos o inflación.',
  'menos-estado': 'Más sitio para el mercado y menos dinero creado.',
  'tipos-igual': 'Los tipos se quedan como están.',
}

const HOLD =
  /\b(no (baj|sub|recort|toc|habra)\w*|mant(iene|ienen|uvo|endra|endran|ener)|descarta\w*|congel\w+|sin cambios|aplaza\w*|holds?|held|unchanged|maintain(s|ed)?|keeps?|kept|rules? out|won't|pauses?|paused)\b/
const MAYBE =
  /\b(podria\w*|preve\w*|esperan?|esperaba\w*|apuesta\w*|anticipa\w*|expectativas?|perspectivas?|pide\w*|presiona\w*|exige\w*|temor(es)?|teme\w*|debate\w*|probab\w+|defendera\w*|defiende\w*|propon\w+|proposa\w*|plantea\w*|estudia\w*|promet\w+|quiere\w*|negocia\w*|descuenta\w*|posibles?|futur\w+|si|cuando|could|may|might|expect(s|ing)?|(is|are) expected|bets?|likely|calls? for|urges?|should|would|if|when|whether)\b|\?/

export interface Verdict {
  level: NewsLevel
  reason: string | null
  maybe: boolean
}

/** Marca una noticia por su titular (o por la decisión oficial, que manda). */
export function classify(title: string, decision: RateDecision | null = null): Verdict {
  if (decision)
    return decision === 'baja'
      ? { level: 'peligro', reason: 'bajan-tipos', maybe: false }
      : decision === 'sube'
        ? { level: 'atencion', reason: 'suben-tipos', maybe: false }
        : { level: 'neutral', reason: 'tipos-igual', maybe: false }
  const p = plain(title)
  for (const r of RULES) {
    if (!r.re.test(p)) continue
    if (r.rates && HOLD.test(p)) continue
    const maybe = MAYBE.test(p)
    // De lo que solo se habla no se pinta en rojo: aún no ha pasado.
    return { level: maybe && r.level === 'peligro' ? 'atencion' : r.level, reason: r.id, maybe }
  }
  return { level: 'neutral', reason: null, maybe: false }
}

/** La decisión de tipos en el texto de una nota oficial en inglés (Fed, BCE). */
export function readDecision(text: string): RateDecision | null {
  const m =
    /decided to (?:(lower|reduce|cut)|(raise|increase)|(maintain|keep|leave))\b[^.]{0,80}?(?:target range|interest rates|key ECB)/i.exec(
      text.replace(/\s+/g, ' '),
    )
  return m ? (m[1] ? 'baja' : m[2] ? 'sube' : 'mantiene') : null
}

/** El Banco de Inglaterra lo pone en el titular: «Bank Rate reduced to 3.75%». */
export function titleDecision(title: string): RateDecision | null {
  const m =
    /\bBank Rate (?:(reduced|cut|lowered)|(increased|raised)|(maintained|held|unchanged))\b/i.exec(
      title,
    )
  return m ? (m[1] ? 'baja' : m[2] ? 'sube' : 'mantiene') : null
}

/** Notas cuyo titular no dice qué han decidido: hay que abrirlas. */
export function needsStatement(source: string, title: string): boolean {
  return (
    (source === 'fed' && /issues FOMC statement/i.test(title)) ||
    (source === 'bce' && /^monetary policy decisions/i.test(title.trim()))
  )
}

/** El titular, o qué se ha decidido si es la nota de un banco central (su título no lo dice). */
export function newsHeadline(n: Pick<NewsItem, 'source' | 'title' | 'decision'>): string {
  const bank = NEWS_SOURCES.find((s) => s.id === n.source)?.bank
  if (!n.decision || !bank) return n.title
  const b = { bank: t(bank) }
  return n.decision === 'baja'
    ? t('{bank} baja los tipos de interés', b)
    : n.decision === 'sube'
      ? t('{bank} sube los tipos de interés', b)
      : t('{bank} mantiene los tipos de interés', b)
}

/** Movimientos políticos que mueven la economía (español, catalán e inglés, sin acentos). */
const POLITICS =
  /\b(eleccion(es)?|eleccio(ns)?|elections?|investidura|moci(on|o) de censura|presupuest\w+|pressupost\w*|budgets?|decretos?|decretazo|decrets?|(ley|llei) (de |del |d.)?(presup\w+|pressup\w+|vivienda|habitatge|chips|control|startups?|autonom\w+|emprend\w+|financ\w+|energ\w+|segunda oportunidad)|(nuevo|futuro|nou|futur) (gobierno|govern)|cambio de gobierno|traspaso de poderes|reformas?|reforms?|impuestos?|impost(os)?|irpf|iva|taxe?s?|arancel\w*|aranzels?|tariffs?|sancion(es)?|sancions|sanctions?|salario minimo|salari minim|smi|pension(es|s)|alquiler(es)?|lloguers?|vivienda|habitatge|financiacion (autonomica|singular)|financament|concierto economico|concert economic|regulaci\w+|regulat\w+|normativ\w+|directiv[ae]s?|acuerdo comercial|acord comercial|trade (deal|agreement|war)|guerra comercial|mercosur|referend\w+|independenc\w+|expropia\w*|nacionaliz\w+|huelga general|vaga general|fondos europeos|fons europeus|(gasto|despesa) (militar|publico|publica|en defensa)|defen[cs]e spending|escudo social|escut social|subvenci\w+|subsid\w+|techo de gasto|embargo|bloqueo naval|ormuz|hormuz)\b/

const SCOPE_WORDS: readonly [NewsScope, RegExp][] = [
  [
    'catalunya',
    /\b(catalunya|cataluna|catala|catalana?|catalans|catalanes|barcelona|generalitat(?! valenciana)|govern (catala|de la generalitat|d.illa)|salvador illa|puigdemont|junqueras|orriols|junts|erc|alianca catalana)\b/,
  ],
  [
    'espana',
    /\b(espana|espanya|espanol(a|es|as)?|espanyol(a|s|es)?|gobierno|moncloa|sanchez|feijoo|abascal|psoe|pp|vox|sumar|podemos|hacienda|hisenda|boe|congreso|congres dels diputats|senado|tribunal supremo|constitucional)\b/,
  ],
  [
    'ue',
    /\b(ue|eu|bruselas|brussel(s|les)|union europea|european (union|commission|parliament|council)|comision europea|eurocamara|consejo europeo|von der leyen|meps?|eurozona|euro area)\b/,
  ],
  [
    'mundo',
    /\b(trump|ee\.? ?uu|eua|estados unidos|china|rusia|russia|putin|ucrania|ukraine|iran|israel|india|japon|japan|argentina|milei|mexico|brasil|brazil|venezuela|cuba|reino unido|uk|francia|france|alemania|germany|italia|italy|serbia|polonia|hungria|portugal|grecia|suecia|suiza|turquia|corea|canada|australia|chile|colombia|peru|lituania|belgica|paises bajos|nueva york|otan|nato|g7|g20|opep|omc|wto|fmi|imf)\b/,
  ],
]

const AUSTRIAN =
  /\b((escuela|escola|economia) austriaca|austrian (school|economics?)|anarcocapital\w*|anarcho-?capital\w*|ancaps?|mises|hayek\w*|rothbard\w*|huerta de soto|hoppe|philipp bagus|rallo|bastos|bohm-bawerk|carl menger|libertari\w+|liberalismo|liberalisme|praxeolog\w+)\b/

const TALK =
  /\b(charlas?|xerrad(a|es)|conferencias?|conferenci(a|es)|congres(o|os|s)?|jornad(a|as|es)|seminari\w*|webinars?|talleres|taller|cursos?|debates?|encuentros?|trobad(a|es)|call for papers|summit|conferences?|events?|eventos?|presentacion(?= del? libro)|presentacio(?= del llibre)|homenaje|inscripci\w+)\b/
const BOOK =
  /\b(?<!comic )(libros?|llibres?|books?|resena|ressenya|novedad(es)? editorial(es)?|graphic novel)\b/

export interface Placement {
  section: NewsSection
  topic: NewsTopic | null
  scope: NewsScope | null
  type: NewsType | null
}

/** En qué parte va una noticia, o null si no interesa. */
export function placeNews(n: Pick<NewsItem, 'source' | 'title' | 'decision'>): Placement | null {
  const s = NEWS_SOURCES.find((x) => x.id === n.source)
  if (!s) return null
  const none = { topic: null, scope: null, type: null }
  if (s.kind === 'oficial') {
    const topic = n.decision ? 'tipos' : newsTopic(n.title, true)
    return topic && { ...none, section: 'economia', topic }
  }
  const p = plain(n.title)
  const topic = newsTopic(n.title)
  if (s.kind === 'austriaca' || AUSTRIAN.test(p)) {
    if (s.kind === 'austriaca' && !s.all && !topic && !AUSTRIAN.test(p) && !TALK.test(p))
      return null
    const type: NewsType =
      s.id === 'libros'
        ? 'libro'
        : TALK.test(p)
          ? 'charla'
          : BOOK.test(p)
            ? 'libro'
            : s.id === 'mises'
              ? 'video'
              : 'articulo'
    return { ...none, section: 'austriaca', type }
  }
  // Lo que cuenta el efecto en los mercados o en los tipos es economía, aunque nombre a un gobierno.
  const market =
    topic === 'metales' ||
    topic === 'materias' ||
    topic === 'bolsa' ||
    (topic === 'tipos' &&
      /\b(tipos|tasas|interes|rates?|bce|ecb|fed|banco central|bancos centrales)\b/.test(p))
  if (POLITICS.test(p) && !market) {
    // «illa» en catalán es una isla; en un titular en español, el president.
    if (s.lang === 'es' && /\billa\b/.test(p))
      return { ...none, section: 'politica', scope: 'catalunya' }
    const scope = SCOPE_WORDS.find(([, re]) => re.test(p))?.[0] ?? s.scope ?? 'mundo'
    return { ...none, section: 'politica', scope }
  }
  return topic && { ...none, section: 'economia', topic }
}

/** ¿Nombra Barcelona? Para señalar las charlas de cerca. */
export const inBarcelona = (title: string) => /\b(barcelona|bcn)\b/i.test(title)

const tokens = (title: string) => plain(title).match(/[a-z0-9]+/g) ?? []
/** Sin la «s» del plural: «autónomos» encuentra «autónomo». */
const root = (w: string) => (w.length > 4 ? w.replace(/s$/, '') : w)

/** Temas seguidos que salen en un titular: con varias palabras, tienen que estar todas. */
export function followsOf(title: string, follows: readonly string[]): string[] {
  if (!follows.length) return []
  const words = tokens(title)
  return follows.filter((f) => {
    const want = tokens(f).map(root)
    return want.length > 0 && want.every((w) => words.some((x) => x.startsWith(w)))
  })
}

/** La marca del usuario para esta noticia, si la hay. La de la propia noticia manda. */
export function markFor(
  n: Pick<NewsItem, 'id' | 'title'>,
  marks: readonly NewsMark[],
): NewsLevel | null {
  const one = marks.findLast((m) => m.id === n.id)
  if (one) return one.level
  const p = plain(n.title)
  return marks.findLast((m) => m.text !== null && p.includes(plain(m.text)))?.level ?? null
}

/** Las palabras del titular que han hecho saltar la regla: se proponen para cambiarla. */
export function matchedText(title: string): string {
  const p = plain(title)
  for (const r of RULES) {
    const m = r.re.exec(p)
    if (m && !(r.rates && HOLD.test(p))) {
      // `plain` quita acentos sin mover las letras, salvo en «bajó»: entonces va el titular.
      const hit = m[0].trim()
      const at = p.length === title.length ? p.indexOf(hit) : -1
      return (at >= 0 ? title.slice(at, at + hit.length) : hit).slice(0, 120)
    }
  }
  return ''
}

const EMPTY_WORDS = new Set(
  (
    'para como pero desde hasta entre sobre tras ante contra segun esta este estos estas ' +
    'mas menos anos tambien sera seran hace hacer puede pueden tiene tienen quien cuando donde ' +
    'with from that this what will have been their after over into about more than amb pels ' +
    'dels aquest aquesta perque nuevo nueva primer primera millones euros ciento hoy dice'
  ).split(' '),
)
const SIGLAS = new Set(['fed', 'bce', 'boe', 'ipc', 'pib', 'iva', 'smi', 'fmi'])
const storyWords = (title: string) =>
  new Set(
    tokens(title)
      .filter((w) => (w.length > 3 && !EMPTY_WORDS.has(w)) || SIGLAS.has(w))
      // El principio de la palabra basta para juntar español y catalán.
      .map((w) => w.slice(0, 6)),
  )
const STORY_MS = 48 * 3_600_000

/**
 * Junta la misma historia contada por varios medios: titulares de medios distintos, de menos
 * de dos días de diferencia, que comparten casi todas sus palabras. Se queda la más nueva y
 * lleva las demás en `others`.
 */
export function groupStories(rows: NewsRow[]): NewsRow[] {
  const heads: { row: NewsRow; words: Set<string>; at: number }[] = []
  const out: NewsRow[] = []
  for (const row of rows) {
    if (row.section !== 'economia' && row.section !== 'politica') {
      out.push(row)
      continue
    }
    const words = storyWords(row.title)
    const at = Date.parse(row.publishedAt)
    const head = heads.find((h) => {
      if (h.at - at > STORY_MS || h.row.source === row.source) return false
      if (h.row.others.some((o) => o.source === row.source)) return false
      const shared = [...words].filter((w) => h.words.has(w)).length
      const part = shared / Math.min(words.size, h.words.size)
      return (shared >= 3 && part >= 0.6) || (shared >= 4 && part >= 0.45)
    })
    if (head) {
      const { id, source, title, url, publishedAt, decision } = row
      head.row.others.push({ id, source, title, url, publishedAt, decision })
      // La marca más grave de la historia es la que cuenta.
      if (
        !head.row.mine &&
        NEWS_LEVELS.indexOf(row.level) < NEWS_LEVELS.indexOf(head.row.level) &&
        row.level === 'peligro'
      )
        Object.assign(head.row, { level: row.level, reason: row.reason, maybe: row.maybe })
      head.row.follows = [...new Set([...head.row.follows, ...row.follows])]
      continue
    }
    heads.push({ row, words, at })
    out.push(row)
  }
  return out
}

/** Cómo se nombra a cada autor en un titular; de los apellidos corrientes, el nombre entero. */
const AUTHOR_WORDS: Record<string, RegExp> = {
  'Jesús Huerta de Soto': /\bhuerta de soto\b/,
  'Juan Ramón Rallo': /\brallo\b/,
  'Miguel Anxo Bastos': /\b(anxo bastos|bastos)\b/,
  'Ludwig von Mises': /\b(ludwig von mises|von mises)\b/,
  'Friedrich Hayek': /\bhayek\b/,
  'Murray Rothbard': /\brothbard\b/,
  'Carl Menger': /\bmenger\b/,
  'Walter Block': /\bwalter block\b/,
  'Thomas E. Woods': /\b(tom|thomas e?\.? ?)woods\b/,
  'Robert P. Murphy': /\b(bob|robert p?\.? ?) ?murphy\b/,
  'Axel Kaiser': /\baxel kaiser\b/,
  'Javier Milei': /\bmilei\b/,
}
export function mentions(author: string, title: string): boolean {
  const p = plain(title)
  const re = AUTHOR_WORDS[author]
  if (re) return re.test(p)
  // De los añadidos, el nombre entero o los dos últimos apellidos.
  const w = tokens(author)
  return p.includes(w.join(' ')) || (w.length > 1 && p.includes(w.slice(-2).join(' ')))
}

/** Lo importante de las últimas 24 horas para Inicio: primero el peligro (D-143). */
export function morningNews(items: readonly NewsRow[], now: number, max = 6): NewsRow[] {
  const rank = (n: NewsRow) => (n.follows.length ? -0.5 : 0) + NEWS_LEVELS.indexOf(n.level)
  return items
    .filter(
      (n) =>
        n.section !== 'austriaca' &&
        now - Date.parse(n.publishedAt) < 24 * 3_600_000 &&
        (n.level !== 'neutral' || n.follows.length > 0 || n.others.length > 0),
    )
    .sort((a, b) => rank(a) - rank(b) || (a.publishedAt < b.publishedAt ? 1 : -1))
    .slice(0, max)
}
