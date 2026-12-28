import type { Page } from '@playwright/test'

/** Lo visible que se sale de la pantalla o del margen de la página. */
export async function outside(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    const W = window.innerWidth
    const name = (e: HTMLElement) =>
      `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]} «${(e.textContent ?? '').trim().slice(0, 24)}»`
    const shown = (e: HTMLElement) => {
      const r = e.getBoundingClientRect()
      const s = getComputedStyle(e)
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
    }
    // Lo que va en algo que se desplaza a lo ancho puede salirse; salvo si antes hay una
    // capa fija (un diálogo dentro de la ficha): esa tiene que caber en la pantalla.
    const scrolls = (e: HTMLElement, stop: HTMLElement | null) => {
      for (let p = e.parentElement; p && p !== stop; p = p.parentElement) {
        const s = getComputedStyle(p)
        if (s.position === 'fixed') return false
        if (/auto|scroll/.test(s.overflowX)) return true
      }
      return false
    }
    const controls = 'button, a, input, select, textarea, [role="button"], h1, h2, h3, p, label'
    for (const e of document.querySelectorAll<HTMLElement>(controls)) {
      if (!shown(e)) continue
      const r = e.getBoundingClientRect()
      if ((r.right > W + 1 || r.left < -1) && !scrolls(e, null))
        out.push(`fuera de la pantalla: ${name(e)} ${Math.round(r.left)}→${Math.round(r.right)}`)
    }
    // Dentro de la página, nada pasa de su margen derecho.
    const pg = document.querySelector<HTMLElement>('.page')
    if (pg) {
      const right =
        pg.getBoundingClientRect().right - parseFloat(getComputedStyle(pg).paddingRight) + 1
      for (const e of pg.querySelectorAll<HTMLElement>('*')) {
        if (!shown(e) || getComputedStyle(e).position === 'fixed') continue
        const r = e.getBoundingClientRect()
        if (r.right > right && !scrolls(e, pg))
          out.push(`pasa del margen: ${name(e)} acaba en ${Math.round(r.right)}`)
      }
    }
    if (document.documentElement.scrollWidth > W + 1)
      out.push(`la página mide ${document.documentElement.scrollWidth} de ancho`)
    return [...new Set(out)].slice(0, 6)
  })
}

/**
 * Más cosas que se ven mal aunque quepan: texto cortado sin puntos suspensivos, botones que
 * se pisan y, en el móvil, botones demasiado pequeños para el dedo.
 */
export async function ugly(page: Page, touch: boolean): Promise<string[]> {
  return page.evaluate((touch) => {
    const out: string[] = []
    const name = (e: Element) =>
      `${e.tagName.toLowerCase()}.${String(e.getAttribute('class')).split(' ')[0]} «${(e.textContent ?? '').trim().slice(0, 30) || (e.getAttribute('aria-label') ?? '')}»`
    const top = [...document.querySelectorAll('.dialog, .popover, .menu, .panel, .reader')].at(-1)
    const root = top ?? document.querySelector('.shell') ?? document.body
    const visible = (e: Element) => {
      const r = e.getBoundingClientRect()
      const s = getComputedStyle(e)
      if (r.width < 2 || r.height < 2 || s.visibility === 'hidden' || s.opacity === '0')
        return false
      // Lo que tapa otra cosa (o queda fuera de la parte desplazada) no se ve.
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false
      const hit = document.elementFromPoint(x, y)
      return !!hit && (e.contains(hit) || hit.contains(e))
    }
    for (const e of root.querySelectorAll<HTMLElement>('*')) {
      const own = [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim())
      if (!own || !visible(e)) continue
      const s = getComputedStyle(e)
      if (
        /hidden|clip/.test(s.overflowX) &&
        s.textOverflow !== 'ellipsis' &&
        !s.webkitLineClamp.match(/\d/) &&
        e.scrollWidth > e.clientWidth + 1
      )
        out.push(`texto cortado: ${name(e)}`)
    }
    const controls = [
      ...root.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea'),
    ].filter(visible)
    // La barra de abajo flota sobre lo que se desplaza: solo se comparan los de la misma capa.
    // Lo que asoma de una zona desplazable: el resto está recortado y no pisa a nadie.
    const box = (e: Element) => {
      const r = e.getBoundingClientRect()
      const b = { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
      for (let p = e.parentElement; p; p = p.parentElement) {
        if (getComputedStyle(p).overflowY === 'visible') continue
        const c = p.getBoundingClientRect()
        b.left = Math.max(b.left, c.left)
        b.right = Math.min(b.right, c.right)
        b.top = Math.max(b.top, c.top)
        b.bottom = Math.min(b.bottom, c.bottom)
      }
      return b
    }
    const layer = (e: Element) => {
      for (let p: Element | null = e; p; p = p.parentElement)
        if (/fixed|sticky/.test(getComputedStyle(p).position)) return p
      return null
    }
    controls.forEach((a, i) => {
      const r = a.getBoundingClientRect()
      const inText = a.tagName === 'A' || a.classList.contains('btn-link') || a.closest('label')
      if (touch && !inText && Math.min(r.width, r.height) < 24)
        out.push(`pequeño para el dedo: ${name(a)} ${Math.round(r.width)}×${Math.round(r.height)}`)
      const v = box(a)
      for (const b of controls.slice(i + 1)) {
        if (a.contains(b) || b.contains(a) || layer(a) !== layer(b)) continue
        const q = box(b)
        const w = Math.min(v.right, q.right) - Math.max(v.left, q.left)
        const h = Math.min(v.bottom, q.bottom) - Math.max(v.top, q.top)
        if (w > 4 && h > 4) out.push(`se pisan: ${name(a)} y ${name(b)}`)
      }
    })
    return [...new Set(out)].slice(0, 8)
  }, touch)
}
