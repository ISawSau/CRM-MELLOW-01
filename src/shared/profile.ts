import { z } from 'zod'
import { DEFAULT_TIME_ZONE } from './format'

/** Perfil del usuario (SPEC §7.1): nombre, foto, moneda y zona horaria. */

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('es-ES', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** Foto pequeña (la app la reduce a 256 px antes de guardarla). */
const MAX_PHOTO_CHARS = 400_000

export const profileSchema = z.object({
  name: z.string().trim().max(120).default(''),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default('EUR'),
  timeZone: z
    .string()
    .max(64)
    .refine(isTimeZone, 'Zona horaria no válida')
    .default(DEFAULT_TIME_ZONE),
  photo: z
    .string()
    .max(MAX_PHOTO_CHARS)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Imagen no válida')
    .nullable()
    .default(null),
})
export type Profile = z.infer<typeof profileSchema>

export const DEFAULT_PROFILE: Profile = profileSchema.parse({})

/** Monedas que se ofrecen en los selectores . */
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'MXN', 'ARS', 'COP', 'CLP', 'PEN', 'BRL']
