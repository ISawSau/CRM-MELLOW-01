import { cpSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  backupsToPrune,
  backupConfigSchema,
  parseBackupName,
  SyncService,
} from '../../src/main/sync/sync-service'
import { VaultService } from '../../src/main/vault/vault-service'
import { TEST_KDF, tempDir } from './helpers'

const PASSWORD = 'contraseña de prueba'

function device(path: string, hostname: string) {
  const vault = new VaultService({ kdf: TEST_KDF, hostname })
  vault.open(path)
  const sync = new SyncService(vault, { hostname, openBrowser: () => {} })
  return { vault, sync }
}

const nombre = (v: VaultService) => v.data.listFields('contacto').find((f) => f.key === 'nombre')!
const titles = (v: VaultService) =>
  v.data
    .query('contacto')
    .map((r) => r.title)
    .sort()

async function twoDevices() {
  const parent = tempDir()
  const creator = new VaultService({ kdf: TEST_KDF, hostname: 'portatil' })
  const { status } = await creator.create(parent, 'Boveda', PASSWORD)
  creator.dispose()
  // El otro equipo tiene una copia de la bóveda (p. ej. llevada en un USB).
  const copy = join(tempDir(), 'Boveda')
  cpSync(status.path!, copy, { recursive: true })
  const remote = tempDir()
  const a = device(status.path!, 'portatil')
  const b = device(copy, 'sobremesa')
  await a.vault.unlock(PASSWORD)
  await b.vault.unlock(PASSWORD)
  return { a, b, remote }
}

describe('sincronización entre dos equipos (carpeta compartida)', () => {
  it('sube, descarga, trae los archivos y resuelve un conflicto sin perder nada', async () => {
    const { a, b, remote } = await twoDevices()

    // A conecta el destino vacío y sube su bóveda.
    a.vault.data.create('contacto', { [nombre(a.vault).id]: 'Acme' })
    a.sync.configureFolder(remote)
    await a.sync.sync()
    expect(a.sync.status()).toMatchObject({ phase: 'idle', pending: false, kind: 'folder' })
    expect(existsSync(join(remote, 'sync.json'))).toBe(true)

    // B conecta el mismo destino: descarga lo de A.
    b.sync.configureFolder(remote)
    await b.sync.sync()
    expect(titles(b.vault)).toEqual(['Acme'])

    // A añade un cliente con un archivo y cierra: se sube todo.
    const file = a.vault.data.importBuffer('logo.png', Buffer.from('imagen del logo'))
    const adj = a.vault.data.createField('contacto', { label: 'Logo', type: 'files' })
    a.vault.data.create('contacto', { [nombre(a.vault).id]: 'Beta', [adj.id]: [file] })
    expect(a.sync.status().pending).toBe(true)
    await a.sync.beforeClose()
    expect(a.sync.status().pending).toBe(false)

    // B sincroniza: ve Beta y el archivo descifrado es idéntico.
    await b.sync.sync()
    expect(titles(b.vault)).toEqual(['Acme', 'Beta'])
    expect(b.vault.data.files.read(file.id).toString()).toBe('imagen del logo')

    // Los dos cambian sin sincronizar entre medias: se juntan, sin conflicto (D-125).
    a.vault.data.create('contacto', { [nombre(a.vault).id]: 'Desde A' })
    await a.sync.sync()
    b.vault.data.create('contacto', { [nombre(b.vault).id]: 'Desde B' })
    await b.sync.sync()
    expect(b.sync.status()).toMatchObject({ phase: 'idle', conflict: null })
    await a.sync.sync()
    expect(titles(a.vault)).toEqual(['Acme', 'Beta', 'Desde A', 'Desde B'])
    expect(titles(b.vault)).toEqual(['Acme', 'Beta', 'Desde A', 'Desde B'])
    a.vault.dispose()
    b.vault.dispose()
  })

  it('al pasar del formato anterior con cambios sin subir, junta los dos sin preguntar (D-126)', async () => {
    const { a, b, remote } = await twoDevices()
    a.sync.configureFolder(remote)
    a.vault.data.create('contacto', { [nombre(a.vault).id]: 'Nube' })
    await a.sync.sync()
    // B venía del formato 1 con cambios sin subir.
    b.sync.configureFolder(remote)
    b.vault.data.create('contacto', { [nombre(b.vault).id]: 'Local' })
    b.vault.sqlite
      .prepare(
        "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('sync.state', ?, '')",
      )
      .run(JSON.stringify({ generation: 1, changeMark: 0, lastSyncAt: null }))
    b.vault.sqlite.prepare('DELETE FROM sync_outbox').run()
    await b.sync.sync()
    expect(b.sync.status()).toMatchObject({ phase: 'idle', conflict: null })
    expect(titles(b.vault)).toEqual(['Local', 'Nube'])
    const backups = readdirSync(join(b.vault.currentPath!, 'backups'))
    expect(backups.some((n) => n.endsWith('antes-de-sincronizar'))).toBe(true)
    // Lo de B llega también a A.
    await a.sync.sync()
    expect(titles(a.vault)).toEqual(['Local', 'Nube'])
    a.vault.dispose()
    b.vault.dispose()
  })

  it('rechaza un destino con otra bóveda o dentro de la propia bóveda', async () => {
    const { a, b, remote } = await twoDevices()
    const other = await twoDevices()
    other.a.sync.configureFolder(remote)
    await other.a.sync.sync()
    a.sync.configureFolder(remote)
    await a.sync.sync()
    expect(a.sync.status()).toMatchObject({ phase: 'error' })
    expect(a.sync.status().error).toMatch(/otra bóveda/)
    expect(() => a.sync.configureFolder(join(a.vault.currentPath!, 'files'))).toThrow(/fuera/)
    a.vault.dispose()
    b.vault.dispose()
    other.a.vault.dispose()
    other.b.vault.dispose()
  })
})

