import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectConsoleErrors, createVaultAndEnter, launchApp } from './app'

let ctx: Awaited<ReturnType<typeof launchApp>>
let page: Page
let server: Server
let parent: string
let errors: string[]

const item = (title: string, link: string, hoursAgo: number) =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${new Date(Date.now() - hoursAgo * 3_600_000).toUTCString()}</pubDate></item>`

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url!, 'http://x').searchParams.get('u') ?? ''
    const fed = 'https://www.federalreserve.gov/nota.htm'
    res.end(
      u.includes('press_monetary')
        ? item('Federal Reserve issues FOMC statement', fed, 1)
        : u === fed
          ? 'The Committee decided to lower the target range for the federal funds rate'
          : u.includes('news_11')
            ? item('El precio del oro sube', 'https://es.investing.com/a', 2) +
              item('La inflación sube al 4 %', 'https://es.investing.com/b', 3) +
              item('La inflación baja al 2 %', 'https://es.investing.com/c', 50)
            : u.includes('ara.cat')
              ? item('El Govern apuja els impostos', 'https://www.ara.cat/a', 1)
              : u.includes('juandemariana')
                ? item('Charla en Barcelona sobre Menger', 'https://juandemariana.org/a', 1) +
                  item('Argentina está en el sendero', 'https://juandemariana.org/b', 2)
                : u.includes('openlibrary')
                  ? '{"docs":[]}'
                  : '<rss></rss>',
    )
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  parent = mkdtempSync(join(tmpdir(), 'crm-e2e-noticias-'))
  ctx = await launchApp([], undefined, {
    CRM_TEST_NEWS_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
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

test('noticias por novedad, con la bajada de tipos en rojo', async () => {
  await page.getByTestId('nav-noticias').click()
  const items = page.getByTestId('news-item')
  await expect(items).toHaveCount(4)
  await expect(items.first()).toHaveAttribute('data-level', 'peligro')
  await expect(items.first()).toContainText('La Reserva Federal baja los tipos de interés')
  await expect(items.first()).toContainText('ciclo de Mises y Hayek')
  await expect(items.nth(1)).toContainText('El precio del oro sube')
  await expect(items.first().getByRole('link')).toHaveAttribute(
    'href',
    'https://www.federalreserve.gov/nota.htm',
  )
  if (process.env['E2E_SHOTS'])
    await page.screenshot({ path: join(process.env['E2E_SHOTS'], '75-noticias.png') })
})

test('filtrar por nivel y tema, y apagar un medio', async () => {
  const items = page.getByTestId('news-item')
  await page.getByTestId('news-level-favorable').click()
  await expect(items).toHaveCount(1)
  await page.getByTestId('news-level-todas').click()
  await page.getByTestId('news-topic').selectOption('metales')
  await expect(items).toHaveCount(1)
  await page.getByTestId('news-topic').selectOption('')
  await page.getByText('Fuentes, marcas y cuánto se guarda').click()
  await page.getByTestId('news-source-investing').click()
  await expect(items).toHaveCount(1)
})

test('política por ámbito y escuela austriaca con charlas', async () => {
  const items = page.getByTestId('news-item')
  await page.getByTestId('news-tab-politica').click()
  await expect(items).toHaveCount(1)
  await expect(items).toContainText('Cataluña')
  await expect(items).toHaveAttribute('data-level', 'atencion')
  await page.getByTestId('news-topic').selectOption('mundo')
  await expect(items).toHaveCount(0)
  await page.getByTestId('news-tab-austriaca').click()
  await expect(items).toHaveCount(2)
  await expect(items.first()).toContainText('En Barcelona')
  if (process.env['E2E_SHOTS'])
    await page.screenshot({ path: join(process.env['E2E_SHOTS'], '76-austriaca.png') })
  await page.getByTestId('news-topic').selectOption('charla')
  await expect(items).toHaveCount(1)
})

test('guardar, cambiar una marca, seguir un tema y apuntar una charla (D-143)', async () => {
  const items = page.getByTestId('news-item')
  await page.getByTestId('news-tab-politica').click()
  await items.first().getByTestId('news-star').click()
  await items.first().getByTestId('news-mark').click()
  await page.getByTestId('mark-neutral').click()
  await page.getByTestId('mark-all').click()
  await page.getByTestId('mark-text').fill('apuja els')
  await page.getByTestId('mark-save').click()
  await expect(items.first()).toHaveAttribute('data-level', 'neutral')
  await expect(items.first()).toContainText('La has marcado tú.')
  await expect(page.getByTestId('news-my-mark')).toContainText('«apuja els»')

  await page.getByTestId('news-tab-guardadas').click()
  await expect(items).toHaveCount(1)
  await page.getByTestId('news-note').fill('mirar en enero')
  await page.getByTestId('news-note').blur()

  await page.getByTestId('news-tab-seguidos').click()
  await page.getByTestId('follow-text').fill('impostos')
  await page.getByTestId('follow-add').click()
  await expect(page.getByTestId('follow')).toContainText('impostos')
  await expect(items).toHaveCount(1)
  await page.getByTestId('news-tab-guardadas').click()
  await expect(page.getByTestId('news-note')).toHaveValue('mirar en enero')

  await page.getByTestId('news-tab-austriaca').click()
  await page.getByTestId('news-talk').click()
  await page.getByTestId('talk-date').fill('2030-01-15')
  await page.getByTestId('talk-save').click()
  await expect(page.getByTestId('record-panel')).toContainText('Charla en Barcelona')
  await page.keyboard.press('Escape')
})

test('autores e Inicio con lo importante de hoy', async () => {
  await page.getByTestId('nav-noticias').click()
  await page.getByTestId('news-tab-austriaca').click()
  await page.getByTestId('news-topic').selectOption('autores')
  await page.getByTestId('author-name').fill('María Blanco')
  await page.getByTestId('author-add').click()
  await page.getByRole('button', { name: 'María Blanco', exact: true }).click()
  await expect(page.getByTestId('author')).toContainText('Aún no tienes ningún libro suyo')
  await page.getByTestId('author-back').click()
  await page.getByTestId('nav-inicio').click()
  await expect(page.getByTestId('home-news').getByRole('listitem').first()).toContainText(
    'La Reserva Federal baja los tipos de interés',
  )
  if (process.env['E2E_SHOTS'])
    await page.screenshot({ path: join(process.env['E2E_SHOTS'], '77-inicio-noticias.png') })
})

test('el aviso de peligro se apaga en Ajustes', async () => {
  await page.getByTestId('nav-ajustes').click()
  const box = page.getByTestId('notify-news')
  await expect(box).toBeChecked()
  await box.click()
  await expect(box).not.toBeChecked()
  await expect(page.getByTestId('notify-tasks')).toBeChecked()
})

test('sin errores de consola ni de la CSP', () => {
  expect(errors).toEqual([])
})
