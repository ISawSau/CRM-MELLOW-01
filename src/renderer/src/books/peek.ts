/** Páginas seguidas, con un rato en cada una, para dar por hecho que se está leyendo. */
const PAGES = 3
const DWELL_MS = 2500

/**
 * Un libro abierto para mirar un resultado de búsqueda (D-147, D-150): decide cuándo se pasa
 * de mirar a leer. El lector también avisa de la posición al recolocar el texto, y eso no
 * cuenta: solo cambiar de sitio tras un rato en el anterior.
 */
export class Peek {
  private place: string | null = null
  private since = 0
  private pages = 0

  constructor(private readonly now: () => number = Date.now) {}

  /** Nueva posición. Verdadero si ya se está leyendo. */
  moved(place: string): boolean {
    if (place === this.place) return false
    const now = this.now()
    if (this.place !== null && now - this.since >= DWELL_MS) this.pages++
    this.place = place
    this.since = now
    return this.pages >= PAGES
  }
}
