import type { BookInfo, BookSection, FromFrame, ToFrame } from '@shared/reader-messages'

/**
 * El marco aislado del lector de ebooks (D-123): otro origen con su propia CSP. Aquí solo
 * se le pasan el libro y la apariencia, y se escuchan sus mensajes (comprobando que vienen
 * de ese marco y de ese origen).
 */
export class ReaderFrame {
  readonly iframe: HTMLIFrameElement
  private readonly origin: string
  private readonly listeners = new Set<(m: FromFrame) => void>()
  private readonly onMessage: (e: MessageEvent) => void
  readonly ready: Promise<void>

  constructor(url: string, container: HTMLElement, hidden = false) {
    this.origin = new URL(url).origin
    const iframe = document.createElement('iframe')
    // Sus propios scripts sí (es el lector); nada más: ni ventanas, ni formularios, ni
    // navegar la app. allow-same-origin es su propio origen, no el de la app.
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin')
    iframe.setAttribute('referrerpolicy', 'no-referrer')
    iframe.className = 'reader-frame'
    iframe.title = 'reader'
    if (hidden) iframe.setAttribute('aria-hidden', 'true')
    iframe.src = url
    this.iframe = iframe
    let resolveReady: () => void = () => {}
    this.ready = new Promise((r) => (resolveReady = r))
    this.onMessage = (e: MessageEvent) => {
      if (e.source !== iframe.contentWindow || e.origin !== this.origin) return
      const msg = e.data as FromFrame
      if (msg?.type === 'ready') resolveReady()
      for (const l of this.listeners) l(msg)
    }
    window.addEventListener('message', this.onMessage)
    container.append(iframe)
  }

  on(listener: (m: FromFrame) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  post(msg: ToFrame, transfer: Transferable[] = []): void {
    this.iframe.contentWindow?.postMessage(msg, this.origin, transfer)
  }

  focus(): void {
    this.iframe.contentWindow?.focus()
  }

  destroy(): void {
    window.removeEventListener('message', this.onMessage)
    this.listeners.clear()
    this.iframe.remove()
  }
}

/** Hace una pregunta sobre un libro en un marco aislado invisible y espera la respuesta. */
async function ask<T>(
  url: string,
  msg: Extract<ToFrame, { data: ArrayBuffer }>,
  answer: (m: FromFrame) => T | null,
  ms: number,
): Promise<T> {
  const host = document.createElement('div')
  host.className = 'reader-inspect'
  document.body.append(host)
  const frame = new ReaderFrame(url, host, true)
  try {
    await withTimeout(frame.ready, 20_000)
    const reply = new Promise<T>((resolve, reject) => {
      frame.on((m) => {
        const r = answer(m)
        if (r) resolve(r)
        else if (m.type === 'error') reject(new Error(m.message))
      })
    })
    frame.post(msg, [msg.data])
    return await withTimeout(reply, ms)
  } finally {
    frame.destroy()
    host.remove()
  }
}

/** Título, autor y portada de un ebook. */
export function inspectEbook(url: string, name: string, data: ArrayBuffer): Promise<BookInfo> {
  return ask(
    url,
    { type: 'inspect', name, data },
    (m) => {
      if (m.type !== 'inspected') return null
      const { title, series, seriesNumber, author, language, cover, coverType } = m
      return { title, series, seriesNumber, author, language, cover, coverType }
    },
    60_000,
  )
}

/** El texto entero de un ebook, por partes. */
export function ebookText(url: string, name: string, data: ArrayBuffer): Promise<BookSection[]> {
  return ask(
    url,
    { type: 'text', name, data },
    (m) => (m.type === 'texts' ? m.sections : null),
    120_000,
  )
}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ])
}
