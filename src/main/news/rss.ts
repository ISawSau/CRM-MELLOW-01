/** Una entrada de un canal RSS 2.0, ya en texto normal. */
export interface FeedEntry {
  title: string
  url: string
  publishedAt: string
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, e: string) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))
    return n > 31 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : ' '
  })
}

function text(raw: string): string {
  const s = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  // Algunos medios escapan dos veces («&amp;#8217;») y meten etiquetas en el titular.
  return decode(decode(s))
    .replace(/<[^>]{0,500}>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function tag(item: string, name: string): string {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(item)
  return m ? text(m[1]!) : ''
}

/** En Atom el enlace va en un atributo: `<link rel="alternate" href="…"/>`. */
function atomLink(item: string): string {
  const m = /<link\b(?=[^>]*rel="alternate")[^>]*\bhref="([^"]+)"/i.exec(item)
  return m ? decode(m[1]!) : ''
}

/** «2026-12-26 16:04:27» (UTC, sin zona) o la fecha normal de RSS. */
export function feedDate(raw: string): string | null {
  const s = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw
  const ms = Date.parse(s)
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

/**
 * Lee un canal RSS. No es un lector de XML general a propósito: solo busca `<item>` con
 * titular, enlace https y fecha; lo demás (entidades externas, DTD) se ignora sin más.
 */
export function parseRss(xml: string): FeedEntry[] {
  const out: FeedEntry[] = []
  // `<item>` es RSS; `<entry>`, Atom (YouTube).
  for (const m of xml.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi)) {
    const title = tag(m[0], 'title')
      .replace(/^(press release|notas de prensa) - /i, '')
      .slice(0, 300)
    const publishedAt = feedDate(tag(m[0], 'pubDate') || tag(m[0], 'published'))
    const link = tag(m[0], 'link') || atomLink(m[0])
    let url: URL
    try {
      url = new URL(link)
    } catch {
      continue
    }
    if (!title || !publishedAt || url.protocol !== 'https:' || url.username) continue
    out.push({ title, url: url.toString(), publishedAt })
  }
  return out
}
