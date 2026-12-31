import 'foliate-js/view.js'
// Solo tipos de @shared/books: así el marco no carga zod ni el resto de la app.
import type { BundledFont } from '@shared/books'
import { cleanWord, wordAt } from '@shared/dictionary'
import { findText } from '@shared/text-search'
import { BUNDLED_FAMILY, dataUrlBytes, loadFontFaces } from '../books/fonts'
import type {
  BookInfo,
  BookMatch,
  FrameStyle,
  FromFrame,
  ReaderTocItem,
  ToFrame,
  BookSection,
} from '@shared/reader-messages'

/**
 * Lector de ebooks dentro de su marco aislado (D-123): EPUB, MOBI, AZW3, FB2 y CBZ con
 * foliate-js. Este documento tiene otro origen que la app y su propia CSP; solo habla con
 * la ventana que lo contiene, por `postMessage`.
 */

interface Contributor {
  name?: unknown
}
interface FoliateBook {
  metadata?: {
    title?: unknown
    author?: unknown
    language?: unknown
    belongsTo?: { series?: unknown }
  }
  sections?: {
    size?: number
    linear?: string
    createDocument?: () => Promise<Document> | Document
  }[]
  resolveHref?: (href: string) => Resolved | null | Promise<Resolved | null>
  toc?: ReaderTocItem[]
  dir?: string
  rendition?: { layout?: string }
  transformTarget?: EventTarget
  getCover?: () => Promise<Blob | null> | Blob | null
}
interface Resolved {
  index: number
  anchor?: (doc: Document) => Element | Range | null
}
interface Paginator extends HTMLElement {
  setStyles?: (css: string) => void
  page?: number
  pages?: number
  goTo(o: Resolved): Promise<void>
  getContents?: () => { doc: Document; index: number }[]
}
interface RelocateDetail {
  fraction: number
  cfi: string
  section?: { current: number; total: number }
  tocItem?: { label?: string } | null
  location?: { current: number; next: number; total: number }
}
interface FoliateView extends HTMLElement {
  book: FoliateBook
  renderer: Paginator
  open(file: File): Promise<void>
  init(o: { lastLocation?: string | null; showTextStart?: boolean }): Promise<void>
  lastLocation?: { range?: Range } | null
  getCFI(index: number, range: Range): string
  getProgressOf(index: number, range?: Range): { tocItem?: { label?: string } | null }
  addAnnotation(a: { value: string }, remove?: boolean): Promise<unknown>
  goTo(target: string | number): Promise<unknown>
  goToFraction(f: number): Promise<void>
  getSectionFractions(): number[]
  next(): Promise<void>
  prev(): Promise<void>
  goLeft(): Promise<void>
  goRight(): Promise<void>
  close(): void
}

// Solo la app puede meter el lector en un marco (frame-ancestors); se le contesta a ella.
const parentOrigin = location.ancestorOrigins?.[0] ?? '*'
const send = (msg: FromFrame, transfer: Transferable[] = []) =>
  parent.postMessage(msg, parentOrigin, transfer)

/** El idioma que declara el libro. */
const languageOf = (x: unknown): string | null => languageMap(Array.isArray(x) ? x[0] : x)
const languageMap = (x: unknown): string | null => {
  if (!x) return null
  if (typeof x === 'string') return x
  if (typeof x === 'object') {
    const v = Object.values(x as Record<string, unknown>)[0]
    return typeof v === 'string' ? v : null
  }
  return null
}
const contributor = (x: unknown): string | null => {
  const one = (c: unknown) => (typeof c === 'string' ? c : languageMap((c as Contributor)?.name))
  if (Array.isArray(x)) {
    const names = x.map(one).filter((n): n is string => !!n)
    return names.length ? names.join(', ') : null
  }
  return one(x)
}

/**
 * Por si acaso (la CSP ya los bloquea): fuera scripts, marcos, objetos, formularios,
 * redirecciones y manejadores de eventos del contenido del libro.
 */
