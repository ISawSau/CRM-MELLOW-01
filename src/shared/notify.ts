import { z } from 'zod'

/** Avisos del sistema (D-107): solo recuentos, nunca nombres ni importes. */
export const notifySettingsSchema = z.object({
  /** Una vez al día: tareas para hoy o atrasadas. */
  tasks: z.boolean().default(true),
})
export type NotifySettings = z.infer<typeof notifySettingsSchema>
