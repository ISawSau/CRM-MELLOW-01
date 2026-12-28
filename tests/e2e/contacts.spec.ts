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
  parent = mkdtempSync(join(tmpdir(), 'crm-e2e-contactos-'))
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

test('perfil: nombre y zona horaria en Ajustes, y el saludo de Inicio', async () => {
  await page.getByTestId('nav-ajustes').click()
  const form = page.getByTestId('profile-form')
  await form.getByLabel('Tu nombre').fill('Alex Mellow')
  await expect(form.getByLabel('Zona horaria')).toHaveValue('Europe/Madrid')
  await form.getByRole('button', { name: 'Guardar perfil' }).click()
  await expect(page.getByTestId('toast')).toContainText('Perfil guardado')
  await page.getByTestId('nav-inicio').click()
  await expect(page.getByRole('heading', { name: 'Hola, Alex' })).toBeVisible()
  // Solo lo que se usa: nada de clientes, campañas ni facturación.
  await expect(page.locator('.sidebar .nav .nav-item')).toHaveText([
    'Inicio',
    'Biblioteca',
    'Tareas',
    'Notas',
    'Contactos',
    'Finanzas',
    'Noticias',
    'Mercados',
  ])
  await shot('10-inicio')
})

test('un contacto con su empresa', async () => {
  await page.getByTestId('nav-contactos').click()
  await expect(page.getByTestId('page-contacto')).toBeVisible()
  await page.getByTestId('new-record').click()
  await panel().locator('#panel-title').fill('Ana López')
  await panel().locator('#panel-title').press('Enter')
  await panel().getByLabel('Empresa').fill('Acme Moda')
  await panel().getByLabel('Empresa').press('Enter')
  await panel().getByLabel('Email').fill('ana@example.com')
  await panel().getByLabel('Email').press('Enter')
  await panel().getByRole('button', { name: 'Cerrar ficha' }).click()
  await expect(page.getByTestId('table-row')).toContainText('Acme Moda')
  await shot('11-contactos')
})

test('una nota enlazada a una tarea y de vuelta', async () => {
  await page.getByTestId('nav-notas').click()
  await page.getByTestId('new-record').click()
  await panel().locator('#panel-title').fill('Ideas de la tienda')
  await panel().locator('#panel-title').press('Enter')
  const link = panel().getByRole('textbox', { name: 'Enlazar en Tareas' })
  await link.fill('Buscar proveedor')
  await link.press('Enter')
  await panel().getByRole('button', { name: 'Abrir Buscar proveedor' }).click()
  await expect(page.getByTestId('page-tarea')).toBeVisible()
  await expect(panel().locator('#panel-title')).toHaveValue('Buscar proveedor')
  await panel().getByRole('button', { name: 'Cerrar ficha' }).click()
})

test('sin errores de consola ni de la CSP', () => {
  expect(errors).toEqual([])
})
