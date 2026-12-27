import { expect, test, type Page } from '@playwright/test'

/**
 * La app de Android en pantalla de móvil (D-101), contra el mismo servidor local que lleva el
 * APK. E2E_SHOTS=<carpeta> guarda capturas de cada pantalla para revisarlas.
 */
const SHOTS = process.env['E2E_SHOTS']

test.describe.configure({ mode: 'serial' })

let page: Page
const errors: string[] = []

const shot = async (name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

/** Ninguna página se sale de la pantalla en horizontal (lo ancho se desplaza en su caja). */
const noHorizontalScroll = async () =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  )

const back = () =>
  page.evaluate(() => (window as { __crmBack?: () => boolean }).__crmBack?.() ?? false)

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    ...test.info().project.use,
  })
  await context.addCookies([{ name: 'crm', value: 'e2e-secreto', url: baseURL! }])
  page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) errors.push(m.text())
  })
})

test('sin el secreto de la sesión no se ve nada', async ({ baseURL }) => {
  expect((await fetch(baseURL!)).status).toBe(403)
  expect((await fetch(baseURL!, { headers: { Cookie: 'crm=otro' } })).status).toBe(403)
})

test('crea la bóveda sin elegir carpeta y entra', async () => {
  await page.goto('/')
  await expect(page.getByTestId('welcome-create')).toBeVisible()
  await expect(page.getByTestId('welcome-clone')).toBeVisible()
  // En el móvil no se abre una carpeta suelta: la bóveda vive dentro de la app.
  await expect(page.getByTestId('welcome-open')).toHaveCount(0)
  await shot('01-bienvenida')
  await page.getByTestId('welcome-create').click()
  await expect(page.getByTestId('create-pick')).toHaveCount(0)
  await page.getByTestId('create-password').fill('contraseña de prueba')
  await page.getByTestId('create-confirm').fill('contraseña de prueba')
  await page.getByTestId('create-submit').click()
  await page.getByTestId('recovery-saved').check({ timeout: 30_000 })
  await shot('02-recuperacion')
  await page.getByTestId('recovery-continue').click()
  await expect(page.getByTestId('shell')).toBeVisible()
  await expect(page.getByTestId('mobile-topbar')).toContainText('Inicio')
  await expect(page.getByTestId('mobile-tabbar')).toBeVisible()
  await page.waitForTimeout(1000)
  await shot('03-inicio')
  await noHorizontalScroll()
})

test('menú lateral: se abre, navega y se cierra', async () => {
  await page.getByTestId('mobile-menu').click()
  await expect(page.getByTestId('nav-ajustes')).toBeVisible()
  await page.waitForTimeout(400)
  await shot('04-menu')
  await page.getByTestId('nav-contactos').click()
  await expect(page.getByTestId('nav-ajustes')).toBeHidden()
  await expect(page.getByTestId('mobile-topbar')).toContainText('Contactos')
  await expect(page.getByTestId('tab-more')).toHaveAttribute('aria-current', 'page')
  await shot('05-contactos')
  await noHorizontalScroll()
})

test('barra inferior, una nota nueva en ficha a pantalla completa y «atrás»', async () => {
  await page.getByTestId('tab-notas').click()
  await expect(page.getByTestId('page-nota')).toBeVisible()
  await page.getByTestId('new-record').click()
  const panel = page.getByTestId('record-panel')
  await panel.locator('#panel-title').fill('Nota del móvil')
  await panel.locator('#panel-title').press('Enter')
  const box = await panel.boundingBox()
  expect(box?.width).toBe(page.viewportSize()!.width)
  await shot('06-ficha')
  // «Atrás» de Android cierra la ficha y después vuelve a Inicio.
  expect(await back()).toBe(true)
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('Nota del móvil')).toBeVisible()
  await shot('07-notas')
  await noHorizontalScroll()
  expect(await back()).toBe(true)
  await expect(page.getByTestId('mobile-topbar')).toContainText('Inicio')
  expect(await back()).toBe(false)
})