const DANGEROUS = 'script, iframe, frame, object, embed, base, form, meta[http-equiv]'
function sanitize(markup: string, type: string): string {
  const doc = new DOMParser().parseFromString(markup, type as DOMParserSupportedType)
  if (doc.querySelector('parsererror'))
    return markup.replace(/<script[\s\S]*?<\/script\s*>/gi, '').replace(/<script[^>]*\/>/gi, '')
  for (const el of doc.querySelectorAll(DANGEROUS)) el.remove()
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase()
      if (name.startsWith('on')) el.removeAttribute(attr.name)
      else if (/^\s*javascript:/i.test(attr.value)) el.removeAttribute(attr.name)
    }
  }
  return type === 'text/html'
    ? `<!DOCTYPE html>${doc.documentElement.outerHTML}`
    : new XMLSerializer().serializeToString(doc)
}
const MARKUP = ['application/xhtml+xml', 'text/html', 'image/svg+xml']

/** Espacio entre letras y entre palabras, de normal a mucho más (D-124). */
const LETTER_SPACING = ['normal', '0.02em', '0.05em', '0.08em']
const WORD_SPACING = ['normal', '0.06em', '0.14em', '0.24em']

/**
 * Las letras que van dentro de la app, como @font-face de cada capítulo. Los capítulos son
 * documentos aparte, así que se les da una dirección blob: de este origen (la CSP del
 * marco solo deja cargar letras de blob: y data:).
 */
const fontFaces = new Map<BundledFont, string>()
async function loadFontCss(font: BundledFont): Promise<void> {
  if (fontFaces.has(font)) return
  const faces = await loadFontFaces(font)
  fontFaces.set(
    font,
    faces
      .map((f) => {
        const url = URL.createObjectURL(new Blob([dataUrlBytes(f.data)], { type: 'font/woff2' }))
        return `@font-face { font-family: "${BUNDLED_FAMILY[font]}"; src: url("${url}") format("woff2"); font-weight: ${f.weight}; font-style: ${f.style}; font-display: block; }`
      })
      .join('\n'),
  )
}

function css(s: FrameStyle): string {
  const font = s.fontFamily ? `font-family: ${s.fontFamily} !important;` : ''
  const faces = s.bundledFont ? (fontFaces.get(s.bundledFont) ?? '') : ''
  const spacing = Math.min(3, Math.max(0, Math.round(s.spacing || 0)))
  const text = 'body p, body li, body blockquote, body dd, body span, body div, body a'
  return `
    @namespace epub "http://www.idpf.org/2007/ops";
    ${faces}
    html {
      color-scheme: ${s.dark ? 'dark' : 'light'};
      color: ${s.fg} !important;
      background: transparent !important;
      font-size: ${s.fontSize}% !important;
    }
    body { background: transparent !important; color: inherit !important; ${font} }
    body * { color: inherit !important; background-color: transparent !important; }
    ${s.fontFamily ? `body p, body li, body div, body span, body blockquote { ${font} }` : ''}
    a:any-link, a:any-link * { color: ${s.link} !important; }
    p, li, blockquote, dd {
      line-height: ${s.lineHeight} !important;
      text-align: ${s.justify ? 'justify' : 'start'};
      hyphens: ${s.hyphens ? 'auto' : 'manual'};
      widows: 2;
      orphans: 2;
    }
    ${s.paragraphs === 'sangria' ? 'p { text-indent: 1.4em !important; margin-block: 0 !important; } h1 + p, h2 + p, h3 + p, h4 + p, hr + p, body > p:first-child { text-indent: 0 !important; }' : ''}
    ${s.paragraphs === 'espacio' ? 'p { text-indent: 0 !important; margin-block: 0 0.8em !important; }' : ''}
    [align="left"] { text-align: left; }
    [align="right"] { text-align: right; }
    [align="center"] { text-align: center; }
    pre { white-space: pre-wrap !important; }
    ${spacing ? `${text} { letter-spacing: ${LETTER_SPACING[spacing]} !important; word-spacing: ${WORD_SPACING[spacing]} !important; }` : ''}
    ${s.weight === 1 ? 'body, body * { -webkit-text-stroke: 0.025em currentColor; }' : ''}
    ${s.weight === 2 ? 'body, body * { font-weight: 700 !important; }' : ''}
    img, svg, video { max-width: 100%; height: auto; }
    aside[epub|type~="endnote"], aside[epub|type~="footnote"], aside[epub|type~="note"],
    aside[epub|type~="rearnote"] { display: none; }
  `
}

let view: FoliateView | null = null
let lastStyle: FrameStyle | null = null

