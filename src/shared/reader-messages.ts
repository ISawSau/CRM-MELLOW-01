import type { BundledFont } from './books'
/**
 * Mensajes entre la app y el marco aislado del lector de ebooks (D-123). El marco no
 * habla con el motor: recibe el libro y la apariencia y cuenta por dónde va.
 */

export interface ReaderTocItem {
  label: string
  href: string
  subitems?: ReaderTocItem[]
}

/** Apariencia ya resuelta (colores y tipografía concretos) para el marco. */
export interface FrameStyle {
  bg: string
  fg: string
  link: string
  dark: boolean
  /** null: la del libro. */
  fontFamily: string | null
  /** Tipo de letra que va dentro de la app: el marco carga sus archivos (D-124). */
  bundledFont: BundledFont | null
  fontSize: number
  /** 0 normal, 1 más gruesa, 2 negrita. */
  weight: number
  /** 0 normal … 3 mucho más espacio entre letras y palabras. */
  spacing: number
  lineHeight: number
  /** Hueco entre columnas y a los lados, en %. */
  gap: number
  /** Margen de arriba y de abajo, en píxeles. */
  marginY: number
  /** Ancho de la columna de texto, en veces el tamaño de la letra. */
  width: number
  /** Párrafos como en el libro, con sangría y sin hueco, o con hueco y sin sangría. */
  paragraphs: 'libro' | 'sangria' | 'espacio'
  hyphens: boolean
  animated: boolean
  justify: boolean
  flow: 'paginated' | 'scrolled'
  maxColumns: 1 | 2
}

export type ToFrame =
  | {
      type: 'open'
      name: string
      data: ArrayBuffer
      /** CFI guardado (null: desde el principio del texto). */
      location: string | null
      style: FrameStyle
    }
  /** Solo leer título, autor y portada (al añadir un libro). */
  | { type: 'inspect'; name: string; data: ArrayBuffer }
  /** Sacar el texto de todo el libro (para buscar en la biblioteca, D-147). */
  | { type: 'text'; name: string; data: ArrayBuffer }
  | { type: 'style'; style: FrameStyle }
  | { type: 'go'; to: 'next' | 'prev' | 'left' | 'right' }
  | { type: 'goTo'; href: string }
  | { type: 'goToFraction'; fraction: number }
  /** Buscar en el libro (texto vacío: parar y quitar la marca). */
  | { type: 'search'; id: number; query: string }
  /** Ir a un resultado y marcarlo. */
  | { type: 'goToMatch'; cfi: string }
  /** Leer en voz alta: el marco da el texto párrafo a párrafo y lo marca. */
  | { type: 'speak'; to: 'start' | 'next' | 'prev' | 'stop' }
  /** Modo selección (D-152): tocar una palabra la elige en vez de pasar página. */
  | { type: 'select'; on: boolean }

export interface FrameLocation {
  cfi: string
  /** Del libro entero (0…1). */
  fraction: number
  chapter: string | null
  /**
   * Página de pantalla del libro entero, calculada con la letra de ahora (D-132); si aún no
   * se puede, la posición estable (unos 1.500 caracteres cada una, como las de Kindle).
   */
  page: number
  pages: number
  /** true: `page`/`pages` son páginas de pantalla; false: posiciones. */
  screen: boolean
  /** Página dentro del capítulo (con el tamaño de letra de ahora). */
  sectionPage: number | null
  sectionPages: number | null
}

/** Un resultado de la búsqueda, con lo que tiene alrededor. */
export interface BookMatch {
  /** Dónde está: CFI (ebook) o número de página (PDF). */
  target: string
  /** Parte del libro en la que está (capítulo del EPUB); en un PDF, la página. */
  section?: number
  chapter: string | null
  pre: string
  match: string
  post: string
}

/** Una parte del libro: su número (o página), su título si lo tiene, y el texto. */
export type BookSection = [index: number, label: string | null, text: string]

export interface BookInfo {
  series: string | null
  seriesNumber: number | null
  title: string | null
  author: string | null
  language: string | null
  cover: ArrayBuffer | null
  coverType: string | null
}

export type FromFrame =
  | { type: 'ready' }
  | {
      type: 'opened'
      toc: ReaderTocItem[]
      /** Dónde empieza cada capítulo (marcas en la barra de avance). */
      sectionFractions: number[]
      dir: 'ltr' | 'rtl'
      /** Idioma del libro, si lo dice. */
      lang: string | null
      /** Tamaño del texto (bytes), para el tiempo que queda. */
      fixedLayout: boolean
    }
  | ({ type: 'relocate' } & FrameLocation)
  | ({ type: 'inspected' } & BookInfo)
  /** El texto del libro, por partes: número, título y texto. */
  | { type: 'texts'; sections: BookSection[] }
  /** Toque en el libro: izquierda, centro o derecha de la pantalla. */
  | { type: 'tap'; zone: 'left' | 'center' | 'right' }
  | { type: 'key'; key: string }
  /** Resultados según se encuentran; `done` al acabar. */
  | { type: 'found'; id: number; items: BookMatch[]; progress: number; done: boolean }
  /** Una nota al pie, para verla sin perder la página. */
  | { type: 'note'; text: string; href: string }
  /** El lector va a seguir un enlace del propio libro (para poder volver). */
  | { type: 'jump' }
  /** El párrafo que toca leer en voz alta (null: se acabó el libro). */
  | { type: 'speech'; text: string | null; lang: string | null }
  /** Palabra elegida (null: se ha tocado fuera) y si está en la mitad de abajo. */
  | { type: 'word'; word: string | null; low: boolean }
  | { type: 'link'; href: string }
  | { type: 'error'; message: string }
