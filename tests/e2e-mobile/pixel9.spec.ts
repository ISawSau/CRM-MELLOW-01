import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import type { Server } from 'node:http'
import { wordPlace } from '../support/word-place'
import { makeEpub, makePdf } from '../support/books'
import { FAKE_CSV, fakeNews } from '../support/fake-news'
import { outside, ugly } from '../support/layout'

/**
 * El móvil del usuario (Google Pixel 9: 1080 × 2424 px, 412 × 923 en CSS) con Noticias y
 * Finanzas llenas: nada se sale, se pisa, se corta ni queda pequeño para el dedo.
 */
const PORT = 17260
const BASE = `http://127.0.0.1:${PORT}`
const SHOTS = process.env['E2E_SHOTS']

test.describe.configure({ mode: 'serial' })

let engine: ChildProcess
let context: BrowserContext
let page: Page
let server: Server
const errors: string[] = []

async function check(where: string) {
  await page.waitForTimeout(300)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/p9-${where}.png` })
  expect.soft(await outside(page), where).toEqual([])
  expect.soft(await ugly(page, true), where).toEqual([])
}

async function openSection(id: string) {
  if (!(await page.getByTestId(`nav-${id}`).isVisible()))
    await page.getByTestId('mobile-menu').click()
  await page.getByTestId(`nav-${id}`).click()
}

test.beforeAll(async ({ browser }) => {
  const news = await fakeNews()
  server = news.server
  engine = spawn(process.execPath, ['tests/e2e-mobile/serve.mjs'], {
    env: {
      ...process.env,
      CRM_MOBILE_PORT: String(PORT),
      CRM_TEST_NEWS_URL: news.url,
      CRM_TEST_MARKETS_URL: news.url,
      CRM_TEST_DICT_URL: news.url,
    },
    stdio: 'inherit',
  })
  await expect
    .poll(
      () =>
        fetch(BASE)
          .then(() => true)
          .catch(() => false),
      { timeout: 20_000 },
    )
    .toBe(true)
  context = await browser.newContext({
    ...test.info().project.use,
    baseURL: BASE,
    viewport: { width: 412, height: 923 },
    deviceScaleFactor: 2.625,
  })
  await context.addCookies([{ name: 'crm', value: 'e2e-secreto', url: BASE }])
  page = await context.newPage()
  page.on('console', (m) => {
    // El libro de prueba es hostil: que el lector (otro origen) bloquee lo suyo es lo que toca.
    if (/inline event handler/.test(m.text()) && !m.location().url.startsWith(BASE)) return
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
})

test.afterAll(async () => {
  await context?.close()
  engine?.kill()
  server?.close()
})

test('bóveda nueva y la pantalla de contraseña', async () => {
  await page.goto('/')
  await check('00-bienvenida')
  await page.getByTestId('welcome-create').click()
  await page.getByTestId('create-password').fill('contraseña de prueba')
  await page.getByTestId('create-confirm').fill('contraseña de prueba')
  await check('01-crear')
  await page.getByTestId('create-submit').click()
  await page.getByTestId('recovery-saved').check({ timeout: 30_000 })
  await check('02-recuperacion')
  await page.getByTestId('recovery-continue').click()
  await expect(page.getByTestId('shell')).toBeVisible()
})

test('Noticias: todas las pestañas y sus diálogos', async () => {
  await openSection('noticias')
  const items = page.getByTestId('news-item')
  await expect(items.first()).toBeVisible({ timeout: 20_000 })
  await check('10-economia')
  await items.nth(2).getByTestId('news-mark').click()
  await page.getByTestId('mark-all').click()
  await check('11-marca')
  await page.keyboard.press('Escape')
  await page.getByTestId('news-tab-politica').click()
  await items.first().getByTestId('news-others').click()
  await check('12-politica')
  await items.first().getByTestId('news-star').click()
  await page.getByTestId('news-tab-austriaca').click()
  await check('13-austriaca')
  await page.getByTestId('news-talk').click()
  await check('14-charla')
  await page.keyboard.press('Escape')
  await page.getByTestId('news-topic').selectOption('autores')
  await check('15-autores')
  await page.getByRole('button', { name: 'Philipp Bagus' }).click()
  await expect(page.getByTestId('author')).toContainText('Dinero, crédito bancario')
  await check('16-autor')
  await page.getByTestId('news-tab-seguidos').click()
  await page.getByTestId('follow-text').fill('autónomos')
  await page.getByTestId('follow-add').click()
  await expect(items).toHaveCount(1)
  await check('17-seguidos')
  await page.getByTestId('news-tab-guardadas').click()
  await check('18-guardadas')
  await page.getByText('Fuentes, marcas y cuánto se guarda').click()
  await check('19-fuentes')
})

test('Finanzas: mes, alta, historial y ajustes', async () => {
  await openSection('finanzas')
  await page.getByTestId('finance-add').click()
  await check('20-movimiento')
  await page.getByTestId('mov-type-ingreso').click()
  await page.getByTestId('mov-amount').fill('123.456,78')
  await page.getByTestId('mov-concept').fill('Un concepto bastante largo para ver cómo se parte')
  await page.getByTestId('mov-save').click()
  await expect(page.getByTestId('movement')).toHaveCount(1)
  await check('21-mes')
  await page.getByTestId('finance-tab-historial').click()
  await check('22-historial')
  await page.getByTestId('finance-tab-ajustes').click()
  await page.getByTestId('finance-add-fixed').click()
  await check('23-ajustes')
})

test('Finanzas: suscripciones y extracto del banco (D-145)', async () => {
  await page.getByTestId('finance-tab-suscripciones').click()
  await check('24-suscripciones-vacias')
  await page.getByTestId('sub-add').click()
  await page.getByTestId('sub-name').fill('Un editor de vídeo con un nombre bastante largo')
  await page.getByTestId('sub-amount').fill('29,99')
  await check('25-suscripcion')
  await page.getByTestId('sub-save').click()
  await expect(page.getByTestId('subs-total')).toContainText(/359,88/)
  await check('26-suscripciones')
  await page.getByTestId('finance-tab-mes').click()
  await page.getByTestId('finance-import').click()
  await page.getByTestId('import-file').setInputFiles({
    name: 'extracto.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(FAKE_CSV),
  })
  await expect(page.getByTestId('import-row')).toHaveCount(3)
  await check('27-extracto')
  await page.getByTestId('import-columns').click()
  await check('28-extracto-columnas')
  await page.getByTestId('import-save').click()
  await expect(page.getByTestId('finance-month')).toContainText('noviembre')
  await expect(page.getByTestId('movement')).toHaveCount(3)
  await check('29-extracto-listo')
})

test('Mercados y elegir criptomonedas (D-146)', async () => {
  await openSection('mercados')
  await expect(page.getByTestId('series-bce')).toContainText('2,25 %', { timeout: 20_000 })
  await check('40-mercados')
  await page.getByTestId('coins-choose').click()
  await page.getByTestId('coin-PEPE').click()
  await check('41-criptos')
  await page.getByTestId('coin-done').click()
  await expect(page.getByTestId('market-price')).toHaveCount(4)
  await page.getByTestId('series-eurusd').scrollIntoViewIfNeeded()
  await check('42-mercados-abajo')
})

test('Biblioteca: buscar en todos los libros y curiosidades (D-147, D-148)', async () => {
  await openSection('biblioteca')
  const chooser = page.waitForEvent('filechooser')
  await page.getByTestId('add-books').click()
  await (
    await chooser
  ).setFiles([
    {
      name: 'un-libro.epub',
      mimeType: 'application/epub+zip',
      buffer: makeEpub('Un título de libro bastante largo para probar', 'Autora Inventada'),
    },
    { name: 'manual.pdf', mimeType: 'application/pdf', buffer: await makePdf() },
  ])
  await expect(page.getByText('2 libros añadidos.')).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('library-tab-todos').click()
  // Unos ratos de lectura, para ver las horas de cada libro (D-150).
  await page.evaluate(async () => {
    const api = (window as unknown as { api: { invoke(c: string, i?: unknown): Promise<unknown> } })
      .api
    const r = (await api.invoke('data:query', { entity: 'libro', query: { filters: [] } })) as {
      data: { id: string }[]
    }
    // Las páginas del PDF, como al abrirlo.
    await api.invoke('books:setProgress', {
      recordId: r.data[0]!.id,
      location: '1',
      fraction: 0,
      page: 1,
      pages: 3,
      chapter: null,
    })
    for (const [i, b] of r.data.entries()) {
      const at = Date.now() - 20 * 3600_000
      await api.invoke('books:saveSession', {
        id: `sesion-pixel-${i}`,
        recordId: b.id,
        startedAt: new Date(at).toISOString(),
        endedAt: new Date(at + 7200_000).toISOString(),
        seconds: 6900 - i * 2400,
        fromFraction: 0,
        toFraction: 0.2,
        pages: 60 + i * 200,
      })
    }
  })
  await expect(page.getByTestId('book-time').filter({ hasText: '1 h 55 min' })).toBeVisible()
  // Entero, sin puntos suspensivos.
  expect(
    await page
      .getByTestId('book-time')
      .evaluateAll((els) => els.every((e) => e.scrollWidth <= e.clientWidth)),
  ).toBe(true)
  await check('50-biblioteca')
  await page.getByTestId('library-find-open').click()
  await page.getByTestId('library-find-input').fill('a')
  await page.getByTestId('library-find-input').fill('capítulo')
  await expect(page.getByTestId('library-find-hit').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('library-find-prep')).toHaveCount(0, { timeout: 30_000 })
  await check('51-buscar-todos')
  await page.getByTestId('library-find-hit').first().click()
  await expect(page.getByTestId('reader')).toBeVisible()
  await page.waitForTimeout(1500)
  await check('52-resultado')
  // Diccionario (D-152): con el dedo, una palabra de arriba y otra de abajo.
  await page.getByTestId('reader-select').click()
  await check('54-elegir')
  const chapter = () => page.frames().find((f) => f.url().startsWith('blob:'))!
  const first = await wordPlace(page, chapter(), 'dolor')
  await page.touchscreen.tap(first.x, first.y)
  await page.getByTestId('dict-lang-en').click()
  await expect(page.getByTestId('dict-entry')).toContainText('painful grief')
  await check('55-diccionario')
  await page.getByTestId('dict-more').click()
  await expect(page.getByTestId('dict-translations')).toBeVisible()
  await check('56-diccionario-internet')
  await page.getByTestId('dict-card').getByRole('button', { name: 'Cerrar' }).click()
  await page.getByTestId('reader-select').click()
  await page.getByTestId('reader-close').click()
  await page.getByTestId('library-find').getByRole('button', { name: 'Cerrar' }).click()
  await page.getByTestId('curiosities-open').click()
  await expect(page.getByTestId('curious-book')).toHaveCount(2)
  await page.getByTestId('curious-book').last().getByRole('checkbox').click()
  await expect(page.getByTestId('curious-pace')).toBeVisible()
  await expect(page.getByTestId('curious-ppm')).toBeVisible({ timeout: 30_000 })
  await check('53-curiosidades')
  await page.keyboard.press('Escape')
})

test('Inicio, el menú y las demás secciones', async () => {
  await openSection('inicio')
  await check('30-inicio')
  await page.getByTestId('mobile-menu').click()
  await check('31-menu')
  await page.keyboard.press('Escape')
  for (const id of ['biblioteca', 'tareas', 'notas', 'contactos', 'papelera', 'ajustes']) {
    await openSection(id)
    await check(`32-${id}`)
  }
  // Los ajustes enteros, pantalla a pantalla.
  const main = page.locator('main')
  for (let i = 1; i < 8; i++) {
    const more = await main.evaluate((m, i) => {
      const s = [m, ...m.querySelectorAll('*')].find(
        (e) =>
          e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY),
      )
      if (!s) return false
      s.scrollTop = i * 700
      return s.scrollTop >= i * 700 - 1
    }, i)
    await check(`33-ajustes-${i}`)
    if (!more) break
  }
})

test('sin errores en la consola', () => {
  expect(errors).toEqual([])
})