/**
 * Tamaños del libro relativos a su letra normal (D-132). Muchos libros fijan la letra en
 * píxeles (`p { font-size: 11px }`) y entonces el tamaño elegido no hacía nada. Al cargar
 * cada capítulo, el tamaño de texto más usado pasa a ser 1rem (el que elige el lector) y el
 * resto, en proporción: los títulos siguen más grandes y las notas más pequeñas.
 */
function normalizeSizes(doc: Document): void {
  const win = doc.defaultView
  const body = doc.body
  if (!win || !body) return
  const root = doc.documentElement
  // Los tamaños del propio libro, sin el nuestro (a 16 px, como un navegador).
  const before = root.style.getPropertyValue('font-size')
  const priority = root.style.getPropertyPriority('font-size')
  root.style.setProperty('font-size', '16px', 'important')
  const sizes = new Map<Element, number>()
  const sizeOf = (el: Element) => {
    let n = sizes.get(el)
    if (n === undefined) {
      n = parseFloat(win.getComputedStyle(el).fontSize) || 0
      sizes.set(el, n)
    }
    return n
  }
  // La letra normal: la que lleva más texto.
  const weight = new Map<number, number>()
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.nodeValue?.trim().length ?? 0
    const el = n.parentElement
    if (!len || !el) continue
    const size = Math.round(sizeOf(el) * 2) / 2
    if (size > 0) weight.set(size, (weight.get(size) ?? 0) + len)
  }
  let base = 0
  let most = 0
  for (const [size, w] of weight)
    if (w > most) {
      most = w
      base = size
    }
  base ||= sizeOf(body) || 16
  // Primero se leen todos y luego se escriben (escribir obliga a recalcular estilos).
  const all = [body, ...body.querySelectorAll('*')]
  const read = all.map(sizeOf)
  all.forEach((el, i) => {
    const size = read[i]!
    if (!size) return
    const ratio = Math.min(4, Math.max(0.5, size / base))
    ;(el as HTMLElement).style?.setProperty('font-size', `${+ratio.toFixed(3)}rem`, 'important')
  })
  if (before) root.style.setProperty('font-size', before, priority)
  else root.style.removeProperty('font-size')
}

/**
 * Páginas de verdad, de pantalla (D-132): las «posiciones» de foliate son trozos de 1.500
 * caracteres y no se parecen a lo que se ve. Con lo que ocupa cada pantalla en los capítulos
 * ya abiertos (con la letra de ahora) se calcula cuántas tiene el libro entero.
 */
const measured = new Map<number, number>()
let measuredFor = ''
function screenPages(
  v: FoliateView,
  d: RelocateDetail,
  sectionPages: number | null,
): { page: number; pages: number } | null {
  const sizes = (v.book.sections ?? []).map((x) =>
    x.linear !== 'no' && (x.size ?? 0) > 0 ? x.size! : 0,
  )
  const total = sizes.reduce((a, b) => a + b, 0)
  const index = d.section?.current
  // Con otra letra u otro tamaño de ventana, otra pantalla: se vuelve a medir.
  const key = `${innerWidth}x${innerHeight} ${lastStyle ? css(lastStyle) : ''}`
  if (key !== measuredFor) {
    measured.clear()
    measuredFor = key
  }
  if (index !== undefined && sectionPages && sizes[index]) measured.set(index, sectionPages)
  let size = 0
  let pages = 0
  for (const [i, n] of measured) {
    size += sizes[i] ?? 0
    pages += n
  }
  if (!total || !size || !pages) return null
  const count = Math.max(1, Math.round((total * pages) / size))
  return { page: Math.min(count, Math.max(1, Math.ceil(d.fraction * count))), pages: count }
}

