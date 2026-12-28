import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectConsoleErrors, createVaultAndEnter, launchApp, type Launched } from './app'

let ctx: Launched
let page: Page
let errors: string[]
let parent: string
const shots = process.env['E2E_SHOTS']

async function shot(name: string) {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`) })
}

test.beforeAll(async () => {
  parent = mkdtempSync(join(tmpdir(), 'crm-e2e-finanzas-'))
  ctx = await launchApp()
  page = ctx.page
  errors = collectConsoleErrors(page)
  await createVaultAndEnter(ctx, parent)
})

test.afterAll(async () => {
  await ctx.close()
  rmSync(parent, { recursive: true, force: true })
})

test.describe.configure({ mode: 'serial' })

async function add(type: string, amount: string, concept: string, category = '') {
  await page.getByTestId('finance-add').click()
  await page.getByTestId(`mov-type-${type}`).click()
  await page.getByTestId('mov-amount').fill(amount)
  await page.getByTestId('mov-concept').fill(concept)
  if (category) await page.getByTestId('mov-category').fill(category)
  await page.getByTestId('mov-save').click()
  await expect(page.getByTestId('movement-form')).toHaveCount(0)
}

test('apuntar el mes: ingresos, gastos y ahorro, con sus totales', async () => {
  await page.getByTestId('nav-finanzas').click()
  await expect(page.getByTestId('page-finanzas')).toBeVisible()
  await page.getByTestId('finance-add').click()
  await page.getByTestId('mov-save').click()
  await expect(page.getByTestId('movement-form')).toContainText('mayor que cero')
  await page.getByTestId('movement-form').getByRole('button', { name: 'Cancelar' }).click()
  await add('ingreso', '1.234,50', 'Proyecto de ejemplo', 'Clientes')
  await add('gasto', '200', 'Supermercado', 'Comida')
  await add('gasto', '34,50', 'Editor', 'Herramientas')
  await expect(page.getByTestId('finance-target')).toContainText(/faltan 246,90\s€/)
  await add('ahorro', '246,90', '')
  const totals = page.getByTestId('finance-totals')
  await expect(totals).toContainText(
    /Ingresado1\.234,50\s€Gastado234,50\s€Apartado246,90\s€Queda753,10\s€/,
  )
  await expect(page.getByTestId('finance-target')).toContainText('Ya has apartado')
  await expect(page.getByTestId('finance-categories')).toContainText('Comida')
  await shot('70-finanzas')
})

test('editar, borrar y separar lo personal de la LLC', async () => {
  await page.getByTestId('movement').filter({ hasText: 'Editor' }).click()
  await page.getByTestId('mov-amount').fill('30')
  await page.getByTestId('mov-scope').selectOption('personal')
  await page.getByTestId('mov-save').click()
  await expect(page.getByTestId('finance-totals')).toContainText(/Gastado230,00/)
  await page.getByTestId('finance-scope-personal').click()
  await expect(page.getByTestId('movement')).toHaveCount(1)
  await expect(page.getByTestId('finance-totals')).toContainText(/Gastado30,00/)
  await page.getByTestId('movement').click()
  await page.getByTestId('mov-delete').click()
  await expect(page.getByTestId('movement')).toHaveCount(0)
  await page.getByTestId('finance-scope-todo').click()
  await expect(page.getByTestId('movement')).toHaveCount(3)
})

test('objetivo, fijos de cada mes e historial', async () => {
  await page.getByTestId('finance-tab-ajustes').click()
  await page.getByTestId('finance-goal-name').fill('Mi tienda')
  await page.getByTestId('finance-goal-amount').fill('1.000')
  await page.getByTestId('finance-goal-amount').blur()
  await page.getByTestId('finance-add-fixed').click()
  await page.getByTestId('mov-amount').fill('15')
  await page.getByTestId('mov-concept').fill('Suscripción')
  await page.getByTestId('mov-save').click()
  await expect(page.getByTestId('finance-fixed')).toContainText('Suscripción')
  await shot('71-finanzas-ajustes')
  await page.getByTestId('finance-tab-mes').click()
  await expect(page.getByTestId('finance-savings')).toContainText(/Mi tienda246,90\s€ \/ 1\.000,00/)
  await page.getByTestId('finance-prev').click()
  await page.getByTestId('finance-fixed-add').click()
  await expect(page.getByTestId('movement')).toHaveCount(1)
  await expect(page.getByTestId('finance-fixed-add')).toHaveCount(0)
  await page.getByTestId('finance-tab-historial').click()
  await expect(page.getByTestId('finance-month-row')).toHaveCount(2)
  await shot('72-finanzas-historial')
  await page.getByTestId('finance-month-row').last().getByRole('button').click()
  await expect(page.getByTestId('movement')).toHaveCount(1)
  await page.getByTestId('nav-inicio').click()
  await expect(page.getByTestId('home-finance')).toContainText(/Ingresado1\.234,50/)
  await shot('73-inicio-finanzas')
})

test('subir el extracto del banco: elegir, categoría y no duplicar (D-145)', async () => {
  await page.getByTestId('nav-finanzas').click()
  const file = (rows: string) => ({
    name: 'extracto.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`Fecha;Concepto;Importe;Saldo\n${rows}`),
  })
  const ROWS = '05/03/2026;PANADERIA SOL;-3,20;100,00\n06/03/2026;NOMINA;1.500,00;1.600,00'
  await page.getByTestId('finance-import').click()
  await page.getByTestId('import-file').setInputFiles({
    name: 'mal.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('hola;esto;no\nes;un;extracto'),
  })
  await expect(page.getByTestId('import-csv')).toContainText('No encuentro movimientos')
  await page.getByTestId('import-file').setInputFiles(file(ROWS))
  const rows = page.getByTestId('import-row')
  await expect(rows).toHaveCount(2)
  await rows.first().getByPlaceholder('Categoría').fill('Pan')
  await page.getByTestId('import-save').click()
  await expect(page.getByTestId('finance-month')).toContainText('marzo de 2026')
  await expect(page.getByTestId('movement')).toHaveCount(2)
  await expect(page.getByTestId('finance-categories')).toContainText('Pan')
  // Otra vez el mismo, con uno nuevo: solo se marca el nuevo, con la categoría aprendida.
  await page.getByTestId('finance-import').click()
  await page
    .getByTestId('import-file')
    .setInputFiles(file(`${ROWS}\n07/03/2026;PANADERIA SOL;-4,00;1.596,00`))
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('ya estaba')
  await expect(rows.last().getByPlaceholder('Categoría')).toHaveValue('Pan')
  await page.getByTestId('import-save').click()
  await expect(page.getByTestId('movement')).toHaveCount(3)
})

test('sin errores de consola ni de la CSP', () => {
  expect(errors).toEqual([])
})
