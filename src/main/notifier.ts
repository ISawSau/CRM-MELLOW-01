import { shiftDate, todayIn } from '@shared/data/dates'
import { t, tn } from '@shared/i18n'
import type { Platform } from './platform'
import type { VaultService } from './vault/vault-service'

const APP = 'Mellow Reader'
const TASKS_EVERY_MS = 30 * 60_000
const NEWS_EVERY_MS = 10 * 60_000

/**
 * Avisos del sistema (fase 14, D-107) mientras la app está abierta y la bóveda
 * desbloqueada. Nada del usuario (solo recuentos, sin nombres ni
 * importes) y titulares públicos: el sistema guarda los avisos fuera de la bóveda.
 */
export class Notifier {
  private timer: ReturnType<typeof setInterval> | null = null
  private newsTimer: ReturnType<typeof setInterval> | null = null
  /** Día en que ya se avisó de las tareas (en memoria: como mucho una vez al día y sesión). */
  private tasksDay: string | null = null
  private monthDay: string | null = null
  private talksDay: string | null = null
  /** Renovaciones ya avisadas en esta sesión. */
  private readonly renewed = new Set<string>()

  constructor(
    private readonly vault: VaultService,
    private readonly platform: Platform,
    /** Mes por repasar en Finanzas (D-138), o null. */
    private readonly pendingMonth: () => string | null = () => null,
    private readonly now: () => Date = () => new Date(),
    /** Mira las noticias y devuelve los peligros nuevos (D-141). */
    private readonly watchNews: () => Promise<string[]> = () => Promise.resolve([]),
    /** Charlas apuntadas para una fecha (D-143). */
    private readonly talksOn: (date: string) => number = () => 0,
    /** Suscripciones que se renuevan pronto (D-145). */
    private readonly renewals: () => { id: string; date: string }[] = () => [],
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

  /** El día antes de una charla apuntada desde Noticias. */
  checkTalks(): void {
    if (!this.unlocked()) return
    const today = todayIn(this.vault.data.getProfile().timeZone, this.now())
    if (this.talksDay === today) return
    this.talksDay = today
    const n = this.talksOn(shiftDate(today, 1))
    if (n > 0)
      this.platform.notify(APP, tn(n, 'Mañana tienes {n} charla.', 'Mañana tienes {n} charlas.'))
  }

  /** Suscripciones que se renuevan pronto: una vez por renovación, sin decir cuáles. */
  checkRenewals(): void {
    if (!this.unlocked()) return
    const fresh = this.renewals().filter((r) => !this.renewed.has(`${r.id}|${r.date}`))
    if (!fresh.length) return
    for (const r of fresh) this.renewed.add(`${r.id}|${r.date}`)
    this.platform.notify(
      APP,
      tn(
        fresh.length,
        '{n} suscripción se renueva pronto. Mírala en Finanzas.',
        '{n} suscripciones se renuevan pronto. Míralas en Finanzas.',
      ),
    )
  }

  /** Noticias marcadas como peligro. Sin este aviso no se mira nada en segundo plano. */
  async checkNews(): Promise<void> {
    if (!this.unlocked() || !this.vault.data.getNotifySettings().news) return
    const [first, ...more] = await this.watchNews()
    if (!first) return
    this.platform.notify(
      t('Noticias: peligro'),
      more.length ? `${first} ${tn(more.length, '(y {n} más)', '(y {n} más)')}` : first,
    )
  }

  check(): void {
    this.checkTasks()
    this.checkMonth()
    this.checkTalks()
    this.checkRenewals()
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
    this.newsTimer = setInterval(() => void this.checkNews().catch(() => {}), NEWS_EVERY_MS)
    this.newsTimer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (this.newsTimer) clearInterval(this.newsTimer)
    this.newsTimer = null
  }
}