function applyStyle(s: FrameStyle): void {
  lastStyle = s
  const bundled =
    s.bundledFont && Object.hasOwn(BUNDLED_FAMILY, s.bundledFont) ? s.bundledFont : null
  if (bundled && !fontFaces.has(bundled))
    // Se pinta ya con la letra de reserva y, al llegar la buena, otra vez.
    void loadFontCss(bundled).then(
      () => {
        if (lastStyle === s) applyStyle(s)
      },
      () => {},
    )
  document.documentElement.style.background = s.bg
  // Igual que los capítulos: si no, Chromium les pone un fondo opaco y se ve un recuadro.
  document.documentElement.style.colorScheme = s.dark ? 'dark' : 'light'
  document.body.style.background = s.bg
  if (!view) return
  const r = view.renderer
  r.setAttribute('flow', s.flow)
  r.setAttribute('gap', `${s.gap}%`)
  r.setAttribute('margin', `${s.marginY}px`)
  // Ancho en veces la letra: las líneas tienen las mismas letras a cualquier tamaño (D-135).
  r.setAttribute(
    'max-inline-size',
    `${Math.max(280, Math.round(s.width * 16 * (s.fontSize / 100)))}px`,
  )
  r.setAttribute('max-column-count', String(s.maxColumns))
  r.toggleAttribute('animated', s.animated)
  r.setStyles?.(css(s))
}

/** Toques en el libro: tercio izquierdo, centro o derecho de la pantalla. */
function watchTaps(doc: Document): void {
  let start: { x: number; y: number; t: number } | null = null
  doc.addEventListener('pointerdown', (e) => {
    start = { x: e.screenX, y: e.screenY, t: Date.now() }
  })
  doc.addEventListener('pointerup', (e) => {
    if (!start) return
    const moved = Math.hypot(e.screenX - start.x, e.screenY - start.y)
    const long = Date.now() - start.t > 600
    start = null
    if (selecting) return void pickWord(doc, e, moved > 12)
    if (moved > 12 || long) return
    if ((e.target as Element | null)?.closest?.('a[href]')) return
    if (doc.getSelection()?.toString()) return
    const frame = doc.defaultView?.frameElement as HTMLElement | null
    const x = (frame?.getBoundingClientRect().left ?? 0) + e.clientX
    const third = innerWidth / 3
    send({ type: 'tap', zone: x < third ? 'left' : x > innerWidth - third ? 'right' : 'center' })
  })
  doc.addEventListener('keydown', (e) => onKey(e))
}

function onKey(e: KeyboardEvent): void {
  if (!view) return
  if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
    e.preventDefault()
    void (e.key === 'PageUp' ? view.prev() : view.goLeft())
  } else if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
    e.preventDefault()
    void (e.key === 'ArrowRight' ? view.goRight() : view.next())
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    send({ type: 'key', key: 'Find' })
  } else if (e.key === 'Escape') send({ type: 'key', key: 'Escape' })
}

// --- Notas al pie (D-137) ----------------------------------------------------------------

const types = (el: Element | null) =>
  `${el?.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? ''} ${el?.getAttribute('role') ?? ''}`
const isSuper = (el: Element | null): boolean => {
  if (!el) return false
  if (el.matches('sup')) return true
  const v = el.ownerDocument.defaultView?.getComputedStyle(el).verticalAlign ?? ''
  return v === 'super' || v === 'top' || v === 'text-top'
}
/** ¿El enlace es la llamada a una nota? Lo dice el libro o va en superíndice. */
function isNoteLink(a: Element): boolean {
  const t = types(a)
  if (/\b(noteref|doc-noteref|glossref|doc-glossref|biblioref|doc-biblioref)\b/.test(t)) return true
  if (/backlink/.test(t)) return false
  return (
    isSuper(a) || (a.children.length === 1 && isSuper(a.children[0]!)) || isSuper(a.parentElement)
  )
}

/** Más largo que esto no es una nota: se va allí. */
const NOTE_MAX = 6000

/** El texto de la nota, o null si el enlace no lleva a una nota corta. */
async function noteText(v: FoliateView, href: string): Promise<string | null> {
  const target = await v.book.resolveHref?.(href)
  const section = target ? v.book.sections?.[target.index] : null
  if (!target?.anchor || !section?.createDocument) return null
  const doc = await section.createDocument()
  const at = target.anchor(doc)
  let el = at && 'startContainer' in at ? at.startContainer.parentElement : at
  if (!el) return null
  // El destino suele ser un ancla dentro de la nota: se sube hasta su bloque.
  while (el.matches('a, span, sup, sub, em, strong, i, b, small, big') && el.parentElement)
    el = el.parentElement
  el = el.closest('aside, li, dd') ?? el
  if (el === doc.body || el === doc.documentElement) return null
  // Un título: es un capítulo, no una nota.
  if (el.matches('h1, h2, h3, section, article') || el.querySelector('h1, h2')) return null
  const text = blocksOf(el)
    .map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n')
  return text && text.length <= NOTE_MAX ? text : null
}

