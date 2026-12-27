import { randomBytes } from 'node:crypto'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { closeDb, openEncryptedDb, type SqliteDb } from '../../src/main/db/connection'
import { runMigrations } from '../../src/main/db/migrate'
import { MIGRATIONS } from '../../src/main/db/migrations'
import { DataService } from '../../src/main/data/data-service'
import { SyncService } from '../../src/main/sync/sync-service'
import { VaultService } from '../../src/main/vault/vault-service'
import { TEST_KDF, tempDir } from './helpers'

const open: SqliteDb[] = []
const vaults: VaultService[] = []
afterEach(() => {
  while (open.length) closeDb(open.pop()!)
  for (const v of vaults.splice(0)) v.dispose()
})

const REDISENO = MIGRATIONS.findIndex((m) => m.tag === '0010_rediseno')
const OLD = MIGRATIONS.slice(0, REDISENO)
const AT = '2026-10-01T10:00:00.000Z'

/** Una bóveda como la dejaba la 0.20: contactos con su cliente, Meta, briefs, ajustes… */
function fillOld(db: SqliteDb, metaRows = 3): void {
  const field = db.prepare(
    `INSERT INTO field_defs (id, entity, key, label, type, config, position, visible, required, system, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 1, ?, ?)`,
  )
  const fields: [string, string, string, string, Record<string, unknown>][] = [
    ['f-cli-nombre', 'cliente', 'nombre', 'text', {}],
    ['f-cli-tareas', 'cliente', 'tareas', 'relation', { target: 'tarea', inverseOf: 'f-tar-cli' }],
    ['f-con-nombre', 'contacto', 'nombre', 'text', {}],
    ['f-con-cli', 'contacto', 'cliente', 'relation', { target: 'cliente', multiple: false }],
    ['f-con-email', 'contacto', 'email', 'email', {}],
    ['f-con-n', 'contacto', 'n', 'rollup', { relationField: 'f-con-cli', fn: 'count' }],
    ['f-tar-titulo', 'tarea', 'titulo', 'text', {}],
    ['f-tar-cli', 'tarea', 'cliente', 'relation', { target: 'cliente', multiple: false }],
    ['f-tar-notas', 'tarea', 'notas', 'relation', { target: 'nota', multiple: true }],
    ['f-not-titulo', 'nota', 'titulo', 'text', {}],
    ['f-bri-titulo', 'brief', 'titulo', 'text', {}],
  ]
  fields.forEach(([id, entity, key, type, config], i) =>
    field.run(id, entity, key, key, type, JSON.stringify(config), i, AT, AT),
  )
  const rec = db.prepare(
    'INSERT INTO records (id, entity, data, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
  const fts = db.prepare(
    "INSERT INTO search_fts (record_id, entity, title, body) VALUES (?, ?, ?, '')",
  )
  const add = (id: string, entity: string, data: Record<string, unknown>, deleted = false) => {
    rec.run(id, entity, JSON.stringify(data), AT, AT, deleted ? AT : null)
    fts.run(id, entity, id)
    db.prepare(
      "INSERT INTO history (record_id, entity, at, action, changes) VALUES (?, ?, ?, 'create', '{}')",
    ).run(id, entity, AT)
  }
  add('acme', 'cliente', { 'f-cli-nombre': 'Acme "S.L."' })
  add('viejo', 'cliente', { 'f-cli-nombre': 'Viejo' }, true)
  add('ana', 'contacto', { 'f-con-nombre': 'Ana', 'f-con-email': 'ana@example.com' })
  add('luis', 'contacto', { 'f-con-nombre': 'Luis' })
  add('t1', 'tarea', { 'f-tar-titulo': 'Llamar' })
  add('n1', 'nota', { 'f-not-titulo': 'Idea' })
  add('b1', 'brief', { 'f-bri-titulo': 'Lanzamiento' })
  const link = db.prepare(
    'INSERT INTO links (field_id, from_id, to_id, position, created_at) VALUES (?, ?, ?, 0, ?)',
  )
  link.run('f-con-cli', 'ana', 'acme', AT)
  link.run('f-tar-cli', 't1', 'acme', AT)
  link.run('f-tar-notas', 't1', 'n1', AT)
  db.prepare(
    `INSERT INTO views (id, entity, name, kind, config, position, created_at, updated_at)
     VALUES ('v1', 'cliente', 'Todos', 'table', '{}', 0, ?, ?)`,
  ).run(AT, AT)
  const set = db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
  for (const key of [
    'meta.config',
    'meta.settings',
    'analysis.alerts',
    'gmail.config',
    'reports.templates',
    'briefs.templates',
    'mail.templates',
    'timer.running',
    'home.layout',
  ])
    set.run(key, '{}', AT)
  set.run('data.seeded.cliente', '6', AT)
  set.run('appearance', '{"theme":"mellow","density":"compacta"}', AT)
  db.prepare(
    `INSERT INTO ad_accounts (id, platform, name, currency, timezone, enabled, raw, updated_at)
     VALUES ('act_1', 'meta', 'Cuenta', 'EUR', 'Europe/Madrid', 1, '{}', ?)`,
  ).run(AT)
  const ad = db.prepare(
    `INSERT INTO ad_objects (id, level, account_id, name, raw, synced_at)
     VALUES (?, 'campaign', 'act_1', 'Campaña', ?, ?)`,
  )
  db.transaction(() => {
    for (let i = 0; i < metaRows; i++) ad.run(`c${i}`, randomBytes(400).toString('hex'), AT)
  })()
  db.prepare("INSERT INTO sync_rows (tbl, key, ts, dev) VALUES ('ad_objects', '[1]', 1, 'x')").run()
  db.prepare("INSERT INTO sync_rows (tbl, key, ts, dev) VALUES ('records', '[1]', 1, 'x')").run()
}

const all = (db: SqliteDb, sql: string) =>
  (db.prepare(sql).all() as { v: string }[]).map((r) => r.v)

describe('migración 0010: rediseño (D-136)', () => {
  it('quita Meta, clientes y lo demás; contactos, notas y tareas se quedan', () => {
    const db = openEncryptedDb(join(tempDir(), 'crm.db'), randomBytes(32))
    open.push(db)
    runMigrations(db, OLD)
    fillOld(db)
    expect(runMigrations(db, MIGRATIONS).applied).toContain('0010_rediseno')

    expect(all(db, 'SELECT id AS v FROM records ORDER BY id')).toEqual(['ana', 'luis', 'n1', 't1'])
    expect(all(db, 'SELECT record_id AS v FROM search_fts ORDER BY record_id')).toEqual([
      'ana',
      'luis',
      'n1',
      't1',
    ])
    expect(all(db, 'SELECT DISTINCT entity AS v FROM history ORDER BY entity')).toEqual([
      'contacto',
      'nota',
      'tarea',
    ])
    expect(all(db, 'SELECT field_id AS v FROM links')).toEqual(['f-tar-notas'])
    expect(all(db, 'SELECT key AS v FROM settings ORDER BY key')).toEqual(['appearance'])
    expect(all(db, 'SELECT tbl AS v FROM sync_rows')).toEqual(['records'])
    expect(
      all(
        db,
        "SELECT name AS v FROM sqlite_master WHERE type = 'table' AND name LIKE 'ad\\_%' ESCAPE '\\'",
      ),
    ).toEqual([])
    expect(all(db, "SELECT id AS v FROM field_defs WHERE entity IN ('cliente', 'brief')")).toEqual(
      [],
    )

    // El contacto conserva lo suyo y su cliente pasa a ser la empresa, en texto.
    const svc = new DataService(db)
    const f = (k: string) => svc.listFields('contacto').find((x) => x.key === k)
    expect(f('cliente')).toBeUndefined()
    expect(f('n')).toBeUndefined()
    expect(f('empresa')).toMatchObject({ type: 'text', label: 'Empresa' })
    expect(svc.get('ana').values).toMatchObject({
      'f-con-nombre': 'Ana',
      'f-con-email': 'ana@example.com',
      [f('empresa')!.id]: 'Acme "S.L."',
    })
    expect(svc.get('luis').values[f('empresa')!.id]).toBeUndefined()
    // Abrirla otra vez no duplica el campo.
    expect(svc.listFields('contacto').filter((x) => x.key === 'empresa')).toHaveLength(1)
    svc.dispose()
  })

  it('una bóveda nueva tiene «Empresa» en su sitio, con el mismo id que pone la migración', () => {
    const db = openEncryptedDb(join(tempDir(), 'crm.db'), randomBytes(32))
    open.push(db)
    runMigrations(db, MIGRATIONS)
    const svc = new DataService(db)
    const fields = svc.listFields('contacto')
    expect(fields.map((f) => f.key).slice(0, 3)).toEqual(['nombre', 'notas', 'empresa'])
    const sql = MIGRATIONS[REDISENO]!.sql
    expect(sql).toContain(fields.find((f) => f.key === 'empresa')!.id)
    svc.dispose()
  })

  it('hace una copia antes, devuelve el espacio al disco y no deja volver lo quitado', async () => {
    const old = new VaultService({ kdf: TEST_KDF, migrations: OLD, data: false })
    vaults.push(old)
    const { status } = await old.create(tempDir(), 'Boveda', 'contraseña de prueba')
    const path = status.path!
    fillOld(old.sqlite, 15_000)
    old.lock()
    const before = statSync(join(path, 'crm.db')).size
    expect(before).toBeGreaterThan(10_000_000)

    const vault = new VaultService({ kdf: TEST_KDF })
    vaults.push(vault)
    vault.open(path)
    await vault.unlock('contraseña de prueba')
    const [copy] = readdirSync(join(path, 'backups'))
    expect(copy).toMatch(/antes-de-migrar/)
    expect(statSync(join(path, 'backups', copy!, 'crm.db')).size).toBe(before)
    expect(
      vault.data
        .query('contacto')
        .map((r) => r.title)
        .sort(),
    ).toEqual(['Ana', 'Luis'])

    // La nube guarda la versión ligera.
    const remote = tempDir()
    const sync = new SyncService(vault, { hostname: 'pc', openBrowser: () => {} })
    sync.configureFolder(remote)
    await sync.sync()
    expect(sync.status()).toMatchObject({ phase: 'idle', error: null })
    const [snap] = readdirSync(join(remote, 'snapshots'))
    expect(statSync(join(remote, 'snapshots', snap!, 'crm.db')).size).toBeLessThan(1_000_000)
    sync.dispose()
    vault.lock()
    expect(statSync(join(path, 'crm.db')).size).toBeLessThan(1_000_000)
  })
})