test('las demás pantallas caben a lo ancho', async () => {
  for (const s of ['tareas', 'biblioteca']) {
    await page.getByTestId(`tab-${s}`).click()
    await page.waitForTimeout(500)
    await shot(`08-${s}`)
    await noHorizontalScroll()
  }
  for (const s of ['contactos', 'finanzas', 'noticias', 'papelera', 'ajustes']) {
    await page.getByTestId('mobile-menu').click()
    await page.getByTestId(`nav-${s}`).click()
    await page.waitForTimeout(500)
    await shot(`09-${s}`)
    await noHorizontalScroll()
  }
  // La sincronización en el móvil es solo con Google Drive.
  await expect(page.getByTestId('sync-folder')).toHaveCount(0)
})

test('barra inferior a tu gusto (D-129)', async () => {
  // Seguimos en Ajustes: la barra inferior solo sale con la pantalla estrecha.
  const block = page.getByTestId('mobile-tabs-settings')
  await expect(block).toBeVisible()
  const tabs = page.getByTestId('mobile-tabbar').locator('.m-tab')
  await expect(tabs).toHaveText(['Inicio', 'Biblioteca', 'Tareas', 'Notas', 'Más'])
  await page.getByTestId('tab-remove-notas').click()
  await expect(page.getByTestId('tab-notas')).toHaveCount(0)
  await page.getByTestId('tab-add').selectOption('contactos')
  await expect(tabs).toHaveText(['Inicio', 'Biblioteca', 'Tareas', 'Contactos', 'Más'])
  await block.getByRole('button', { name: 'Subir Contactos' }).click()
  await expect(tabs).toHaveText(['Inicio', 'Biblioteca', 'Contactos', 'Tareas', 'Más'])
  await block.scrollIntoViewIfNeeded()
  await shot('10-barra-inferior')
  await noHorizontalScroll()
  await page.getByTestId('tab-contactos').click()
  await expect(page.getByTestId('mobile-topbar')).toContainText('Contactos')
  await expect(page.getByTestId('tab-contactos')).toHaveAttribute('aria-current', 'page')
  // Y de vuelta a las de serie.
  await page.getByTestId('mobile-menu').click()
  await page.getByTestId('nav-ajustes').click()
  await page.getByRole('button', { name: 'Volver a las de serie' }).click()
  await expect(tabs).toHaveText(['Inicio', 'Biblioteca', 'Tareas', 'Notas', 'Más'])
})

test('salir de la app no la bloquea: sigue abierta el tiempo elegido (D-130)', async () => {
  // Lo que avisa el lado nativo de Android al apagar la pantalla o salir de la app.
  const notice = (path: string) =>
    page.evaluate(
      (p) =>
        fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
      path,
    )
  const away = page.getByTestId('away-lock')
  await expect(away).toHaveValue('15')
  await notice('/native/lock')
  await notice('/native/background')
  await page.waitForTimeout(500)
  await notice('/native/foreground')
  await page.waitForTimeout(300)
  await expect(page.getByTestId('shell')).toBeVisible()
  await expect(page.getByTestId('unlock-password')).toHaveCount(0)
  // «Bloquear al momento»: como antes, al salir se bloquea.
  await away.selectOption('0')
  await notice('/native/background')
  await expect(page.getByTestId('unlock-password')).toBeVisible()
  await page.getByTestId('unlock-password').fill('contraseña de prueba')
  await page.getByTestId('unlock-submit').click()
  await expect(page.getByTestId('shell')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('mobile-menu').click()
  await page.getByTestId('nav-ajustes').click()
  await page.getByTestId('away-lock').selectOption('15')
  await expect(page.getByTestId('away-lock')).toHaveValue('15')
})

test('bloquea desde la barra superior', async () => {
  await page.getByTestId('mobile-lock').click()
  await expect(page.getByTestId('unlock-password')).toBeVisible()
  await shot('11-bloqueada')
  expect(errors).toEqual([])
})
