import type { IpcEvent, IpcEvents } from '@shared/ipc'
import { AutoLock } from './auto-lock'
import type { ConfigStore } from './config'
import { GoogleLogins } from './sync/google-auth'
import { createHandlers } from './ipc/handlers'
import type { IpcHandlers } from './ipc/run'
import { Notifier } from './notifier'
import { UpdateService, type UpdateTarget } from './updates'
import type { Platform } from './platform'
import { SyncService } from './sync/sync-service'
import { isVaultFolder } from './vault/vault-file'
import { VaultService } from './vault/vault-service'
import { DictionaryService } from './dictionary-service'
import { WeekService } from './week-service'
import { MarketService } from './markets/market-service'
import { NewsService } from './news/news-service'
import { FinanceService } from './finance/finance-service'
import { BooksService } from './books/books-service'

export interface BackendOptions {
  platform: Platform
  config: ConfigStore
  hostname: string
  /** Envía un evento a la interfaz. */
  emit: <E extends IpcEvent>(event: E, payload: IpcEvents[E]) => void
  /** Servidores falsos: solo en desarrollo y tests. null: no se sale a la red. */
  testUrls?: {
    google?: string | undefined
    ecb?: string | null | undefined
    news?: string | null | undefined
    markets?: string | null | undefined
    dictionary?: string | null | undefined
  }
  /**
   * API de la última versión de GitHub (D-114). Sin indicar, la oficial; null la
   * desactiva (desarrollo y tests, para no salir a internet).
   */
  releasesUrl?: string | null
  /** Cómo se actualiza esta instalación desde la app (D-120); sin él, solo se avisa. */
  updateTarget?: UpdateTarget | null
  /** Móvil: hasta qué tamaño se bajan solos los archivos de la nube (D-101). */
  maxAutoDownloadBytes?: number
  /** ¿Sube este equipo instantáneas (la base de datos entera)? El móvil no (D-133). */
  compact?: boolean
  /** Dirección del marco aislado que pinta los ebooks (D-123). */
  readerUrl: () => string
}

export interface Backend {
  vault: VaultService
  sync: SyncService
  autoLock: AutoLock
  handlers: IpcHandlers
  /** Sube lo pendiente y bloquea (bloqueo manual y por inactividad). */
  lockWithSync: () => Promise<void>
  /** Bloquea ya, sin subir (suspensión del equipo, pantalla apagada). */
  lockNow: () => void
  /** Abre la última bóveda usada, si sigue ahí. */
  openLastVault: () => void
}

/**
 * Monta los servicios del motor y sus canales. Lo comparten la app de escritorio
 * (src/main/index.ts) y la de Android (src/mobile/main.ts, D-101).
 */