function onLinkClick(v: FoliateView, e: Event): void {
  const { a, href } = (e as CustomEvent<{ a: Element; href: string }>).detail
  // Eligiendo palabras, la de un enlace también se elige.
  if (selecting) return e.preventDefault()
  const follow = () => {
    send({ type: 'jump' })
    void v.goTo(href)
  }
  e.preventDefault()
  if (!isNoteLink(a)) return follow()
  noteText(v, href).then(
    (text) => (text ? send({ type: 'note', text, href }) : follow()),
    () => follow(),
  )
}

// --- Buscar (D-137) ----------------------------------------------------------------------

const MARK = 'foliate-search:'
const MAX_MATCHES = 300
let searchId = 0
let marked: string | null = null

function clearMark(): void {
  if (marked) void view?.addAnnotation({ value: MARK + marked }, true).catch(() => {})
  marked = null
}

const BLOCK = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, dd, dt, figcaption, pre, td, th'
/** Los bloques de texto de dentro (sin repetir los que contienen a otros). */
function blocksOf(root: Element): Element[] {
  const all = [...root.querySelectorAll(BLOCK)].filter((b) => (b.textContent ?? '').trim())
  const leaves = all.filter((b) => !all.some((o) => o !== b && b.contains(o)))
  return leaves.length ? leaves : [root]
}

/** Los trozos de texto de un capítulo, con un salto entre bloques distintos. */
function textNodes(doc: Document): { parts: string[]; nodes: (Text | null)[] } {
  const parts: string[] = []
  const nodes: (Text | null)[] = []
  const walker = doc.createTreeWalker(doc.body ?? doc.documentElement, NodeFilter.SHOW_TEXT)
  let last: Element | null = null
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const parent = n.parentElement
    if (!parent || parent.closest('script, style, title')) continue
    const block = parent.closest(`${BLOCK}, div, body`)
    if (last && block !== last) {
      parts.push(' ')
      nodes.push(null)
    }
    last = block
    parts.push(n.data)
    nodes.push(n)
  }
  return { parts, nodes }
}

async function search(id: number, query: string): Promise<void> {
  searchId = id
  const v = view
  clearMark()
  if (!v || !query.trim()) return
  const sections = v.book.sections ?? []
  let total = 0
  for (let index = 0; index < sections.length; index++) {
    const make = sections[index]!.createDocument
    if (!make) continue
    const items: BookMatch[] = []
    try {
      const doc = await make.call(sections[index])
      if (searchId !== id || view !== v) return
      const { parts, nodes } = textNodes(doc)
      for (const m of findText(parts, query, MAX_MATCHES - total)) {
        const from = nodes[m.start[0]]
        const to = nodes[m.end[0]]
        if (!from || !to) continue
        const range = doc.createRange()
        range.setStart(from, m.start[1])
        range.setEnd(to, m.end[1])
        let chapter: string | null = null
        try {
          chapter = v.getProgressOf(index, range).tocItem?.label?.trim() || null
        } catch {
          // Sin índice: el resultado va sin capítulo.
        }
        items.push({
          target: v.getCFI(index, range),
          section: index,
          chapter,
          pre: m.pre,
          match: m.match,
          post: m.post,
        })
      }
    } catch {
      // Un capítulo que no se puede leer no para la búsqueda.
    }
    total += items.length
    const done = total >= MAX_MATCHES
    if (items.length || index % 5 === 0 || done)
      send({ type: 'found', id, items, progress: (index + 1) / sections.length, done })
    if (done) return
    // Deja respirar al lector entre capítulos.
    await new Promise((r) => setTimeout(r))
  }
  send({ type: 'found', id, items: [], progress: 1, done: true })
}

async function goToMatch(cfi: string): Promise<void> {
  clearMark()
  if (!view) return
  await view.goTo(cfi)
  marked = cfi
  await view.addAnnotation({ value: MARK + cfi })
}

// --- Elegir palabras (D-152) ---------------------------------------------------------------

let selecting = false

