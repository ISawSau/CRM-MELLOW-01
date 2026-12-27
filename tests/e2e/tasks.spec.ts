import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  collectConsoleErrors,
  createVaultAndEnter,
  drag,
  launchApp,
  todayMadrid,
  type Launched,
} from './app'

let ctx: Launched
let page: Page
let errors: string[]
let parent: string
const shots = process.env['E2E_SHOTS']

async function shot(name: string) {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`) })
}

test.beforeAll(async () => {
  parent = mkdtempSync(join(tmpdir(), 'crm-e2e-tareas-'))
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

const panel = () => page.getByTestId('record-panel')

test('una tarea para hoy con checklist y repetición semanal', async () => {
  await page.getByTestId('nav-tareas').click()
  await expect(page.getByTestId('page-tarea')).toBeVisible()
  await expect(page.getByTestId('view-tab')).toHaveText([
    /Tablero/,
    /Hoy/,
    /Atrasadas/,
    /Todas/,
    /Calendario/,
  ])
  await page.getByTestId('new-record').click()
  await panel().locator('#panel-title').fill('Informe semanal')
  await panel().locator('#panel-title').press('Enter')
  await panel().getByLabel('Fecha límite').fill(todayMadrid())
  await panel().getByLabel('Prioridad').selectOption({ label: 'Alta' })

  const add = panel().getByRole('textbox', { name: 'Añadir a Checklist' })
  await add.fill('Exportar datos')
  await add.press('Enter')
  await add.fill('Enviar por correo')
  await add.press('Enter')
  // Al guardar cada elemento la lista se vuelve a pintar: se espera a que estén los dos y
  // se marca con reintento (la casilla puede cambiarse por la nueva justo al pulsarla).
  await expect(panel().getByRole('checkbox', { name: 'Hecho: Enviar por correo' })).toBeVisible()
  const done = panel().getByRole('checkbox', { name: 'Hecho: Exportar datos' })
  await expect(async () => {
    await done.check({ timeout: 2_000 })
    await expect(done).toBeChecked({ timeout: 1_000 })
  }).toPass()

  await panel().getByLabel('Repetición').selectOption({ label: 'Cada semana' })
  await panel()
    .getByRole('group', { name: 'Días de la semana' })
    .getByRole('button', { name: 'L' })
    .click()
  await expect(
    panel().getByRole('group', { name: 'Días de la semana' }).getByRole('button', { name: 'L' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await shot('20-tarea')

  // La barra lateral avisa de la tarea de hoy.
  await expect(page.getByTestId('badge-tareas')).toHaveText('1')
  await panel().getByRole('button', { name: 'Cerrar ficha' }).click()
  await page.getByTestId('view-tab').filter({ hasText: 'Hoy' }).click()
  await expect(page.getByTestId('list').locator('li')).toHaveCount(1)
  await expect(page.getByTestId('list')).toContainText('1/2')
})

test('completar la tarea crea la siguiente repetición', async () => {
  await page.getByTestId('view-tab').filter({ hasText: 'Todas' }).click()
  await page.getByTestId('table-row').first().locator('.grid-open').click()
  await panel().getByLabel('Estado').selectOption({ label: 'Hecha' })
  await expect(page.getByTestId('table-row')).toHaveCount(2)
  await expect(page.getByTestId('badge-tareas')).toHaveCount(0)
  await panel().getByRole('button', { name: 'Cerrar ficha' }).click()
  // Deshacer quita la repetición creada.
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect(page.getByTestId('table-row')).toHaveCount(1)
  await page.keyboard.press('Control+Shift+z')
  await expect(page.getByTestId('table-row')).toHaveCount(2)
  await shot('21-tareas')
})

test('tablero: mover una tarea de columna y crear un pipeline nuevo', async () => {
  await page.getByTestId('new-record').click()
  await panel().locator('#panel-title').fill('Pedir muestras')
  await panel().locator('#panel-title').press('Enter')
  await panel().getByRole('button', { name: 'Cerrar ficha' }).click()
  await page.getByTestId('view-tab').filter({ hasText: 'Tablero' }).click()
  const cols = page.getByTestId('kanban-col')
  const card = page.getByTestId('kanban-card').filter({ hasText: 'Pedir muestras' })
  const curso = cols.filter({ hasText: 'En curso' })
  await drag(page, card, curso)
  await expect(curso.getByTestId('kanban-card')).toHaveCount(1)
  await shot('22-tablero')

  // Tras arrastrar, los datos se recargan: se reabre el menú si ese refresco lo cerró.
  const addView = page.getByTestId('add-view')
  const newPipeline = page.getByRole('button', { name: '+ Pipeline nuevo…' })
  await expect(async () => {
    if ((await addView.getAttribute('aria-expanded')) !== 'true') await addView.click()
    await expect(newPipeline).toBeVisible({ timeout: 1000 })
  }).toPass()
  await newPipeline.click()
  await page.getByLabel('Nombre del pipeline').fill('Lanzamiento')
  await page.getByRole('button', { name: 'Crear', exact: true }).click()
  // Se abre la edición de etapas del pipeline nuevo.
  const dialog = page.getByTestId('field-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByPlaceholder('Nueva opción').fill('Propuesta')
  await dialog.getByRole('button', { name: 'Añadir', exact: true }).click()
  await dialog.getByRole('button', { name: 'Guardar' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('view-tab').filter({ hasText: 'Lanzamiento' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(cols.filter({ hasText: 'Propuesta' })).toHaveCount(1)
})

test('sin errores de consola ni de la CSP', () => {
  expect(errors).toEqual([])
})
