import './boot'
import './intl'
import { trace } from './trace'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { setLocale, t, tn } from '@shared/i18n'
import type { VaultStatus } from '@shared/ipc'
import { AwayLock } from '../main/away-lock'
import { createBackend } from '../main/backend'
import { ConfigStore } from '../main/config'
import { useNativeSqlite } from '../main/db/connection'
import { androidPlatform, androidUpdateTarget } from './android-platform'
import { runBackgroundProbe } from './background-probe'
import { runMobileSelfTest } from './self-test'
import { startMobileServer, type MobileServer } from './server'

/**
 * Arranque del motor en Android (D-101): lo lanza el lado nativo con nodejs-mobile.
 *   main.js --port <n> --token <secreto> --data <carpeta> --cache <carpeta> --native <carpeta>
 *           --version <x.y.z>
 * `--autoprueba` (CI) comprueba el motor antes de arrancar.
 * `--native` es la carpeta de librerías nativas de la app (ahí está SQLite compilado para Android).
 * Todo lo que guarda va dentro de `--data` (bóvedas y la configuración mínima).
 */
/** Compilación para los tests de interfaz del PC (vite.mobile.config.ts). */
declare const __CRM_MOBILE_TEST__: boolean

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`)
  const v = i >= 0 ? process.argv[i + 1] : undefined
  if (!v) throw new Error(`Falta --${name}`)
  return v
}

async function main(): Promise<void> {
  // Sin --native (tests de interfaz en el PC) se usa el SQLite de node_modules.
  trace('módulos cargados')
  if (process.argv.includes('--native')) {
    useNativeSqlite(join(arg('native'), 'libbetter_sqlite3.so'))
    trace('SQLite cargado')
  }
  const selfTest = process.argv.includes('--autoprueba')
  if (selfTest) await runMobileSelfTest(arg('cache'), (line) => trace(`autoprueba: ${line}`))
  const data = arg('data')
  const config = new ConfigStore(join(data, 'config'))
  setLocale(config.get().locale)
  let server: MobileServer | null = null
  /** La app está a la vista (avisos nativos de primer y segundo plano, D-125). */
  let foreground = true
  const platform = androidPlatform({
    version: arg('version'),
    vaultsDir: join(data, 'bovedas'),
    cacheDir: arg('cache'),
    native: (request) => server?.native(request) ?? Promise.resolve(null),
  })
  // Al salir de la app o apagar la pantalla no se bloquea enseguida (D-130).
  const away = new AwayLock({
    minutes: () => backend.vault.status().awayMinutes ?? 0,
    unlocked: () => backend.vault.status().state === 'unlocked',
    lock: () => void backend.lockWithSync(),
    // Mientras está fuera manda este plazo, no el de inactividad.
    onAway: (isAway) => (isAway ? backend.autoLock.stop() : backend.autoLock.start()),
  })
  // Lo que el lado nativo necesita saber para tener la app viva tras salir (D-130).
  let guard = ''
  const tellGuard = (s: VaultStatus) => {
    const minutes = s.state === 'unlocked' ? (s.awayMinutes ?? 0) : 0
    const text =
      minutes > 0
        ? tn(
            minutes,
            'Sigue desbloqueada {n} minuto después de salir',
            'Sigue desbloqueada {n} minutos después de salir',
          )
        : ''
    const key = `${minutes}|${text}`
    if (key === guard) return
    guard = key
    void server?.native({ kind: 'guard', minutes, text, lock: t('Bloquear') })
  }
  const backend = createBackend({
    platform,
    config,
    hostname: `Android (${hostname()})`,
    emit: (event, payload) => {
      if (event === 'vault:changed') {
        const s = payload as VaultStatus
        if (s.state !== 'unlocked') away.reset()
        tellGuard(s)
      }
      server?.emit(event, payload)
    },
    // Fotos y documentos sí; los vídeos grandes se quedan en la nube (se ven sus miniaturas).
    maxAutoDownloadBytes: 25 * 1024 * 1024,
    // Las instantáneas (la base de datos entera) solo desde el ordenador (D-133).
    compact: false,
    readerUrl: () => server?.readerUrl ?? '',
    updateTarget: androidUpdateTarget({
      cacheDir: arg('cache'),
      native: (request) => server?.native(request) ?? Promise.resolve(null),
    }),
    // Los tests del PC no salen a GitHub (solo a su servidor falso, si lo dan).
    ...(__CRM_MOBILE_TEST__ ? { releasesUrl: process.env['CRM_TEST_RELEASES_URL'] ?? null } : {}),
    // Servidor falso de Google: solo en la compilación para los tests del PC.
    ...(__CRM_MOBILE_TEST__
      ? {
          testUrls: {
            google: process.env['CRM_TEST_GOOGLE_URL'],
            ecb: process.env['CRM_TEST_ECB_URL'] ?? null,
            news: process.env['CRM_TEST_NEWS_URL'] ?? null,
            markets: process.env['CRM_TEST_MARKETS_URL'] ?? null,
            dictionary: process.env['CRM_TEST_DICT_URL'] ?? null,
          },
        }
      : {}),
  })
  backend.openLastVault()
  server = await startMobileServer({
    handlers: backend.handlers,
    getData: () => {
      try {
        return backend.vault.data
      } catch {
        return null
      }
    },
    // Con datos móviles los archivos esperan: el que se abre se baja en ese momento (D-131).
    fetchMissing: (id) => backend.sync.fetchFile(id),
    staticDir: join(__dirname, '..', 'www'),
    token: arg('token'),
    port: Number(arg('port')),
    onNative: (what) => {
      if (what === 'foreground' || what === 'background') foreground = what === 'foreground'
      // De vuelta (o la actividad se ha vuelto a crear): el lado nativo vuelve a saber el plazo.
      if (what === 'foreground') {
        guard = ''
        tellGuard(backend.vault.status())
      }
      if (what === 'lockNow') {
        // Botón «Bloquear» del aviso de Android: se bloquea ya.
        if (backend.vault.status().state === 'unlocked') void backend.lockWithSync()
        return
      }
      if (backend.vault.status().state !== 'unlocked') return
      if (what === 'lock') {
        // Pantalla apagada: sube lo pendiente y empieza el plazo (o bloquea, si es 0).
        if (backend.sync.status().kind && backend.sync.status().pending)
          void backend.sync.sync('background').catch(() => {})
        away.leave()
      } else if (what === 'foreground') {
        if (away.back()) return
        // De vuelta: lo nuevo de los demás equipos, enseguida y sin que se note (D-125).
        backend.sync.setActive(true)
        if (backend.sync.status().kind) void backend.sync.sync('auto').catch(() => {})
      } else {
        // A segundo plano: sube lo pendiente (el servicio en primer plano lo mantiene vivo).
        backend.sync.setActive(false)
        if (backend.sync.status().kind && backend.sync.status().pending)
          void backend.sync.sync('background').catch(() => {})
        away.leave()
      }
    },
  })
  trace(`motor listo en 127.0.0.1:${server.port}`)
  // CI: qué pasa con la app en segundo plano mientras se inicia sesión en Google (D-118).
  if (selfTest) {
    const s = server
    void runBackgroundProbe({
      platform,
      nativeReady: () => s.nativeConnected(),
      foreground: () => foreground,
      log: trace,
    })
  }
}

// Si falla, se deja escrito y el proceso sigue vivo: en Android salir de Node cierra la app
// entera (y la deja colgada). La interfaz se queda en «Abriendo…» y el registro dice por qué.
main().catch((e: unknown) => {
  trace(
    `no se ha podido arrancar el motor: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`,
  )
})
