import { z } from 'zod'

/** Inicio (SPEC §7.1): qué tarjetas se ven y en qué orden. */
export const HOME_CARDS = ['semana', 'lectura', 'noticias', 'tareas', 'finanzas', 'notas'] as const
export type HomeCard = (typeof HOME_CARDS)[number]
export const HOME_CARD_LABELS: Record<HomeCard, string> = {
  semana: 'Tu semana (domingos y lunes)',
  lectura: 'Lectura (el libro que estás leyendo y tu racha)',
  noticias: 'Lo más importante de las noticias de hoy',
  tareas: 'Tareas de hoy y atrasadas',
  finanzas: 'Cómo va el mes',
  notas: 'Notas recientes y fijadas',
}

export const homeLayoutSchema = z.object({
  cards: z
    .array(z.enum(HOME_CARDS))
    .max(HOME_CARDS.length)
    .refine((c) => new Set(c).size === c.length, {
      message: 'Hay elementos repetidos en Inicio.',
    }),
})
export type HomeLayout = z.infer<typeof homeLayoutSchema>

export const DEFAULT_HOME_LAYOUT: HomeLayout = { cards: [...HOME_CARDS] }