/** La palabra (o las pocas palabras arrastradas) que hay donde se ha tocado. */
async function pickWord(doc: Document, e: PointerEvent, dragged: boolean): Promise<void> {
  const v = view
  const index = v?.renderer.getContents?.().find((c) => c.doc === doc)?.index
  if (!v || index === undefined) return
  const frame = doc.defaultView?.frameElement?.getBoundingClientRect()
  const low = (frame?.top ?? 0) + e.clientY > innerHeight / 2
  const sel = doc.getSelection()
  const chosen = sel?.toString().trim() ?? ''
  let range: Range | null = null
  if (chosen && sel?.rangeCount) {
    // Arrastrar para elegir una expresión corta; un párrafo no se busca.
    if (chosen.split(/\s+/).length <= 5) range = sel.getRangeAt(0).cloneRange()
    sel.removeAllRanges()
  } else if (dragged) return
  else range = wordRange(doc, e.clientX, e.clientY)
  clearMark()
  const word = range ? cleanWord(range.toString()) : ''
  if (!range || !word) return send({ type: 'word', word: null, low })
  send({ type: 'word', word, low })
  const cfi = v.getCFI(index, range)
  marked = cfi
  await v.addAnnotation({ value: MARK + cfi })
}

function wordRange(doc: Document, x: number, y: number): Range | null {
  const at = doc.caretPositionFromPoint?.(x, y)
  const old = at ? null : doc.caretRangeFromPoint?.(x, y)
  const node = at?.offsetNode ?? old?.startContainer
  if (!node) return null
  // El capítulo seguido: una palabra puede ir en varios trozos (letra capital, negrita).
  const { parts, nodes } = textNodes(doc)
  const n = nodes.indexOf(node as Text)
  if (n < 0) return null
  const starts: number[] = []
  let total = 0
  for (const p of parts) {
    starts.push(total)
    total += p.length
  }
  const found = wordAt(parts.join(''), starts[n]! + (at?.offset ?? old?.startOffset ?? 0))
  if (!found) return null
  const place = (pos: number, end: boolean): [Text, number] | null => {
    for (let i = 0; i < parts.length; i++) {
      const last = starts[i]! + parts[i]!.length
      if (nodes[i] && (end ? pos <= last && pos > starts[i]! : pos < last && pos >= starts[i]!))
        return [nodes[i]!, pos - starts[i]!]
    }
    return null
  }
  const from = place(found[0], false)
  const to = place(found[1], true)
  if (!from || !to) return null
  const range = doc.createRange()
  range.setStart(...from)
  range.setEnd(...to)
  // Al tocar un margen, el sitio más cercano es una palabra que no se ha tocado.
  const near = [...range.getClientRects()].some(
    (r) => x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6,
  )
  return near ? range : null
}

// --- Leer en voz alta (D-137) --------------------------------------------------------------

/** El último salto pedido (barra, índice o búsqueda). */
let moving: Promise<unknown> = Promise.resolve()

let speaking: { index: number; blocks: Element[]; at: number } | null = null

function paintSpoken(on: boolean): void {
  const el = speaking?.blocks[speaking.at] as HTMLElement | undefined
  if (on) el?.style?.setProperty('background-color', 'rgb(255 190 60 / 28%)', 'important')
  else el?.style?.removeProperty('background-color')
}

function currentDoc(): { doc: Document; index: number } | null {
  return view?.renderer.getContents?.()[0] ?? null
}