describe('copias de seguridad', () => {
  it('crea la copia automática cada N días (en la nube, solo si se pide) y la restaura', async () => {
    const { a, b, remote } = await twoDevices()
    b.vault.dispose()
    let now = new Date('2026-10-01T10:00:00Z')
    const sync = new SyncService(a.vault, {
      hostname: 'portatil',
      openBrowser: () => {},
      now: () => now,
    })
    sync.configureFolder(remote)
    const first = await sync.maybeBackup()
    expect(first).toMatch(/automatica$/)
    expect(await sync.maybeBackup()).toBeNull()
    // De serie se queda en este equipo: es la base de datos entera (D-133).
    expect(existsSync(join(remote, 'backups', first!))).toBe(false)
    sync.setBackupConfig({ ...sync.backupConfig(), cloud: true })
    now = new Date('2026-10-04T10:00:01Z')
    const name = (await sync.maybeBackup())!
    expect(existsSync(join(remote, 'backups', name, 'crm.db'))).toBe(true)
    const list = await sync.listBackups()
    expect(list.find((b) => b.name === name)).toMatchObject({ local: true, remote: true })

    // Restaurar devuelve la bóveda a ese momento (y se reabre: misma clave).
    a.vault.data.create('contacto', { [nombre(a.vault).id]: 'Después de la copia' })
    expect(await sync.restoreBackup(name)).toBe('reopened')
    expect(titles(a.vault)).toEqual([])
    // Lo actual quedó guardado antes de restaurar.
    expect((await sync.listBackups()).some((b) => b.reason === 'antes-de-restaurar')).toBe(true)
    a.vault.dispose()
  })

  it('retención: las 10 últimas más la última de cada mes', () => {
    const names = [
      ...Array.from(
        { length: 12 },
        (_, i) => `202610${String(i + 1).padStart(2, '0')}-100000-automatica`,
      ),
      '20260915-100000-automatica',
      '20260920-100000-automatica',
      '20260801-100000-automatica',
      '20260701-100000-antes-de-migrar-v3-a-v4',
    ]
    const cfg = backupConfigSchema.parse({})
    // Octubre: se quedan las 10 más recientes (03–12); la del mes ya es la del 12.
    // Septiembre: solo la última (20). Agosto: su única copia. Las de migración no se tocan.
    expect(backupsToPrune(names, cfg).sort()).toEqual([
      '20260915-100000-automatica',
      '20261001-100000-automatica',
      '20261002-100000-automatica',
    ])
    expect(parseBackupName('20261003-012345-automatica')).toEqual({
      date: '2026-10-03T01:23:45Z',
      reason: 'automatica',
    })
  })
})
