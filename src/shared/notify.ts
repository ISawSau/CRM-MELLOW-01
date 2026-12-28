import { z } from 'zod'

/** Avisos del sistema (D-107): nada del usuario, solo recuentos y titulares públicos. */
export const notifySettingsSchema = z.object({
  /** Una vez al día: tareas para hoy o atrasadas. */
  tasks: z.boolean().default(true),
  /** Cuando sale una noticia marcada como peligro (D-141). */
  news: z.boolean().default(true),
  /** El domingo por la tarde: el resumen de la semana (D-149). */
  week: z.boolean().default(true),
})
export type NotifySettings = z.infer<typeof notifySettingsSchema>
