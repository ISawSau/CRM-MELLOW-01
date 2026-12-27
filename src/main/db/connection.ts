import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { AppError } from '@shared/errors'
import * as schema from './schema'

export type SqliteDb = Database.Database
export type Db = BetterSQLite3Database<typeof schema>

/**
 * Cifrado compatible con SQLCipher 4 (AES-256-CBC + HMAC-SHA512 por página).
 * Se usa la clave en bruto (hex) derivada de la clave maestra; SQLCipher no aplica
 * su propio PBKDF2 porque la derivación ya la hace Argon2id.
 */
function applyKey(db: SqliteDb, key: Buffer, pragma: 'key' | 'rekey'): void {
  if (key.length !== 32) throw new Error('La clave de la base de datos debe tener 32 bytes')
  if (pragma === 'key') {
    db.pragma(`cipher='sqlcipher'`)
    db.pragma('legacy=4')
  }
  db.pragma(`${pragma}="x'${key.toString('hex')}'"`)
}

/** Módulo nativo cargado a mano (Android, D-101); en escritorio, el de node_modules. */
let nativeBinding: object | null = null

/**
 * Android: el módulo nativo de SQLite viene entre las librerías de la app (la única carpeta
 * desde la que el sistema deja cargar código nativo), con nombre de librería (`lib….so`).
 */
export function useNativeSqlite(path: string): void {
  const m = { exports: {} }
  process.dlopen(m, path)
  nativeBinding = m.exports
}

/** Versión de SQLite (autoprueba del móvil: el módulo nativo carga y funciona). */
export function sqliteVersion(): string {
  const db = nativeBinding
    ? new Database(':memory:', { nativeBinding } as unknown as Database.Options)
    : new Database(':memory:')
  try {
    return (db.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v
  } finally {
    db.close()
  }
}

/**
 * Abre (o crea) la base de datos cifrada. Lanza WRONG_PASSWORD si la clave no
 * descifra el archivo.
 */
export function openEncryptedDb(path: string, key: Buffer): SqliteDb {
  const db = nativeBinding
    ? new Database(path, { nativeBinding } as unknown as Database.Options)
    : new Database(path)
  try {
    applyKey(db, key, 'key')
    // Primera lectura real: aquí falla con SQLITE_NOTADB si la clave no es la correcta.
    db.prepare('SELECT count(*) FROM sqlite_master').get()
  } catch (e) {
    db.close()
    if ((e as { code?: string }).code === 'SQLITE_NOTADB') throw new AppError('WRONG_PASSWORD')
    throw e
  }
  db.pragma('journal_mode = WAL')
  // FULL: cada transacción confirmada sobrevive a un corte de luz. Para un solo
  // usuario el coste en rendimiento es irrelevante y los datos importan más.
  db.pragma('synchronous = FULL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  return db
}

export function toDrizzle(db: SqliteDb): Db {
  return drizzle(db, { schema })
}

/** Vuelca el WAL al archivo principal para que crm.db quede consistente por sí solo. */
export function checkpoint(db: SqliteDb): void {
  db.pragma('wal_checkpoint(TRUNCATE)')
}

/** Páginas libres a partir de las que compensa compactar (4 KB cada una: unos 8 MB). */
const COMPACT_FREE_PAGES = 2000

/**
 * Tras una migración que borra mucho, devuelve al disco el hueco que queda: SQLite lo guarda
 * para reutilizarlo y el archivo no encoge solo. Solo si es más de la cuarta parte.
 */
export function compactIfWorth(db: SqliteDb): boolean {
  const pages = db.pragma('page_count', { simple: true }) as number
  const free = db.pragma('freelist_count', { simple: true }) as number
  if (free < COMPACT_FREE_PAGES || free < pages / 4) return false
  db.exec('VACUUM')
  checkpoint(db)
  return true
}

/** Cierra dejando un único archivo, sin -wal ni -shm (SPEC §3). */
export function closeDb(db: SqliteDb): void {
  if (!db.open) return
  checkpoint(db)
  db.close()
}

/**
 * Re-cifra toda la base de datos con una clave nueva. El SQLite del móvil (3.49) no lo hace
 * en modo WAL (D-127): se pasa un momento al modo normal y se vuelve al WAL al terminar.
 */
export function rekeyDb(db: SqliteDb, newKey: Buffer): void {
  checkpoint(db)
  db.pragma('journal_mode = DELETE')
  try {
    applyKey(db, newKey, 'rekey')
    db.prepare('SELECT count(*) FROM sqlite_master').get()
  } finally {
    db.pragma('journal_mode = WAL')
  }
}
