import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { makeEpub, makePdf } from '../support/books'

/**
 * Todas las pantallas caben en un móvil estrecho (360 px, D-134): cada sección, la ficha de
 * cada colección (también la de un brief, con más botones), la ficha de un libro y el visor
 * de su archivo, los dos lectores y los diálogos de Ajustes e Inicio. Nada visible acaba
 * fuera de la pantalla ni del margen de la página, salvo dentro de algo que se desplaza a
 * lo ancho (tablas). E2E_SHOTS=<carpeta> guarda capturas para revisarlas.
 *
 * Usa su propio motor (otro puerto y otra carpeta de datos).
 */
const PORT = 17250
const BASE = `http://127.0.0.1:${PORT}`
const PASSWORD = 'contraseña de prueba'
const SHOTS = process.env['E2E_SHOTS']
const WIDTH = Number(process.env['ANCHO'] ?? 360)

test.describe.configure({ mode: 'serial' })

let engine: ChildProcess
let context: BrowserContext
let page: Page

const shot = async (name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

/** Lo visible que se sale de la pantalla o del margen de la página. */
async function outside(): Promise<string[]> {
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

async function check(where: string) {
  await page.waitForTimeout(400)
  await shot(where)
  expect(await outside(), where).toEqual([])
}

async function openSection(id: string) {
  if (!(await page.getByTestId(`nav-${id}`).isVisible()))
    await page.getByTestId('mobile-menu').click()
  await page.getByTestId(`nav-${id}`).click()
}

test.beforeAll(async ({ browser }) => {
  engine = spawn(process.execPath, ['tests/e2e-mobile/serve.mjs'], {
    env: { ...process.env, CRM_MOBILE_PORT: String(PORT) },
    stdio: 'inherit',
  })
  for (let i = 0; i < 100; i++) {
    const up = await fetch(BASE)
      .then(() => true)
      .catch(() => false)
    if (up) break
    await new Promise((r) => setTimeout(r, 200))
  }
  context = await browser.newContext({
    ...test.info().project.use,
    baseURL: BASE,
    viewport: { width: WIDTH, height: 740 },
  })
  await context.addCookies([{ name: 'crm', value: 'e2e-secreto', url: BASE }])
  page = await context.newPage()
})

test.afterAll(async () => {
  await context?.close()
  engine?.kill()
})

test('bóveda con dos libros de nombre largo', async () => {
  await page.goto('/')
  await page.getByTestId('welcome-create').click()
  await page.getByTestId('create-password').fill(PASSWORD)
  await page.getByTestId('create-confirm').fill(PASSWORD)
  await page.getByTestId('create-submit').click()
  await page.getByTestId('recovery-saved').check({ timeout: 30_000 })
  await page.getByTestId('recovery-continue').click()
  await expect(page.getByTestId('shell')).toBeVisible()
  await openSection('biblioteca')
  const chooser = page.waitForEvent('filechooser')
  await page.getByTestId('add-books').click()
  await (
    await chooser
  ).setFiles([
    {
      name: 'Un libro con un nombre de archivo larguísimo que no cabe en la pantalla.epub',
      mimeType: 'application/epub+zip',
      buffer: makeEpub('Un título de libro bastante largo para probar', 'Autora Inventada'),
    },
    {
      name: 'manual-de-instrucciones-version-final-definitiva.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf(),
    },
  ])
  await expect(page.getByText('2 libros añadidos.')).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('library-tab-por-leer').click()
  await check('01-biblioteca')
})

test('ficha de un libro: su PDF se ve y «Guardar una copia» cabe en la pantalla', async () => {
  await page
    .getByTestId('book-card')
    .filter({ hasText: /manual/i })
    .getByTestId('book-details')
    .click()
  const panel = page.getByTestId('record-panel')
  await expect(panel).toBeVisible()
  await check('02-ficha-libro')
  // Las pestañas de la ficha se ven (con poco alto quedaban aplastadas).
  expect((await panel.locator('.tabs').boundingBox())!.height).toBeGreaterThan(20)
  await panel.locator('.file-open').first().click()
  await expect(page.getByTestId('file-preview')).toBeVisible()
  // El PDF se ve en el visor, con sus páginas (antes: «no tiene vista previa»).
  await expect(page.getByTestId('preview-pdf').locator('canvas').first()).toBeVisible({
    timeout: 20_000,
  })
  await check('03-visor-archivo')
  const save = (await page.getByTestId('preview-save').boundingBox())!
  expect(save.x + save.width).toBeLessThanOrEqual(WIDTH)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
})

test('ficha de un EPUB de nombre largo: el título entero y «Guardar una copia» a la vista (D-135)', async () => {
  await page
    .getByTestId('book-card')
    .filter({ hasText: /título/i })
    .getByTestId('book-details')
    .click()
  const panel = page.getByTestId('record-panel')
  await expect(panel).toBeVisible()
  // El título pasa a otra línea en lugar de cortarse.
  const title = panel.locator('#panel-title')
  await expect(title).toHaveValue('Un título de libro bastante largo para probar')
  expect(
    await title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.clientHeight > 50),
  ).toBe(true)
  await check('06-ficha-epub')
  await panel.locator('.file-open').first().click()
  await expect(page.getByTestId('file-preview')).toBeVisible()
  await check('07-visor-epub')
  const save = (await page.getByTestId('preview-save').boundingBox())!
  expect(save.x + save.width).toBeLessThanOrEqual(WIDTH)
  // El nombre del archivo, entero.
  const name = page.getByTestId('file-preview').locator('.preview-name')
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
})

test('los dos lectores', async () => {
  await page.goto('/')
  await openSection('biblioteca')
  await page.getByTestId('library-tab-por-leer').click()
  for (const [book, name] of [
    [/manual/i, '04-lector-pdf'],
    [/título/i, '05-lector-epub'],
  ] as const) {
    await page
      .getByTestId('book-card')
      .filter({ hasText: book })
      .getByRole('button', { name: /Leer/ })
      .click()
    await expect(page.getByTestId('reader-page')).not.toHaveText('', { timeout: 20_000 })
    await check(name)
    await page.getByTestId('reader-settings').click()
    await check(`${name}-ajustes`)
    await page.keyboard.press('Escape')
    await page.getByTestId('reader-search').click()
    await page.getByTestId('reader-search-input').fill('pagina 2')
    await expect(page.getByTestId('reader-search-status')).toHaveText(/resultado|Nada/)
    await check(`${name}-buscar`)
    await page.keyboard.press('Escape')
    await page.getByTestId('reader-close').click()
    await expect(page.getByTestId('reader')).toHaveCount(0)
  }
})

test('cada sección, la ficha nueva de cada colección y los diálogos de su cabecera', async () => {
  test.setTimeout(240_000)
  await page.goto('/')
  await expect(page.getByTestId('shell')).toBeVisible()
  // Al entrar se abre el libro que se estaba leyendo (D-137): se cierra para seguir.
  await page.getByTestId('reader-close').click()
  await page.getByTestId('mobile-menu').click()
  const ids = await page
    .locator('[data-testid^="nav-"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice(4)))
  expect(ids.length).toBeGreaterThanOrEqual(7)
  for (const id of ids) {
    await openSection(id)
    await check(`10-${id}`)
    for (const name of ['Personalizar', 'Nuevo tema', 'Ajustes']) {
      const b = page.getByRole('button', { name }).first()
      if (!(await b.count()) || !(await b.isVisible())) continue
      await b.click()
      await check(`11-${id}-${name.replace(/\W/g, '')}`)
      await page.keyboard.press('Escape')
      if (name === 'Personalizar') await page.getByRole('button', { name: 'Listo' }).click()
    }
    const add = page.getByTestId('new-record').first()
    if ((await add.count()) && (await add.isVisible())) {
      await add.click()
      await expect(page.getByTestId('record-panel')).toBeVisible()
      await check(`12-${id}-ficha`)
      await page.getByRole('button', { name: 'Cerrar ficha' }).click()
    }
  }
})
