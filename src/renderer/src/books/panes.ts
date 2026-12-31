import type { BookMatch, FrameLocation, ReaderTocItem } from '@shared/reader-messages'

/** Lo que el lector pide a la vista del libro (ebook o PDF). */
export interface PaneHandle {
  next(): void
  prev(): void
  goTo(href: string): void
  goToFraction(fraction: number): void
  /** Busca en el libro; los resultados llegan por `onFound`. Vacío: para y quita la marca. */
  search(id: number, query: string): void
  /** Va a un resultado y lo marca. */
  goToMatch(m: BookMatch): void
  /** Voz: pide el párrafo que toca (llega por `onSpeech`) o la para. */
  speak(to: 'start' | 'next' | 'prev' | 'stop'): void
  /** Modo selección (D-152). */
  select(on: boolean): void
}

export interface PaneEvents {
  onOpened(info: { toc: ReaderTocItem[]; sectionFractions: number[]; lang?: string | null }): void
  onRelocate(loc: FrameLocation): void
  onTap(zone: 'left' | 'center' | 'right'): void
  onError(message: string): void
  onLink(href: string): void
  onEscape(): void
  /** Ctrl+F con el libro enfocado. */
  onFind?(): void
  onFound?(r: { id: number; items: BookMatch[]; progress: number; done: boolean }): void
  onNote?(n: { text: string; href: string }): void
  /** El libro va a saltar por un enlace suyo. */
  onJump?(): void
  /** Palabra elegida (null: ninguna), y si está en la mitad de abajo. */
  onWord?(w: { word: string | null; low: boolean }): void
  /** El PDF no tiene texto: no se puede elegir nada. */
  onNoText?(): void
  onSpeech?(s: { text: string | null; lang: string | null }): void
}
