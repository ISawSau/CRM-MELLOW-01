/**
 * Lee el extracto de cualquier banco en CSV (D-145). Cada banco lo hace a su manera: aquí se
 * adivinan el separador, dónde empieza la tabla, qué columna es cada cosa, el formato de
 * los números y el de las fechas. El usuario lo ve antes de importar y puede corregirlo.
 */

export interface BankRow {
  date: string
  concept: string
  /** Céntimos: positivo, entra; negativo, sale. */
  amount: number
  currency: string | null
}

export interface CsvTable {
  header: string[]
  rows: string[][]
}

export type DateOrder = 'dma' | 'mda' | 'amd'

export interface CsvMap {
  date: number
  concept: number[]
  /** Una columna con signo, o dos (lo que entra y lo que sale). */
  amount: number | null
  credit: number | null
  debit: number | null
  currency: number | null
  order: DateOrder
}

/** Sin acentos ni mayúsculas (sin `\p{…}`: el Node de Android no lo entiende). */
const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()

/** Parte el texto en celdas, con comillas y saltos de línea dentro de una celda. */
export function splitCsv(text: string, sep: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && !cell.trim()) {
      quoted = true
      cell = ''
    } else if (c === sep) {
      row.push(cell.trim())
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell.trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  row.push(cell.trim())
  if (row.some(Boolean)) rows.push(row)
  return rows
}

