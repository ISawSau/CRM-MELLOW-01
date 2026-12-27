import { todayIn } from '@shared/data/dates'
import { t, tn } from '@shared/i18n'
import type { Platform } from './platform'
import type { VaultService } from './vault/vault-service'

const APP = 'Mellow Reader'
const TASKS_EVERY_MS = 30 * 60_000

/**
 * Avisos del sistema (fase 14, D-107) mientras la app está abierta y la bóveda
 * desbloqueada. Solo recuentos, nunca nombres ni importes: el sistema
 * guarda los avisos fuera de la bóveda.
 */
export class Notifier {
  private timer: ReturnType<typeof setInterval> | null = null
  /** Día en que ya se avisó de las tareas (en memoria: como mucho una vez al día y sesión). */
  private tasksDay: string | null = null
  private monthDay: string | null = null

  constructor(
    private readonly vault: VaultService,
    private readonly platform: Platform,
    /** Mes por repasar en Finanzas (D-138), o null. */
    private readonly pendingMonth: () => string | null = () => null,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private unlocked(): boolean {
    return this.vault.status().state === 'unlocked'
  }

  /** Tareas para hoy o atrasadas: una vez al día. */
  checkTasks(): void {
    if (!this.unlocked() || !this.vault.data.getNotifySettings().tasks) return
    const today = todayIn(this.vault.data.getProfile().timeZone, this.now())
    if (this.tasksDay === today) return
    const n = this.vault.data.dueTaskCount()
    this.tasksDay = today
    if (n > 0)
      this.platform.notify(
        APP,
        tn(n, 'Tienes {n} tarea para hoy o atrasada.', 'Tienes {n} tareas para hoy o atrasadas.'),
      )
  }

  /** Repasar las cuentas del mes que ha acabado: una vez al día hasta que se haga. */
  checkMonth(): void {
    if (!this.unlocked()) return
    const today = todayIn(this.vault.data.getProfile().timeZone, this.now())
    if (this.monthDay === today || !this.pendingMonth()) return
    this.monthDay = today
    this.platform.notify(APP, t('Toca apuntar lo ingresado y lo gastado el mes pasado.'))
  }

  check(): void {
    this.checkTasks()
    this.checkMonth()
  }

  start(): void {
    this.stop()
    this.timer = setInterval(() => {
      try {
        this.check()
      } catch {
        // Un aviso nunca debe romper la app.
      }
    }, TASKS_EVERY_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}