async function speak(to: 'start' | 'next' | 'prev' | 'stop'): Promise<void> {
  const v = view
  paintSpoken(false)
  if (!v || to === 'stop') {
    speaking = null
    return
  }
  const load = (from: 'visible' | 'first') => {
    const c = currentDoc()
    if (!c?.doc.body) return null
    const blocks = blocksOf(c.doc.body).filter((b) => (b.textContent ?? '').trim())
    let at = 0
    const range = v.lastLocation?.range
    if (from === 'visible' && range) {
      at = blocks.findIndex((b) => {
        try {
          return range.comparePoint(b, b.childNodes.length) >= 0
        } catch {
          return false
        }
      })
      if (at < 0) at = 0
    }
    return { index: c.index, blocks, at }
  }
  // Si se ha pasado de capítulo a mano, se sigue por donde se está.
  const same = speaking && currentDoc()?.index === speaking.index
  if (to === 'start' || !speaking || !same) speaking = load('visible')
  else speaking.at += to === 'next' ? 1 : -1
  if (speaking && speaking.at < 0) speaking.at = 0
  while (speaking && !(speaking.blocks[speaking.at]?.textContent ?? '').trim()) {
    if (speaking.at < speaking.blocks.length - 1) {
      speaking.at++
      continue
    }
    // Se acabó el capítulo: el siguiente.
    const sections = v.book.sections ?? []
    let index = speaking.index + 1
    while (index < sections.length && sections[index]!.linear === 'no') index++
    if (index >= sections.length) {
      speaking = null
      break
    }
    await v.goTo(index)
    if (view !== v) return
    const next = load('first')
    speaking = next?.blocks.length ? next : { index, blocks: [], at: 0 }
  }
  const el = speaking?.blocks[speaking.at]
  if (!speaking || !el) return send({ type: 'speech', text: null, lang: null })
  paintSpoken(true)
  const { index } = speaking
  await v.renderer.goTo({ index, anchor: () => el }).catch(() => {})
  send({
    type: 'speech',
    text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
    lang:
      el.closest('[lang]')?.getAttribute('lang') || el.ownerDocument.documentElement.lang || null,
  })
}

/** Cerrar un libro (foliate falla si aún no ha pintado nada: da igual). */
function closeView(v: FoliateView | null): void {
  if (!v) return
  try {
    v.close()
  } catch {
    // Sin capítulo cargado no hay nada que cerrar.
  }
  v.remove()
}

async function makeView(name: string, data: ArrayBuffer): Promise<FoliateView> {
  closeView(view)
  speaking = null
  marked = null
  searchId = 0
  const v = document.createElement('foliate-view') as FoliateView
  document.body.append(v)
  await v.open(new File([data], name))
  // Antes de cargar ningún capítulo.
  v.book.transformTarget?.addEventListener('data', (ev) => {
    const detail = (ev as CustomEvent<{ data: unknown; type: string }>).detail
    if (!MARKUP.includes(detail.type)) return
    detail.data = Promise.resolve(detail.data).then((d) =>
      typeof d === 'string' ? sanitize(d, detail.type) : d,
    )
  })
  view = v
  return v
}

async function open(msg: Extract<ToFrame, { type: 'open' }>): Promise<void> {
  const v = await makeView(msg.name, msg.data)
  const fixed = () => v.book.rendition?.layout === 'pre-paginated'
  v.addEventListener('load', (e) => {
    const doc = (e as CustomEvent<{ doc: Document }>).detail.doc
    if (!fixed()) {
      try {
        normalizeSizes(doc)
      } catch {
        // Un capítulo raro se ve con sus tamaños; nunca deja de abrirse.
      }
    }
    watchTaps(doc)
  })
  v.addEventListener('relocate', (e) => {
    const d = (e as CustomEvent<RelocateDetail>).detail
    const page = v.renderer.page
    const pages = v.renderer.pages
    // El paginador cuenta una página de relleno a cada lado.
    const sectionPages = typeof pages === 'number' && pages > 2 ? pages - 2 : null
    const screen = fixed() ? null : screenPages(v, d, sectionPages)
    send({
      type: 'relocate',
      cfi: d.cfi,
      fraction: Math.min(1, Math.max(0, d.fraction ?? 0)),
      chapter: d.tocItem?.label?.trim() || null,
      page: screen?.page ?? (d.location?.current ?? 0) + 1,
      pages: screen?.pages ?? d.location?.total ?? 0,
      screen: !!screen,
      sectionPage: typeof page === 'number' && sectionPages ? page : null,
      sectionPages,
    })
  })
  // Enlaces del propio libro: las notas al pie se enseñan sin moverse; los demás, se siguen.
  v.addEventListener('link', (e) => onLinkClick(v, e))
  // Enlaces a webs: los abre la app fuera (si son https); los internos, el lector.
  v.addEventListener('external-link', (e) => {
    e.preventDefault()
    if (selecting) return
    send({ type: 'link', href: String((e as CustomEvent<{ href: string }>).detail.href) })
  })
  applyStyle(msg.style)
  await v.init({ lastLocation: msg.location, showTextStart: !msg.location })
  send({
    type: 'opened',
    toc: (v.book.toc ?? []).map(function toc(i: ReaderTocItem): ReaderTocItem {
      return {
        label: String(i.label ?? '').trim(),
        href: String(i.href ?? ''),
        ...(i.subitems?.length ? { subitems: i.subitems.map(toc) } : {}),
      }
    }),
    sectionFractions: v.getSectionFractions(),
    dir: v.book.dir === 'rtl' ? 'rtl' : 'ltr',
    lang: languageOf(v.book.metadata?.language),
    fixedLayout: v.book.rendition?.layout === 'pre-paginated',
  })
}