const NUMBER = /^[-+(]?\s*[€$£]?\s*-?\d[\d.,' \u00a0]*\s*(?:€|\$|£|eur|usd|gbp)?\s*[-)]?$/i

/** «1.234,56», «1,234.56», «-12.5», «(12,50)», «12,50-» → céntimos; null si no es un número. */
export function toCents(raw: string): number | null {
  const s = raw.trim()
  if (!s || !NUMBER.test(s)) return null
  const negative = /^\(.*\)$/.test(s) || /-/.test(s)
  let d = s.replace(/[^\d.,]/g, '')
  const comma = d.lastIndexOf(',')
  const dot = d.lastIndexOf('.')
  // El último separador es el decimal, salvo que agrupe de tres en tres («1.234», «1,234»).
  const at = Math.max(comma, dot)
  const both = comma >= 0 && dot >= 0
  const same = at >= 0 ? d.split(d[at]!).length - 1 : 0
  const decimal =
    at >= 0 &&
    // «0,295» no puede ser un millar.
    (both || (same === 1 && (d.length - at - 1 !== 3 || /^0+$/.test(d.slice(0, at)))))
  if (decimal) d = `${d.slice(0, at).replace(/[.,]/g, '')}.${d.slice(at + 1)}`
  else d = d.replace(/[.,]/g, '')
  const [int = '', frac = ''] = d.split('.')
  // Con texto y enteros: nada de coma flotante.
  const cents =
    Number(int || '0') * 100 + Number(`${frac}00`.slice(0, 2)) + (Number(frac[2] ?? 0) >= 5 ? 1 : 0)
  if (!Number.isSafeInteger(cents)) return null
  return negative ? -cents : cents
}

const DATE = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?:[ T].*)?$/

export function toDate(raw: string, order: DateOrder): string | null {
  const m = DATE.exec(raw.trim())
  if (!m) return null
  const n = [Number(m[1]), Number(m[2]), Number(m[3])] as const
  const [y, mo, d] =
    m[1]!.length === 4 ? n : order === 'mda' ? [n[2], n[0], n[1]] : [n[2], n[1], n[0]]
  const year = y < 100 ? 2000 + y : y
  const at = new Date(Date.UTC(year, mo - 1, d))
  if (year < 1990 || year > 2100 || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d)
    return null
  return at.toISOString().slice(0, 10)
}

const HEAD = {
  date: /^(fecha|data|date|f\. ?(valor|operacion)|dia|completed date|started date|posting date|transaction date)/,
  value: /(valor|value|liquidacion|started)/,
  concept:
    /(concepto|concepte|descripcion|descripcio|description|movimiento|moviment|detalle|details|payee|merchant|counterparty|beneficiario|ordenante|observaciones|name|memo|referencia|reference|mas datos|comercio)/,
  amount:
    /^(importe|import|amount|cantidad|quantitat|cuantia|monto|importe .*|amount .*|.* amount)$/,
  credit: /(haber|abono|ingreso|credit|entrada|money in|paid in|deposit)/,
  debit: /(debe|cargo|debito|debit|salida|pago|money out|paid out|withdrawal)/,
  balance: /(saldo|balance)/,
  fee: /^(fee|comision|comissio)/,
  currency: /^(divisa|moneda|currency|source currency)/,
}

/** Encuentra el separador y dónde empieza la tabla (muchos bancos ponen antes datos de la cuenta). */
export function readTable(text: string): CsvTable | null {
  const clean = text.replace(/^\ufeff/, '')
  let best: { table: CsvTable; score: number } | null = null
  for (const sep of [';', ',', '\t', '|']) {
    const rows = splitCsv(clean, sep)
    const at = rows.findIndex((r) => {
      const h = r.map(plain)
      return (
        h.some((c) => HEAD.date.test(c)) &&
        h.some((c) => HEAD.amount.test(c) || HEAD.credit.test(c) || HEAD.debit.test(c))
      )
    })
    let table: CsvTable
    if (at >= 0) table = { header: rows[at]!, rows: rows.slice(at + 1) }
    else {
      // Sin cabecera: la primera fila con una fecha y un número.
      const first = rows.findIndex(
        (r) => r.some((c) => DATE.test(c)) && r.some((c) => !DATE.test(c) && toCents(c) !== null),
      )
      if (first < 0) continue
      const wide = Math.max(...rows.slice(first).map((r) => r.length))
      table = { header: Array.from({ length: wide }, () => ''), rows: rows.slice(first) }
    }
    const good = table.rows.filter((r) => r.length >= 3 && r.some((c) => DATE.test(c))).length
    const score = good * 10 + (at >= 0 ? 5 : 0)
    if (good && (!best || score > best.score)) best = { table, score }
  }
  return best?.table ?? null
}

/** ¿Día o mes primero? Lo decide cualquier fecha con un número mayor que 12. */
function dateOrder(values: string[]): DateOrder {
  let mda = 0
  let dma = 0
  for (const v of values) {
    const m = DATE.exec(v)
    if (!m) continue
    if (m[1]!.length === 4) return 'amd'
    if (Number(m[1]) > 12) dma++
    if (Number(m[2]) > 12) mda++
  }
  return mda > dma ? 'mda' : 'dma'
}

/** Propone qué es cada columna; null si falta la fecha o el importe. */
export function guessMap({ header, rows }: CsvTable): CsvMap | null {
  const h = header.map(plain)
  const sample = rows.slice(0, 200)
  const wide = Math.max(header.length, ...sample.map((r) => r.length))
  const cols = Array.from({ length: wide }, (_, i) => sample.map((r) => r[i] ?? '').filter(Boolean))
  const share = (i: number, ok: (c: string) => boolean) =>
    cols[i]!.length ? cols[i]!.filter(ok).length / cols[i]!.length : 0
  const isDate = (i: number) => share(i, (c) => DATE.test(c)) > 0.7
  const isMoney = (i: number) => share(i, (c) => !DATE.test(c) && toCents(c) !== null) > 0.7
  const all = Array.from({ length: wide }, (_, i) => i)
  const named = (re: RegExp, i: number) => re.test(h[i] ?? '')

  const dates = all.filter(isDate)
  // La fecha de la operación mejor que la de valor.
  const date = dates.find((i) => named(HEAD.date, i) && !named(HEAD.value, i)) ?? dates[0]
  if (date === undefined) return null
  const money = all.filter((i) => isMoney(i) && !named(HEAD.balance, i) && !named(HEAD.fee, i))
  let amount: number | null = money.find((i) => named(HEAD.amount, i)) ?? null
  let credit: number | null = null
  let debit: number | null = null
  if (amount === null) {
    credit = money.find((i) => named(HEAD.credit, i)) ?? null
    debit = money.find((i) => named(HEAD.debit, i) && i !== credit) ?? null
    if (credit === null || debit === null) {
      credit = debit = null
      // Sin nombres: la primera columna de dinero (el saldo suele ir detrás).
      amount =
        money.find((i) => cols[i]!.some((c) => /[.,]\d{1,2}\D*$/.test(c))) ?? money[0] ?? null
    }
  }
  if (amount === null && credit === null) return null
  const used = new Set([...dates, ...money])
  const texts = all.filter(
    (i) => !used.has(i) && !named(HEAD.currency, i) && !named(HEAD.balance, i),
  )
  let concept = texts.filter((i) => named(HEAD.concept, i)).slice(0, 2)
  if (!concept.length) {
    const long = (i: number) => cols[i]!.reduce((n, c) => n + c.length, 0) / (cols[i]!.length || 1)
    concept = texts.sort((a, b) => long(b) - long(a)).slice(0, 1)
  }
  const currency = all.find(
    (i) => named(HEAD.currency, i) || share(i, (c) => /^(EUR|USD|GBP|CHF|MXN|PLN)$/.test(c)) > 0.9,
  )
  return {
    date,
    concept,
    amount,
    credit,
    debit,
    currency: currency ?? null,
    order: dateOrder(cols[date]!),
  }
}

export function applyMap({ rows }: CsvTable, m: CsvMap): { rows: BankRow[]; skipped: number } {
  const out: BankRow[] = []
  let skipped = 0
  for (const r of rows) {
    const date = toDate(r[m.date] ?? '', m.order)
    const get = (i: number | null) => (i === null ? null : toCents(r[i] ?? ''))
    const amount =
      m.amount !== null ? get(m.amount) : Math.abs(get(m.credit) ?? 0) - Math.abs(get(m.debit) ?? 0)
    if (!date || !amount) {
      skipped++
      continue
    }
    const parts = m.concept.map((i) => (r[i] ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean)
    const cur = m.currency === null ? '' : (r[m.currency] ?? '').trim().toUpperCase()
    out.push({
      date,
      concept: [...new Set(parts)].join(' · ').slice(0, 200),
      amount,
      currency: /^[A-Z]{3}$/.test(cur) ? cur : null,
    })
  }
  return { rows: out, skipped }
}

/** Un concepto sin números de tarjeta, fechas ni referencias: para reconocer el mismo comercio. */
export function merchant(concept: string): string {
  return plain(concept)
    .replace(
      /\b(compra|pago|recibo|transferencia|bizum|tarj(eta)?|con|en|de|a|card|payment|purchase)\b/g,
      ' ',
    )
    .replace(/[^a-z ]+/g, ' ')
    .replace(/\b[a-z]{1,2}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 3)
    .join(' ')
}

/** Categorías por palabras corrientes; lo aprendido de tus movimientos manda más. */
const HINTS: readonly [RegExp, string][] = [
  [
    /\b(mercadona|carrefour|lidl|aldi|caprabo|consum|dia|eroski|alcampo|bonpreu|condis|supermerca\w*|restaurant\w*|glovo|uber ?eats|just ?eat|deliveroo|mcdonald\w*|starbucks|cafe\w*|bar)\b/,
    'Comida',
  ],
  [
    /\b(renfe|tmb|cabify|uber|bolt|repsol|cepsa|galp|bp|shell|ryanair|vueling|iberia|parking|gasolinera|fgc|metro|taxi)\b/,
    'Transporte',
  ],
  [
    /\b(alquiler|lloguer|rent|endesa|iberdrola|naturgy|aigues|agua|comunidad|hipoteca|ikea)\b/,
    'Vivienda',
  ],
  [
    /\b(shopify|google|openai|anthropic|claude|adobe|notion|github|figma|canva|hostinger|namecheap|amazon web|aws|vercel|slack|zoom|microsoft|apple)\b/,
    'Herramientas',
  ],
  [/\b(facebook|meta ?ads|facebk|tiktok|google ?ads|klaviyo)\b/, 'Publicidad'],
  [/\b(netflix|spotify|hbo|disney|steam|playstation|cine|cinema|fnac)\b/, 'Ocio'],
  [/\b(farmacia|farmac\w*|clinica|dentista|hospital|sanitas|adeslas|gimnas\w*|gym)\b/, 'Salud'],
  [/\b(hacienda|aeat|agencia tributaria|irs|seguridad social|tgss|impuesto\w*)\b/, 'Impuestos'],
]
export function hintCategory(concept: string): string {
  const p = plain(concept)
  // «Google Ads» antes que «Google».
  const ads = HINTS[4]!
  if (ads[0].test(p)) return ads[1]
  return HINTS.find(([re]) => re.test(p))?.[1] ?? ''
}