export function createBackend(o: BackendOptions): Backend {
  const { platform, config, emit } = o
  const urls = o.testUrls ?? {}
  // Google falso de los tests: tokens y Drive. La página de inicio de sesión sigue siendo la
  // de Google (solo se abre https); el «navegador» de los tests la traduce al falso.
  const google = urls.google
    ? {
        connect: { tokenUrl: `${urls.google}/token` },
        driveUrls: { api: `${urls.google}/drive/v3`, upload: `${urls.google}/upload/drive/v3` },
      }
    : {}
  const logins = new GoogleLogins({
    ...(platform.keepRunning ? { hold: (text: string) => platform.keepRunning!(text) } : {}),
    returnUrl: platform.returnToAppUrl ?? null,
    onChange: (status) => emit('google:changed', status),
  })
  const vault: VaultService = new VaultService({
    onChange: (status) => {
      emit('vault:changed', status)
      if (status.state === 'unlocked') {
        notifier.start()
        updates.start()
        // Un poco después de abrir, cuando la interfaz ya está a la vista.
        setTimeout(() => {
          try {
            notifier.check()
          } catch {
            // Un aviso nunca debe romper la app.
          }
          void notifier.checkNews().catch(() => {})
        }, 5_000).unref?.()
      } else {
        notifier.stop()
        updates.stop()
      }
    },
    data: { onChange: (change) => emit('data:changed', change) },
  })
  const books = new BooksService(vault, { onChange: () => emit('books:changed', null) })
  const news = new NewsService(vault, {
    onChange: () => emit('news:changed', null),
    baseUrl: urls.news !== undefined ? urls.news : platform.isPackaged() ? undefined : null,
  })
  const markets = new MarketService(vault, {
    onChange: () => {
      emit('markets:changed', null)
      // La inflación con la que se mide el ahorro.
      emit('finance:changed', null)
    },
    baseUrl: urls.markets !== undefined ? urls.markets : platform.isPackaged() ? undefined : null,
  })
  const finance = new FinanceService(vault, {
    priceIndex: (area) => markets.priceIndex(area),
    onChange: () => emit('finance:changed', null),
    ecbUrl: urls.ecb !== undefined ? urls.ecb : platform.isPackaged() ? undefined : null,
  })
  const dictionary = new DictionaryService(
    urls.dictionary !== undefined ? urls.dictionary : platform.isPackaged() ? undefined : null,
  )
  const week = new WeekService(vault, books, finance, news)
  const sync = new SyncService(vault, {
    hostname: o.hostname,
    ...(o.maxAutoDownloadBytes ? { maxAutoDownloadBytes: o.maxAutoDownloadBytes } : {}),
    ...(o.compact === false ? { compact: false } : {}),
    // Un cambio aquí se sube a los pocos segundos; lo que llega de otro equipo se enseña.
    onLocalChange: () => sync.notifyLocalChange(),
    onApplied: () => {
      emit('data:changed', { entity: null, undo: vault.data.undoState() })
      emit('books:changed', null)
      emit('finance:changed', null)
      emit('news:changed', null)
      emit('markets:changed', null)
    },
    // Los libros se bajan siempre, aunque pasen del límite: son para leerlos en el móvil.
    alwaysDownload: () => books.bookFileIds(),
    // Con datos móviles solo viajan los cambios (D-131).
    ...(platform.isMetered ? { metered: () => platform.isMetered!() } : {}),
    openBrowser: (url) => platform.openExternal(url),
    logins,
    ...google,
    // Mientras sincroniza: en Android, servicio en primer plano y pantalla encendida (D-124).
    hold: (text) => {
      const running = platform.keepRunning?.(text)
      const awake = platform.keepAwake?.()
      return () => {
        running?.()
        awake?.()
      }
    },
    onChange: (status) => emit('sync:changed', status),
  })
  const notifier: Notifier = new Notifier(
    vault,
    platform,
    () => finance.pending(),
    undefined,
    () => news.watch(),
    (date) => news.talksOn(date),
    () => finance.renewals(),
    () => week.ready(),
  )
  const updates: UpdateService = new UpdateService(vault, {
    current: () => platform.version(),
    onChange: () => emit('updates:changed', null),
    ...(o.releasesUrl !== undefined ? { url: o.releasesUrl } : {}),
    ...(o.updateTarget ? { target: o.updateTarget } : {}),
  })
  const lockWithSync = async () => {
    autoLock.stop()
    try {
      await sync.beforeClose()
    } finally {
      sync.dispose()
      vault.lock()
    }
  }
  const autoLock = new AutoLock(vault, Date.now, () => void lockWithSync())
  const lockNow = () => {
    autoLock.stop()
    sync.dispose()
    vault.lock()
  }
  const openLastVault = () => {
    const last = config.get().lastVaultPath
    if (!last || !isVaultFolder(last)) return
    try {
      vault.open(last)
    } catch {
      // Bóveda movida o dañada: se muestra la pantalla de bienvenida.
    }
  }
  const handlers = createHandlers({
    vault,
    config,
    autoLock,
    sync,
    updates,
    books,
    finance,
    news,
    markets,
    week,
    dictionary,
    readerUrl: o.readerUrl,
    lockWithSync,
    platform,
    logins,
    google,
    emit,
  })
  return {
    vault,
    sync,
    autoLock,
    handlers,
    lockWithSync,
    lockNow,
    openLastVault,
  }
}
