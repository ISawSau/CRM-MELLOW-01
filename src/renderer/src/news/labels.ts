import type { NewsLevel, NewsScope, NewsSection, NewsTopic, NewsType } from '@shared/news'

export const LEVEL_LABELS: Record<NewsLevel, string> = {
  peligro: 'Peligro',
  atencion: 'Atención',
  favorable: 'Buena señal',
  neutral: 'Informativa',
}
export const TOPIC_LABELS: Record<NewsTopic, string> = {
  metales: 'Oro y plata',
  tipos: 'Tipos e inflación',
  estado: 'Deuda e impuestos',
  bolsa: 'Bolsa',
  materias: 'Materias primas',
}
export const SECTION_LABELS: Record<NewsSection, string> = {
  economia: 'Economía',
  politica: 'Política',
  austriaca: 'Escuela austriaca',
}
export const SCOPE_LABELS: Record<NewsScope, string> = {
  catalunya: 'Cataluña',
  espana: 'España',
  ue: 'Europa',
  mundo: 'Mundo',
}
export const TYPE_LABELS: Record<NewsType, string> = {
  charla: 'Charla',
  libro: 'Libro',
  video: 'Vídeo',
  articulo: 'Artículo',
}
export const LANG_LABELS = { es: null, en: 'en inglés', ca: 'en catalán' } as const
