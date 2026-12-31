import { expect, test, type Frame, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Server } from 'node:http'
import { wordPlace } from '../support/word-place'
import { fakeNews } from '../support/fake-news'
import { makeEpub, makePdf } from '../support/books'
import { collectConsoleErrors, createVaultAndEnter, launchApp, type Launched } from './app'

/**
 * Biblioteca y lector en el ordenador (D-123): el lector de ebooks va en crm-reader://,
 * otro origen con su propia CSP, sin acceso a la app; se lee con las flechas.
 */
let ctx: Launched
let page: Page
let errors: string[]
let parent: string
let server: Server
let dir: string
const shots = process.env['E2E_SHOTS']

async function shot(name: string) {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`) })
}

function readerFrame(): Frame | undefined {
  return page.frames().find((f) => f.url().startsWith('crm-reader://reader/'))
}

async function chapterFrame(): Promise<Frame> {
  let found: Frame | undefined
  await expect
    .poll(
      () => {
        found = page.frames().find((f) => f.url().startsWith('blob:crm-reader://reader/'))
        return !!found
      },
      { timeout: 20_000 },
    )
    .toBe(true)
  return found!
}

/** Título del capítulo a la vista (al saltar, su marco se cambia por otro). */
const heading = async () =>
  (await chapterFrame())
    .locator('h1')
    .textContent({ timeout: 1000 })
    .catch(() => null)

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  parent = mkdtempSync(join(tmpdir(), 'crm-e2e-libros-'))
  dir = mkdtempSync(join(tmpdir(), 'crm-e2e-libros-archivos-'))
  writeFileSync(join(dir, 'libro.epub'), makeEpub())
  writeFileSync(join(dir, 'manual.pdf'), await makePdf())
  const fake = await fakeNews()
  server = fake.server
  ctx = await launchApp([], undefined, { CRM_TEST_DICT_URL: fake.url })
  page = ctx.page
  errors = collectConsoleErrors(page)
  await createVaultAndEnter(ctx, parent)
})

test.afterAll(async () => {
  await ctx.close()
  server?.close()
  rmSync(parent, { recursive: true, force: true })
  rmSync(dir, { recursive: true, force: true })
})

test('añadir libros desde el selector del sistema', async () => {
  await page.getByTestId('nav-biblioteca').click()
  await expect(page.getByTestId('page-biblioteca')).toBeVisible()
  await ctx.app.evaluate(
    ({ dialog }, files) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: files })) as never
    },
    [join(dir, 'libro.epub'), join(dir, 'manual.pdf')],
  )
  await page.getByTestId('add-books').click()
  await expect(page.getByText('2 libros añadidos.')).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('library-tab-por-leer').click()
  const cards = page.getByTestId('book-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.filter({ hasText: 'Libro de prueba' })).toContainText('Autora Inventada')
  await expect(cards.filter({ hasText: 'Manual en PDF' }).locator('img')).toBeVisible({
    timeout: 20_000,
  })
  await shot('50-biblioteca')
})

test('el lector de ebooks va aislado y se lee con las flechas', async () => {
  await page
    .getByTestId('book-card')
    .filter({ hasText: 'Libro de prueba' })
    .getByRole('button', { name: /Leer/ })
    .click()
  await expect(page.getByTestId('reader')).toBeVisible()
  const chapter = await chapterFrame()
  await expect(chapter.locator('h1')).toHaveText('Capítulo 1', { timeout: 20_000 })
  expect(await chapter.locator('script').count()).toBe(0)

  // El libro fija la letra en píxeles (p 11 px, h1 22 px): aun así manda el tamaño elegido
  // (al 100 %, 16 px) y los títulos siguen el doble de grandes (D-132).
  const size = (sel: string) =>
    chapter
      .locator(sel)
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  await expect.poll(() => size('p')).toBe(16)
  expect(await size('h1')).toBe(32)
  await page.getByTestId('reader-size-up').click()
  await expect.poll(() => size('p')).toBeCloseTo(17.6, 1)
  expect(await size('h1')).toBeCloseTo(35.2, 1)
  await page.getByTestId('reader-size-down').click()
  await expect.poll(() => size('p')).toBe(16)
  // Páginas de pantalla, no posiciones de 1.500 caracteres.
  await expect(page.getByTestId('reader-page')).toHaveText(/^Página \d+ de \d+$/)

  // Otro origen: sin la API de la app y sin acceso a su DOM.
  const frame = readerFrame()!
  expect(
    await frame.evaluate(() => {
      let dom: string
      try {
        dom = String(window.parent.document.title)
      } catch {
        dom = 'bloqueado'
      }
      return { api: typeof (window as { api?: unknown }).api, dom, origin: location.origin }
    }),
  ).toEqual({ api: 'undefined', dom: 'bloqueado', origin: 'crm-reader://reader' })

  // Por defecto, el formato clásico (D-135): una sola página, papel y la letra clásica.
  const layout = () =>
    frame.evaluate(() => {
      const v = document.querySelector('foliate-view') as unknown as {
        renderer: HTMLElement
      }
      return v.renderer.getAttribute('max-column-count')
    })
  expect(await layout()).toBe('1')
  await expect
    .poll(async () =>
      (await chapterFrame()).evaluate(() => getComputedStyle(document.body).fontFamily),
    )
    .toContain('CRM Tinos')
  await page.getByTestId('reader-settings').click()
  await expect(page.getByTestId('reader-format-clasico')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('reader-theme-papel')).toHaveAttribute('aria-checked', 'true')
  // «El de antes»: los colores de la app, la letra del libro y dos páginas si caben.
  await page.getByTestId('reader-format-anterior').click()
  await expect(page.getByTestId('reader-theme-app')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('reader-font-libro')).toHaveAttribute('aria-checked', 'true')
  await expect.poll(layout).toBe('2')
  await page.getByTestId('reader-format-clasico').click()
  await expect.poll(layout).toBe('1')
  await page.keyboard.press('Escape')

  // Una letra que va con la app (D-124) se carga también en crm-reader://.
  await page.getByTestId('reader-settings').click()
  await page.getByTestId('reader-font-literata').click()
  await page.keyboard.press('Escape')
  await expect
    .poll(
      async () =>
        (await chapterFrame()).evaluate(async () => {
          await document.fonts.ready
          return document.fonts.check('16px "CRM Literata"')
        }),
      { timeout: 15_000 },
    )
    .toBe(true)

  const before = await page.getByTestId('reader-page').textContent()
  await page.getByTestId('reader-next').click()
  await expect(page.getByTestId('reader-page')).not.toHaveText(before ?? '')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  // Tras la animación de pasar página.
  await page.waitForTimeout(800)
  await shot('51-lector-epub')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('reader')).toHaveCount(0)
  await page.getByTestId('library-tab-leyendo').click()
  await expect(page.getByTestId('continue-reading')).toContainText('Libro de prueba')
})

test('lector a fondo: nota al pie, saltar y volver, buscar y la página sin tapar (D-137)', async () => {
  await page.getByTestId('continue-button').click()
  await expect(page.getByTestId('reader')).toBeVisible()
  let chapter = await chapterFrame()
  await expect(chapter.locator('h1')).toHaveText('Capítulo 1', { timeout: 20_000 })
  // Las barras tienen su sitio: no tapan el libro.
  const boxes = await Promise.all(
    ['.reader-top', '.reader-body', '.reader-bottom'].map((x) => page.locator(x).boundingBox()),
  )
  expect(boxes[1]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height - 1)
  expect(boxes[2]!.y).toBeGreaterThanOrEqual(boxes[1]!.y + boxes[1]!.height - 1)

  // Buscar: sin tildes, a través de las etiquetas del libro, en todos los capítulos.
  await page.keyboard.press('Control+f')
  await page.getByTestId('reader-search-input').fill('palabra escondida')
  await expect(page.getByTestId('reader-search-hit')).toHaveCount(2)
  await expect(page.getByTestId('reader-search-status')).toHaveText('2 resultados')
  await expect(page.getByTestId('reader-search-hit').nth(1)).toContainText('Capítulo 2')
  await shot('54-lector-buscar')
  const was = await page.getByTestId('reader-page').textContent()
  await page.getByTestId('reader-search-hit').nth(1).click()
  await expect.poll(heading).toBe('Capítulo 2')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  await shot('55-lector-resultado')
  // Y de vuelta a donde estaba.
  await page.getByTestId('reader-back').getByRole('button').first().click()
  await expect(page.getByTestId('reader-page')).toHaveText(was ?? '')
  await expect(page.getByTestId('reader-back')).toHaveCount(0)

  // La nota se ve sin perder la página; un enlace normal sí salta, y se puede volver.
  chapter = await chapterFrame()
  await page.getByTestId('reader-slider').fill('0')
  await chapter.locator('sup').click()
  await expect(page.getByTestId('reader-note')).toContainText('Texto de la nota uno.')
  await shot('56-lector-nota')
  await expect(chapter.locator('h1')).toHaveText('Capítulo 1')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('reader-note')).toHaveCount(0)
  await chapter.getByText('enlace al otro capítulo').click()
  await expect.poll(heading).toBe('Capítulo 2')
  await page.getByTestId('reader-back').getByRole('button').first().click()
  await expect.poll(heading).toBe('Capítulo 1')
})

test('cerrar y reabrir enseguida no retrocede', async () => {
  await page.getByTestId('reader-slider').fill('0')
  await expect(page.getByTestId('reader-page')).toHaveText(/^Página 1 de/)
  await page.waitForTimeout(700)
  await page.getByTestId('reader-next').click()
  await expect(page.getByTestId('reader-page')).toHaveText(/^Página 2 de/)
  // Sin dar tiempo a que se guarde ni a que la biblioteca se entere.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="reader-close"]')!.click()
    setTimeout(
      () => document.querySelector<HTMLElement>('[data-testid="continue-button"]')!.click(),
      0,
    )
  })
  await chapterFrame()
  await expect(page.getByTestId('reader-page')).toHaveText(/^Página 2 de/, { timeout: 20_000 })
})

test('más personalización y «El mío»', async () => {
  await page.getByTestId('reader-settings').click()
  const width = () =>
    readerFrame()!.evaluate(() =>
      (
        document.querySelector('foliate-view') as unknown as { renderer: HTMLElement }
      ).renderer.getAttribute('max-inline-size'),
    )
  const before = parseInt((await width())!)
  await page.getByRole('button', { name: 'Más', exact: true }).last().click()
  await expect.poll(async () => parseInt((await width())!)).toBeGreaterThan(before)
  await page.getByTestId('reader-theme-propio').click()
  await page.getByTestId('reader-own-bg').fill('#102030')
  await page.getByTestId('reader-paragraphs').selectOption('sangria')
  await expect
    .poll(async () =>
      (await chapterFrame())
        .locator('p')
        .nth(3)
        .evaluate((p) => parseFloat(getComputedStyle(p).textIndent)),
    )
    .toBeGreaterThan(10)
  await page.getByTestId('reader-save-look').click()
  await page.getByTestId('reader-format-clasico').click()
  await expect(page.getByTestId('reader-theme-papel')).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('reader-format-mio').click()
  await expect(page.getByTestId('reader-theme-propio')).toHaveAttribute('aria-checked', 'true')
  await shot('57-lector-ajustes')
  await page.getByTestId('reader-format-clasico').click()
  await page.keyboard.press('Escape')
  // Con los controles ocultos queda la página, discreta.
  await (await chapterFrame()).locator('body').click({ position: { x: 5, y: 5 }, force: true })
  await page.waitForTimeout(300)
  // Sin esperar a `press`: la tecla cierra el marco que tiene el foco y, si desaparece antes
  // de contestar, Playwright se queda esperando para siempre.
  void page.keyboard.press('Escape').catch(() => {})
  await expect(page.getByTestId('reader')).toHaveCount(0)
})

test('voz: sin voces instaladas lo dice, no se queda a medias', async () => {
  await page.getByTestId('continue-button').click()
  await chapterFrame()
  await expect(page.getByTestId('reader-page')).not.toHaveText('')
  await page.getByTestId('reader-speak').click()
  await expect(page.getByTestId('toast')).toContainText('no tiene voces instaladas', {
    timeout: 15_000,
  })
  await expect(page.getByTestId('reader-voice')).toHaveCount(0)
  await page.getByTestId('reader-close').click()
})

test('voz: lee párrafo a párrafo, los marca y se para', async () => {
  // Una voz de mentira: apunta lo que dice y acaba cada frase enseguida.
  await page.evaluate(() => {
    const w = window as unknown as { __said: string[]; __hold: boolean }
    w.__said = []
    const synth = {
      getVoices: () => [{ name: 'Prueba', lang: 'es-ES', localService: true }],
      addEventListener() {},
      removeEventListener() {},
      cancel() {},
      speak(u: { text: string; onend: () => void }) {
        w.__said.push(u.text)
        if (w.__said.length < 5) setTimeout(() => u.onend(), 20)
      },
    }
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
    ;(window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class {
      constructor(public text: string) {}
    }
  })
  await page.getByTestId('continue-button').click()
  await chapterFrame()
  await expect(page.getByTestId('reader-page')).not.toHaveText('')
  await page.getByTestId('reader-slider').fill('0')
  await expect.poll(heading).toBe('Capítulo 1')
  await page.getByTestId('reader-speak').click()
  const said = () => page.evaluate(() => (window as unknown as { __said: string[] }).__said)
  await expect.poll(async () => (await said()).length).toBe(5)
  expect((await said()).slice(0, 3)).toEqual([
    'Capítulo 1',
    'Web de la autora',
    'Una frase con nota1 y un enlace al otro capítulo.',
  ])
  const painted = async () =>
    (await chapterFrame())
      .locator('p')
      .evaluateAll((ps) => ps.filter((p) => (p as HTMLElement).style.backgroundColor).length)
  expect(await painted()).toBe(1)
  await shot('58-lector-voz')
  await page.getByTestId('reader-voice-stop').click()
  await expect(page.getByTestId('reader-voice')).toHaveCount(0)
  await expect.poll(painted).toBe(0)
  await page.getByTestId('reader-close').click()
})

test('el PDF se lee con pdf.js en la propia app', async () => {
  await page.getByTestId('library-tab-por-leer').click()
  await page
    .getByTestId('book-card')
    .filter({ hasText: 'Manual en PDF' })
    .getByRole('button', { name: /Leer/ })
    .click()
  await expect(page.getByTestId('reader-pdf').locator('canvas')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('reader-page')).toHaveText('Página 1 de 3')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('reader-page')).toHaveText('Página 2 de 3')
  await shot('52-lector-pdf')
  await page.getByTestId('reader-search').click()
  await page.getByTestId('reader-search-input').fill('linea 7 de la pagina 3')
  await expect(page.getByTestId('reader-search-hit')).toHaveCount(1)
  await page.getByTestId('reader-search-hit').click()
  await expect(page.getByTestId('reader-page')).toHaveText('Página 3 de 3')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  await shot('52c-pdf-resultado')
  await page.getByTestId('reader-close').click()
})

test('el PDF de la ficha se ve en el visor de archivos (D-134)', async () => {
  await page.getByTestId('library-tab-todos').click()
  await page
    .getByTestId('book-card')
    .filter({ hasText: 'Manual en PDF' })
    .getByTestId('book-details')
    .click()
  await page.getByTestId('record-panel').locator('.file-open').first().click()
  await expect(page.getByTestId('preview-pdf').locator('canvas').first()).toBeVisible({
    timeout: 20_000,
  })
  await shot('52b-visor-pdf')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
})

test('diccionario: tocar una palabra del ebook (D-152)', async () => {
  await page.getByTestId('library-tab-todos').click()
  await page
    .getByTestId('book-card')
    .filter({ hasText: 'Libro de prueba' })
    .getByRole('button', { name: /Leer/ })
    .click()
  await chapterFrame()
  await expect(page.getByTestId('reader-page')).toHaveText(/\d/)
  await page.getByTestId('reader-select').click()
  await expect(page.getByTestId('reader-selecting')).toBeVisible()
  const pageText = await page.getByTestId('reader-page').textContent()
  const tap = async (word: string) => {
    const { x, y } = await wordPlace(page, await chapterFrame(), word)
    await page.mouse.click(x, y)
    await expect(page.getByTestId('dict-word')).toHaveText(word)
  }
  // El libro dice que está en español: eso se busca en internet.
  await tap('dolor')
  await expect(page.getByTestId('dict-lang-es')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('dict-body')).toContainText('No se ha encontrado')
  // En inglés está en el diccionario del equipo; con más y traducción en internet.
  await page.getByTestId('dict-lang-en').click()
  await expect(page.getByTestId('dict-entry')).toContainText('painful grief')
  await shot('80-diccionario')
  await page.getByTestId('dict-more').click()
  await expect(page.getByTestId('dict-translations')).toContainText('dolor, pena')
  // Lo que no está en el equipo se busca solo.
  await tap('ipsum')
  await expect(page.getByTestId('dict-entry')).toContainText('only online')
  await shot('80b-diccionario-internet')
  // Ni se ha pasado página ni se sale del libro: Escape cierra la ficha y luego el modo.
  await expect(page.getByTestId('reader-page')).toHaveText(pageText!)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('dict-card')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('reader-selecting')).toHaveCount(0)
  await expect(page.getByTestId('reader')).toBeVisible()
  await page.getByTestId('reader-close').click()
})

test('diccionario: tocar una palabra del PDF (D-152)', async () => {
  await page
    .getByTestId('book-card')
    .filter({ hasText: 'Manual en PDF' })
    .getByRole('button', { name: /Leer/ })
    .click()
  const canvas = page.getByTestId('reader-pdf').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 20_000 })
  await page.getByTestId('reader-select').click()
  // La página mide 420×595: «Linea 1 de la pagina» está a 40 y 480 puntos de abajo.
  const at = async (x: number, y: number) => {
    const box = (await canvas.boundingBox())!
    await page.mouse.click(box.x + (x / 420) * box.width, box.y + ((595 - y) / 595) * box.height)
  }
  await at(52, 484)
  await expect(page.getByTestId('dict-word')).toHaveText('Linea')
  await expect(page.getByTestId('dict-entry')).toContainText('A line, in the tests.')
  await shot('81-diccionario-pdf')
  // «la» y «pagina», más a la derecha en el mismo trozo de texto.
  await at(104, 484)
  await expect(page.getByTestId('dict-word')).toHaveText('la')
  await at(125, 464)
  await expect(page.getByTestId('dict-word')).toHaveText('pagina')
  // Fuera del texto se cierra.
  await at(380, 100)
  await expect(page.getByTestId('dict-card')).toHaveCount(0)
  await page.getByTestId('reader-close').click()
})

test('buscar en todos los libros: va al sitio y no mueve la página por la que ibas (D-147)', async () => {
  await page.getByTestId('library-tab-todos').click()
  const card = page.getByTestId('book-card').filter({ hasText: 'Libro de prueba' })
  const before = await card.locator('.book-pct').textContent()
  await page.getByTestId('library-find-open').click()
  await page.getByTestId('library-find-input').fill('CAPITULO 2')
  const hits = page.getByTestId('library-find-hit')
  await expect(hits.first()).toBeVisible({ timeout: 30_000 })
  await shot('78-buscar-todos')
  await hits.first().click()
  await expect.poll(heading, { timeout: 20_000 }).toBe('Capítulo 2')
  await page.getByTestId('reader-close').click()
  // Al cerrar se vuelve a la búsqueda, tal como estaba.
  await expect(page.getByTestId('library-find-input')).toHaveValue('CAPITULO 2')
  await page.keyboard.press('Escape')
  await expect(card.locator('.book-pct')).toHaveText(before!)
  // Ya están preparados: no se vuelven a leer.
  await page.getByTestId('library-find-open').click()
  await page.getByTestId('library-find-input').fill('zzzz')
  await expect(page.getByTestId('library-find-status')).toHaveText('Nada.')
  await expect(page.getByTestId('library-find-prep')).toHaveCount(0)
  await page.keyboard.press('Escape')
})

test('curiosidades de lectura, medio escondidas (D-148)', async () => {
  await page.getByTestId('curiosities-open').click()
  await expect(page.getByTestId('curiosities')).toBeVisible()
  await shot('79-curiosidades')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('curiosities')).toHaveCount(0)
})

test('«Lista»: los libros con las vistas del motor de datos', async () => {
  await page.getByTestId('library-tab-lista').click()
  await expect(page.getByTestId('page-libro')).toBeVisible()
  await expect(page.getByTestId('page-libro')).toContainText('Libro de prueba')
  await page.getByTestId('library-tab-leyendo').click()
  await expect(page.getByTestId('continue-reading')).toBeVisible()
})

test('la tarjeta de Inicio lleva al libro que estás leyendo, sin errores', async () => {
  await page.getByTestId('nav-inicio').click()
  const card = page.getByTestId('home-reading')
  await expect(card).toBeVisible()
  await expect(card).toContainText(/Libro de prueba|Manual en PDF/)
  await shot('53-inicio-lectura')
  // Al abrir la app otra vez, directo al libro (D-137). Al cerrarlo, Inicio.
  await page.getByTestId('sidebar-lock').click()
  await page.getByTestId('unlock-password').fill('contraseña de prueba')
  await page.getByTestId('unlock-submit').click()
  await expect(page.getByTestId('reader')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('reader-close').click()
  await expect(card).toBeVisible()
  await expect(page.getByTestId('reader')).toHaveCount(0)
  expect(errors).toEqual([])
})
