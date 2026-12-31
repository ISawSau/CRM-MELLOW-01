import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { BookSection, ReaderTocItem } from '@shared/reader-messages'
import { cleanWord, wordAt } from '@shared/dictionary'
import { findText } from '@shared/text-search'
import { fileUrl } from '../data/files'
import { loadPdfJs } from './pdfjs'

/**
 * PDF de la biblioteca con pdf.js (D-123), en la propia interfaz: pdf.js no ejecuta el
 * JavaScript de los PDF. El archivo se lee por trozos (peticiones con Range al almacén
 * cifrado), así un PDF de cientos de MB no se carga entero en la memoria del móvil.
 */

const CHUNK = 256 * 1024

async function fetchRange(url: string, begin: number, end: number): Promise<Uint8Array> {
  const res = await fetch(url, { headers: { Range: `bytes=${begin}-${end - 1}` } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return new Uint8Array(await res.arrayBuffer())
}

export interface OpenPdf {
  doc: PDFDocumentProxy
  close: () => Promise<void>
}

export async function openPdf(fileId: string, size: number): Promise<OpenPdf> {
  const lib = await loadPdfJs()
  const url = fileUrl(fileId)
  const first = await fetchRange(url, 0, Math.min(size, CHUNK))
  const transport = new lib.PDFDataRangeTransport(size, first)
  transport.requestDataRange = (begin: number, end: number) => {
    fetchRange(url, begin, end).then(
      (chunk) => transport.onDataRange(begin, chunk),
      () => {},
    )
  }
  const task: PDFDocumentLoadingTask = lib.getDocument({
    range: transport,
    rangeChunkSize: CHUNK,
    disableAutoFetch: true,
    disableStream: true,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  })
  const doc = await task.promise
  return { doc, close: () => task.destroy() }
}

/** Pinta una página en un canvas del ancho dado (en píxeles CSS). */
export async function renderPdfPage(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number | null,
  /** Parte de cada lado que se recorta (0–0,2): márgenes fuera, texto más grande (D-124). */
  crop = 0,
): Promise<{ width: number; height: number }> {
  const page = await doc.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const keep = 1 - 2 * crop
  // Ajustar al ancho o, si se da el alto, a la página entera (lo que queda tras recortar).
  let scale = cssWidth / (base.width * keep)
  if (cssHeight !== null) scale = Math.min(scale, cssHeight / (base.height * keep))
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
  const viewport = page.getViewport({ scale: scale * dpr })
  canvas.width = Math.ceil(viewport.width * keep)
  canvas.height = Math.ceil(viewport.height * keep)
  const width = Math.round((viewport.width * keep) / dpr)
  const height = Math.round((viewport.height * keep) / dpr)
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
    ...(crop > 0
      ? { transform: [1, 0, 0, 1, -viewport.width * crop, -viewport.height * crop] }
      : {}),
  }).promise
  page.cleanup()
  return { width, height }
}

/** Los trozos de texto de una página, con un salto donde acaba cada línea. */
export interface PdfText {
  parts: string[]
  /** Su sitio en la página (null: un salto). */
  boxes: ({ transform: number[]; width: number; height: number; font: string } | null)[]
}

export async function pdfPageText(doc: PDFDocumentProxy, pageNumber: number): Promise<PdfText> {
  const page = await doc.getPage(pageNumber)
  const content = await page.getTextContent()
  const out: PdfText = { parts: [], boxes: [] }
  for (const i of content.items) {
    if (!('str' in i)) continue
    if (i.str) {
      out.parts.push(i.str)
      out.boxes.push({
        transform: i.transform as number[],
        width: i.width,
        height: i.height,
        font: content.styles[i.fontName]?.fontFamily ?? 'sans-serif',
      })
    }
    if (i.hasEOL) {
      out.parts.push(' ')
      out.boxes.push(null)
    }
  }
  return out
}

