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

export interface NewsSource {
  id: string
  name: string
  kind: 'oficial' | 'prensa' | 'austriaca'
  lang: 'es' | 'en'
  feeds: readonly string[]
  /** Banco central: cómo se llama en los titulares propios. */
  bank?: string
}

/** Comprobadas el 27/12/2026: responden sin clave y traen noticias recientes. */
export const NEWS_SOURCES: readonly NewsSource[] = [
  {
    id: 'bce',
    name: 'BCE',
    kind: 'oficial',
    lang: 'en',
    feeds: ['https://www.ecb.europa.eu/rss/press.html'],
    bank: 'El BCE',
  },
  {
    id: 'fed',
    name: 'Reserva Federal',
    kind: 'oficial',
    lang: 'en',
    feeds: ['https://www.federalreserve.gov/feeds/press_monetary.xml'],
    bank: 'La Reserva Federal',
  },
  {
    id: 'boe',
    name: 'Banco de Inglaterra',
    kind: 'oficial',
    lang: 'en',
    feeds: ['https://www.bankofengland.co.uk/rss/news'],
    bank: 'El Banco de Inglaterra',
  },
  {
    id: 'investing',
    name: 'Investing.com',
    kind: 'prensa',
    lang: 'es',
    // Materias primas y oro, bolsa, economía e indicadores.
    feeds: [11, 25, 14, 95].map((n) => `https://es.investing.com/rss/news_${n}.rss`),
  },
  {
    id: 'expansion',
    name: 'Expansión',
    kind: 'prensa',
    lang: 'es',
    feeds: ['https://e00-expansion.uecdn.es/rss/mercados.xml'],
  },
  {
    id: 'juandemariana',
    name: 'Instituto Juan de Mariana',
    kind: 'austriaca',
    lang: 'es',
    feeds: ['https://juandemariana.org/feed/'],
  },
  {
    id: 'cobden',
    name: 'The Cobden Centre',
    kind: 'austriaca',
    lang: 'en',
    feeds: ['https://www.cobdencentre.org/feed/'],
  },
  {
    id: 'aier',
    name: 'AIER',
    kind: 'austriaca',
    lang: 'en',
    feeds: ['https://www.aier.org/feed/'],
  },
]

export const newsSettingsSchema = z.object({
  /** Medios apagados (los nuevos salen encendidos). */
  off: z.array(z.string().max(40)).max(50).default([]),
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
  topic: NewsTopic
  level: NewsLevel
  /** Regla que la ha marcado (clave de `NEWS_REASONS`), o null. */
  reason: string | null
  /** Se comenta, pero aún no es un hecho. */
  maybe: boolean
}

export interface NewsList {
  items: NewsRow[]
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
  '\\b(?:baj(?!o\\b|os?\\b|as?\\b(?= (?:temper|natal)))\\w+|recort\\w+|rebaj\\w+|reduc\\w+|reduj\\w+|cuts?|cutting|lower(?:s|ed|ing)?|slash\\w*|eas(?:es|ed|ing))\\b'
const UP =
  '\\b(?:sub(?:e|en|io|ir|ira|iran|ieron|idas?|iendo)|elev\\w+|aument\\w+|alzas?|encarec\\w+|increment\\w+|repunt\\w+|dispar\\w+|salta\\w*|aceler\\w+|rais\\w+|hik\\w+|increas\\w+|ris(?:es?|ing)|rose|surg\\w+|jump\\w+|soar\\w+|accelerat\\w+|climb\\w+)\\b'
const RATES =
  '(?:\\btipos?\\b(?! (?:de (?!inter)|impositiv|medio))|\\btasas?(?: de (?:interes|referencia|fondos))|(?<!\\b(?:tax|unemployment|jobless|growth|birth|mortgage|exchange|freight|default|inflation) )\\brates?\\b)'
const INFLATION = '\\b(?:inflacion|ipc|inflation|cpi|pce|consumer prices)\\b'
const TAXES = '\\b(?:impuestos?|irpf|iva|cotizaciones|taxes|tax)\\b'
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

/** De más a menos grave; gana la primera que encaja. */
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
    re: /\b(control(es)? de precios|price (controls?|caps?|ceilings?)|top(e|a|ar|es) (de |a |al |los )?(los )?(precios?|alquiler(es)?|gas)|limit(a|ar|e|es) (los |el )?(precios?|alquiler(es)?)|rent controls?)\b/,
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
    re: /\b(recesion|recession|burbujas?|bubbles?|crash|desplom\w+|panico|quiebras?|curva invertida|inverted yield)\b/,
  },
  { id: 'inflacion-baja', level: 'favorable', re: near(DOWN, INFLATION) },
  { id: 'menos-impuestos', level: 'favorable', re: near(DOWN, TAXES, 24) },
  { id: 'menos-gasto', level: 'favorable', re: near(DOWN, `${SPEND}|${DEBT}`) },
  {
    id: 'menos-estado',
    level: 'favorable',
    re: /\b(superavit (fiscal|presupuestario)|budget surplus|desregul\w+|deregulat\w+|privatiz\w+|libre comercio|free trade|quantitative tightening|endurecimiento cuantitativo)\b/,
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
  'inflacion-baja': 'Tu dinero pierde valor más despacio.',
  'menos-impuestos': 'Deja más ahorro en manos de la gente. Mejor aún si también baja el gasto.',
  'menos-gasto': 'Menos deuda que pagar después con impuestos o inflación.',
  'menos-estado': 'Más sitio para el mercado y menos dinero creado.',
  'tipos-igual': 'Los tipos se quedan como están.',
}

const HOLD =
  /\b(no (baj|sub|recort|toc|habra)\w*|mant(iene|ienen|uvo|endra|endran|ener)|descarta\w*|congel\w+|sin cambios|aplaza\w*|holds?|held|unchanged|maintain(s|ed)?|keeps?|kept|rules? out|won't|pauses?|paused)\b/
const MAYBE =
  /\b(podria\w*|preve\w*|esperan?|esperaba\w*|apuesta\w*|anticipa\w*|expectativas?|perspectivas?|pide\w*|presiona\w*|exige\w*|temor(es)?|teme\w*|debate\w*|probab\w+|descuenta\w*|posibles?|futur\w+|si|cuando|could|may|might|expect(s|ing)?|(is|are) expected|bets?|likely|calls? for|urges?|should|would|if|when|whether)\b|\?/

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
