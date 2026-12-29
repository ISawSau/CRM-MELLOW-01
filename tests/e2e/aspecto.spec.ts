import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeEpub, makePdf } from '../support/books'
import { FAKE_CSV, fakeNews } from '../support/fake-news'
import { outside, ugly } from '../support/layout'
import { collectConsoleErrors, createVaultAndEnter, launchApp } from './app'

/**
 * Todas las pantallas del ordenador en una ventana normal, una pequeña y una grande: nada se
 * sale, se pisa ni se corta.
 */
let ctx: Awaited<ReturnType<typeof launchApp>>
let page: Page
let server: Server
let parent: string
let errors: string[]
const SHOTS = process.env['E2E_SHOTS']
const SIZES = [
  [1280, 820],
  [960, 600],
  [1920, 1080],
] as const

test.beforeAll(async () => {
  const news = await fakeNews()
  server = news.server
  parent = mkdtempSync(join(tmpdir(), 'crm-e2e-aspecto-'))
  ctx = await launchApp([], undefined, {
    CRM_TEST_NEWS_URL: news.url,
    CRM_TEST_MARKETS_URL: news.url,
  })
  page = ctx.page
  errors = collectConsoleErrors(page)
  await createVaultAndEnter(ctx, parent)
  // Dos libros y unos ratos de lectura, para ver la biblioteca con algo dentro.
  const files = [join(parent, 'uno.epub'), join(parent, 'manual.pdf')]
  writeFileSync(files[0]!, makeEpub('Un título de libro bastante largo para probar', 'Autora'))
  writeFileSync(files[1]!, await makePdf())
  await ctx.app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: files })) as never
  }, files)
  await page.getByTestId('nav-biblioteca').click()
  await page.getByTestId('add-books').click()
  await expect(page.getByText('2 libros añadidos.')).toBeVisible({ timeout: 60_000 })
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
    for (let i = 0; i < 12; i++) {
      const at = Date.now() - i * 27 * 3600_000 - 7200_000
      await api.invoke('books:saveSession', {
        id: `sesion-aspecto-${i}`,
        recordId: r.data[0]!.id,
        startedAt: new Date(at).toISOString(),
        endedAt: new Date(at + 1800_000).toISOString(),
        seconds: 900 + i * 60,
        fromFraction: i / 40,
        toFraction: (i + 1) / 40,
        pages: 20,
      })
    }
  })
})

test.afterAll(async () => {
  await ctx?.app.close()
  server?.close()
  if (parent) rmSync(parent, { recursive: true, force: true })
})

async function check(where: string) {
  await page.waitForTimeout(250)
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `pc-${where}.png`) })
  expect.soft(await outside(page), where).toEqual([])
  expect.soft(await ugly(page, false), where).toEqual([])
}

for (const [w, h] of SIZES)
  test(`${w}×${h}: cada sección, sus pestañas y diálogos`, async () => {
    await ctx.app.evaluate(
      ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!),
      [w, h],
    )
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(w)
    const at = (id: string) => check(`${w}-${id}`)
    const go = (id: string) => page.getByTestId(`nav-${id}`).click()
    for (const id of [
      'inicio',
      'biblioteca',
      'tareas',
      'notas',
      'contactos',
      'papelera',
      'ajustes',
    ]) {
      await go(id)
      await at(id)
    }
    await go('biblioteca')
    await page.getByTestId('library-tab-todos').click()
    await at('biblioteca-libros')
    await page.getByTestId('library-find-open').click()
    await page.getByTestId('library-find-input').fill('capítulo')
    await expect(page.getByTestId('library-find-hit').first()).toBeVisible({ timeout: 30_000 })
    await at('biblioteca-buscar')
    await page.keyboard.press('Escape')
    await page.getByTestId('curiosities-open').click()
    await expect(page.locator('.curious-bars').first()).toBeVisible()
    await expect(page.getByTestId('curious-ppm')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('curious-pace')).toBeVisible()
    await page.getByTestId('curious-book').getByRole('checkbox').first().click()
    await expect(page.getByTestId('curious-pace')).toHaveCount(0)
    await at('biblioteca-curiosidades')
    await page.getByTestId('curious-book').getByRole('checkbox').first().click()
    await expect(page.getByTestId('curious-pace')).toBeVisible()
    await page.keyboard.press('Escape')
    await go('finanzas')
    await page.getByTestId('finance-add').click()
    await at('finanzas-alta')
    await page.getByTestId('movement-form').getByRole('button', { name: 'Cancelar' }).click()
    await page.getByTestId('finance-import').click()
    await page.getByTestId('import-file').setInputFiles({
      name: 'extracto.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(FAKE_CSV),
    })
    await expect(page.getByTestId('import-row')).toHaveCount(3)
    await page.getByTestId('import-columns').click()
    await at('finanzas-extracto')
    await page.keyboard.press('Escape')
    await page.getByTestId('finance-tab-suscripciones').click()
    await page.getByTestId('sub-add').click()
    await at('finanzas-suscripcion')
    for (const tab of ['historial', 'ajustes']) {
      await page.getByTestId(`finance-tab-${tab}`).click()
      await at(`finanzas-${tab}`)
    }
    await go('noticias')
    await expect(page.getByTestId('news-item').first()).toBeVisible({ timeout: 20_000 })
    await at('noticias')
    await page.getByTestId('news-mark').nth(2).click()
    await page.getByTestId('mark-all').click()
    await at('noticias-marca')
    await page.keyboard.press('Escape')
    await page.getByTestId('news-tab-politica').click()
    await page.getByTestId('news-others').first().click()
    await at('noticias-politica')
    await page.getByTestId('news-tab-austriaca').click()
    await at('noticias-austriaca')
    await page.getByTestId('news-topic').selectOption('autores')
    await at('noticias-autores')
    await page.getByTestId('news-tab-seguidos').click()
    await at('noticias-seguidos')
    await go('mercados')
    await expect(page.getByTestId('series-bce')).toContainText('2,25 %', { timeout: 20_000 })
    await at('mercados')
    await page.getByTestId('coins-choose').click()
    await expect(page.getByTestId('coin-ETH')).toBeVisible()
    await at('mercados-criptos')
    await page.keyboard.press('Escape')
  })

test('sin errores de consola', () => {
  expect(errors).toEqual([])
})