/** Marca en el canvas de una página los trozos que contienen lo buscado. */
export async function markPdfPage(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  crop: number,
  query: string,
): Promise<void> {
  const text = await pdfPageText(doc, pageNumber)
  const matches = findText(text.parts, query)
  if (!matches.length) return
  const page = await doc.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const scale = canvas.width / (base.width * (1 - 2 * crop))
  const viewport = page.getViewport({ scale })
  const ctx = canvas.getContext('2d')!
  ctx.save()
  ctx.globalCompositeOperation = 'multiply'
  ctx.fillStyle = 'rgb(255 205 80)'
  for (const m of matches)
    for (let p = m.start[0]; p <= m.end[0]; p++) {
      const box = text.boxes[p]
      const str = text.parts[p] ?? ''
      if (!box || !str.length) continue
      // Las letras miden más o menos lo mismo: basta para señalar dónde está.
      const from = p === m.start[0] ? m.start[1] / str.length : 0
      const to = p === m.end[0] ? m.end[1] / str.length : 1
      const [x, y] = [box.transform[4]!, box.transform[5]!]
      const h = box.height || 10
      const a = viewport.convertToViewportPoint(x + box.width * from, y - h * 0.2) as number[]
      const b = viewport.convertToViewportPoint(x + box.width * to, y + h * 0.9) as number[]
      ctx.fillRect(
        Math.min(a[0]!, b[0]!) - viewport.width * crop,
        Math.min(a[1]!, b[1]!) - viewport.height * crop,
        Math.abs(b[0]! - a[0]!),
        Math.abs(b[1]! - a[1]!),
      )
    }
  ctx.restore()
}

/**
 * La palabra que hay en un punto de una página pintada (D-152), y cómo marcarla. `text` es
 * falso si la página es una imagen.
 */
export async function pdfWordAt(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  crop: number,
  /** El punto, de 0 a 1 dentro del canvas. */
  at: { x: number; y: number },
): Promise<{ text: boolean; word: string | null; mark: () => () => void }> {
  const text = await pdfPageText(doc, pageNumber)
  const none = { text: text.parts.length > 0, word: null, mark: () => () => {} }
  const page = await doc.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: canvas.width / (base.width * (1 - 2 * crop)) })
  const [off, offY] = [viewport.width * crop, viewport.height * crop]
  const [px, py] = [at.x * canvas.width + off, at.y * canvas.height + offY]
  const rectOf = (p: number, from: number, to: number) => {
    const { transform: m, width, height } = text.boxes[p]!
    const h = height || 10
    const a = viewport.convertToViewportPoint(m[4]! + width * from, m[5]! - h * 0.2) as number[]
    const b = viewport.convertToViewportPoint(m[4]! + width * to, m[5]! + h * 0.9) as number[]
    return {
      left: Math.min(a[0]!, b[0]!),
      top: Math.min(a[1]!, b[1]!),
      width: Math.abs(b[0]! - a[0]!),
      height: Math.abs(b[1]! - a[1]!),
    }
  }
  const ctx = canvas.getContext('2d')!
  // Dónde acaba cada letra: con una letra parecida, en proporción al ancho de verdad.
  const cuts = (p: number): number[] => {
    ctx.save()
    ctx.font = `100px ${/^[a-z- ]+$/i.test(text.boxes[p]!.font) ? text.boxes[p]!.font : 'serif'}`
    const s = text.parts[p]!
    const total = ctx.measureText(s).width || 1
    const out = [0]
    for (let i = 1; i <= s.length; i++) out.push(ctx.measureText(s.slice(0, i)).width / total)
    ctx.restore()
    return out
  }
  const p = text.boxes.findIndex((b, i) => {
    if (!b || !text.parts[i]!.trim()) return false
    const r = rectOf(i, 0, 1)
    return px >= r.left - 2 && px <= r.left + r.width + 2 && py >= r.top && py <= r.top + r.height
  })
  if (p < 0) return none
  const r = rectOf(p, 0, 1)
  const inside = cuts(p)
  const x = (px - r.left) / (r.width || 1)
  const letter = Math.max(0, inside.findIndex((c) => c > x) - 1)

  // La página seguida, juntando las palabras partidas con guion al final de la línea.
  let all = ''
  const starts = text.parts.map((s, i) => {
    const joined = !text.boxes[i] && /[A-Za-z\u00c0-\u1fff]-$/.test(text.parts[i - 1] ?? '')
    const start = all.length
    all += joined ? '' : s
    return start
  })
  const found = wordAt(all, starts[p]! + letter)
  if (!found) return none
  // El guion de partir la línea no es de la palabra (el de «well-known», sí).
  let word = ''
  for (let i = found[0]; i < found[1]; i++) {
    const part = starts.findLastIndex((s, k) => s <= i && !!text.boxes[k])
    const last = i === starts[part]! + text.parts[part]!.length - 1
    if (all[i] === '-' && last && !text.boxes[part + 1]) continue
    word += all[i]
  }
  return {
    text: true,
    word: cleanWord(word) || null,
    mark: () => {
      const saved: [ImageData, number, number][] = []
      ctx.save()
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = 'rgb(255 205 80)'
      for (const [i, s] of text.parts.entries()) {
        const from = Math.max(found[0], starts[i]!)
        const to = Math.min(found[1], starts[i]! + s.length)
        if (!text.boxes[i] || from >= to) continue
        const c = cuts(i)
        const q = rectOf(i, c[from - starts[i]!]!, c[to - starts[i]!]!)
        const [l, t] = [Math.floor(q.left - off), Math.floor(q.top - offY)]
        const [w, h] = [Math.ceil(q.width) + 1, Math.ceil(q.height) + 1]
        saved.push([ctx.getImageData(l, t, w, h), l, t])
        ctx.fillRect(l, t, w, h)
      }
      ctx.restore()
      return () => {
        for (const [data, l, t] of saved.reverse()) ctx.putImageData(data, l, t)
      }
    },
  }
}

