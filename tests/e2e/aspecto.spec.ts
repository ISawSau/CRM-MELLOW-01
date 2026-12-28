import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