async function inspect(msg: Extract<ToFrame, { type: 'inspect' }>): Promise<void> {
  const v = await makeView(msg.name, msg.data)
  const m = v.book.metadata ?? {}
  const blob = await Promise.resolve(v.book.getCover?.() ?? null).catch(() => null)
  const cover = blob ? await blob.arrayBuffer() : null
  const s = Array.isArray(m.belongsTo?.series) ? m.belongsTo.series[0] : m.belongsTo?.series
  const position = Number((s as { position?: unknown } | undefined)?.position)
  const info: BookInfo = {
    series: s ? contributor(s) : null,
    seriesNumber: Number.isFinite(position) && position > 0 ? position : null,
    title: languageMap(m.title),
    author: contributor(m.author),
    language: languageOf(m.language),
    cover,
    coverType: blob?.type || null,
  }
  closeView(v)
  view = null
  send({ type: 'inspected', ...info }, cover ? [cover] : [])
}

/** Todo el texto del libro, con los mismos trozos que la búsqueda del lector (D-147). */
async function texts(msg: Extract<ToFrame, { type: 'text' }>): Promise<void> {
  const v = await makeView(msg.name, msg.data)
  const sections = v.book.sections ?? []
  const out: BookSection[] = []
  for (let index = 0; index < sections.length; index++) {
    const make = sections[index]!.createDocument
    if (!make) continue
    try {
      const doc = await make.call(sections[index])
      const text = textNodes(doc).parts.join('')
      if (!text.trim()) continue
      const range = doc.createRange()
      range.selectNodeContents(doc.body ?? doc.documentElement)
      let label: string | null = null
      try {
        label = v.getProgressOf(index, range).tocItem?.label?.trim() || null
      } catch {
        // Sin índice: va sin título.
      }
      out.push([index, label, text])
    } catch {
      // Un capítulo que no se puede leer se salta.
    }
  }
  closeView(v)
  view = null
  send({ type: 'texts', sections: out })
}

addEventListener('message', (e: MessageEvent<ToFrame>) => {
  if (e.source !== parent || (parentOrigin !== '*' && e.origin !== parentOrigin)) return
  const msg = e.data
  const fail = (err: unknown) =>
    send({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  switch (msg?.type) {
    case 'open':
      open(msg).catch(fail)
      break
    case 'inspect':
      inspect(msg).catch(fail)
      break
    case 'select':
      selecting = msg.on
      clearMark()
      break
    case 'text':
      texts(msg).catch(fail)
      break
    case 'style':
      applyStyle(msg.style)
      break
    case 'go':
      if (!view) return
      void (msg.to === 'next'
        ? view.next()
        : msg.to === 'prev'
          ? view.prev()
          : msg.to === 'left'
            ? view.goLeft()
            : view.goRight())
      break
    case 'goTo':
      moving = Promise.resolve(view?.goTo(msg.href)).catch(() => {})
      break
    case 'goToFraction':
      moving = Promise.resolve(view?.goToFraction(msg.fraction)).catch(() => {})
      break
    case 'search':
      void search(msg.id, msg.query)
      break
    case 'goToMatch':
      moving = goToMatch(msg.cfi).catch(() => {})
      break
    case 'speak':
      // Si se acaba de saltar, se espera a llegar: si no, leería la página de antes.
      void moving
        .then(() => speak(msg.to))
        .catch(() => send({ type: 'speech', text: null, lang: null }))
      break
  }
})
addEventListener('keydown', onKey)
document.documentElement.style.cssText = 'height:100%;margin:0'
document.body.style.cssText = 'height:100%;margin:0;overflow:hidden'
const sheet = new CSSStyleSheet()
sheet.replaceSync('foliate-view { display: block; height: 100%; }')
document.adoptedStyleSheets = [sheet]
send({ type: 'ready' })
