import type { Frame, Page } from '@playwright/test'

/** Dónde está en la pantalla la primera palabra a la vista que coincide, en un capítulo. */
export async function wordPlace(
  page: Page,
  chapter: Frame,
  word: string,
): Promise<{ x: number; y: number }> {
  const size =
    page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })))
  const paragraphs = chapter.locator('p', { hasText: word })
  for (let i = 0; i < (await paragraphs.count()); i++) {
    const p = paragraphs.nth(i)
    const box = await p.boundingBox()
    if (!box) continue
    const at = await p.evaluate((el, word) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        const i = n.data.indexOf(word)
        if (i < 0) continue
        const r = document.createRange()
        r.setStart(n, i)
        r.setEnd(n, i + word.length)
        const a = r.getClientRects()[0]!
        const b = el.getBoundingClientRect()
        return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height / 2 }
      }
      return null
    }, word)
    if (!at) continue
    const [x, y] = [box.x + at.x, box.y + at.y]
    if (x > 5 && x < size.width - 5 && y > 80 && y < size.height - 110) return { x, y }
  }
  throw new Error(`«${word}» no está a la vista`)
}