/** Índice del PDF (marcadores), con el número de página de cada entrada. */
export async function pdfOutline(doc: PDFDocumentProxy): Promise<ReaderTocItem[]> {
  const outline = await doc.getOutline().catch(() => null)
  if (!outline) return []
  const pageOf = async (dest: unknown): Promise<number | null> => {
    try {
      const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      if (!Array.isArray(d) || !d[0]) return null
      const ref = d[0] as { num: number; gen: number } | number
      return typeof ref === 'number' ? ref + 1 : (await doc.getPageIndex(ref)) + 1
    } catch {
      return null
    }
  }
  const walk = async (
    items: { title: string; dest: unknown; items?: unknown[] }[],
  ): Promise<ReaderTocItem[]> => {
    const out: ReaderTocItem[] = []
    for (const i of items.slice(0, 500)) {
      const page = await pageOf(i.dest)
      const sub = i.items?.length
        ? await walk(i.items as { title: string; dest: unknown; items?: unknown[] }[])
        : []
      out.push({
        label: String(i.title ?? '').trim(),
        href: page ? String(page) : '',
        ...(sub.length ? { subitems: sub } : {}),
      })
    }
    return out
  }
  return walk(outline as { title: string; dest: unknown; items?: unknown[] }[])
}

/** Título, autor, páginas y portada (la primera página) de un PDF que se añade. */
export async function inspectPdf(
  fileId: string,
  size: number,
): Promise<{ title: string | null; author: string | null; pages: number; cover: Blob | null }> {
  const { doc, close } = await openPdf(fileId, size)
  try {
    const meta = await doc.getMetadata().catch(() => null)
    const info = (meta?.info ?? {}) as { Title?: unknown; Author?: unknown }
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null)
    const canvas = document.createElement('canvas')
    let cover: Blob | null = null
    try {
      await renderPdfPage(doc, 1, canvas, 480 / Math.min(window.devicePixelRatio || 1, 2.5), null)
      cover = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82))
    } catch {
      cover = null
    }
    return { title: str(info.Title), author: str(info.Author), pages: doc.numPages, cover }
  } finally {
    await close()
  }
}

/** El texto entero de un PDF, página a página (vacío si está escaneado). */
export async function pdfText(fileId: string, size: number): Promise<BookSection[]> {
  const { doc, close } = await openPdf(fileId, size)
  try {
    const out: BookSection[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const text = (await pdfPageText(doc, n)).parts.join('')
      if (text.trim()) out.push([n, null, text])
    }
    return out
  } finally {
    close()
  }
}
