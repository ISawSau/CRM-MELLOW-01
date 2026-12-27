import type { FieldType, SelectOption } from './fields'
import type { ViewConfig, ViewKind } from './views'

/**
 * Entidades del motor: Notas, Contactos, Tareas y Biblioteca, más las colecciones del
 * usuario. Las de media buying y clientes se quitaron en la 0.21 (D-136).
 *
 * La siembra es incremental: cada entidad tiene una versión y cada campo o vista indica
 * desde qué versión existe (`since`). Al abrir una bóveda antigua se añade solo lo que
 * le falta, sin tocar lo que el usuario haya cambiado.
 */
export interface EntitySeedField {
  key: string
  label: string
  type: FieldType
  config?: Record<string, unknown>
  system?: boolean
  required?: boolean
  visible?: boolean
  /** Versión de la siembra en la que aparece el campo (1 si se omite). */
  since?: number
  /** Para relaciones inversas: el campo de relación del que es inverso. */
  inverse?: { entity: string; key: string }
}

export interface EntityDef {
  id: string
  label: string
  /** Nombre en singular para botones: «Nueva nota». */
  singular: string
  /** Género gramatical, para «Nueva nota» / «Nuevo contacto». */
  gender: 'f' | 'm'
  /** Clave del campo que hace de título. */
  titleKey: string
  /** Versión actual de la siembra de esta entidad. */
  seedVersion: number
  fields: EntitySeedField[]
  views: {
    name: string
    kind: ViewKind
    config: Partial<Record<keyof ViewConfig, unknown>>
    since?: number
  }[]
}

const opt = (id: string, label: string, color: SelectOption['color']): SelectOption => ({
  id,
  label,
  color,
})

export const ENTITIES: readonly EntityDef[] = [
  {
    id: 'nota',
    label: 'Notas',
    singular: 'nota',
    gender: 'f',
    titleKey: 'titulo',
    seedVersion: 3,
    fields: [
      { key: 'titulo', label: 'Título', type: 'text', system: true, required: true },
      { key: 'contenido', label: 'Contenido', type: 'longtext', system: true },
      {
        key: 'tipo',
        label: 'Tipo',
        type: 'select',
        config: {
          options: [
            opt('idea', 'Idea', 'melocoton'),
            opt('reunion', 'Reunión', 'azul'),
            opt('referencia', 'Referencia', 'verde'),
          ],
        },
      },
      {
        key: 'etiquetas',
        label: 'Etiquetas',
        type: 'multiselect',
        config: {
          options: [
            opt('importante', 'Importante', 'terracota'),
            opt('pendiente', 'Pendiente', 'ambar'),
          ],
        },
      },
      { key: 'fecha', label: 'Fecha', type: 'date' },
      { key: 'fijada', label: 'Fijada', type: 'checkbox' },
      {
        key: 'tareas',
        label: 'Tareas',
        type: 'relation',
        config: { target: 'tarea', multiple: true },
        inverse: { entity: 'tarea', key: 'notas' },
        since: 3,
      },
    ],
    views: [
      { name: 'Todas', kind: 'table', config: {} },
      { name: 'Por tipo', kind: 'kanban', config: { groupBy: 'tipo' } },
      { name: 'Calendario', kind: 'calendar', config: { dateField: 'fecha' } },
      { name: 'Tarjetas', kind: 'gallery', config: { cardFields: ['tipo', 'etiquetas'] } },
    ],
  },
  {
    id: 'contacto',
    label: 'Contactos',
    singular: 'contacto',
    gender: 'm',
    titleKey: 'nombre',
    seedVersion: 2,
    fields: [
      { key: 'nombre', label: 'Nombre', type: 'text', system: true, required: true },
      { key: 'notas', label: 'Notas', type: 'longtext', system: true },
      // Antes, la relación con el cliente (D-136): la migración puso aquí su nombre.
      { key: 'empresa', label: 'Empresa', type: 'text', since: 2 },
      { key: 'cargo', label: 'Cargo', type: 'text' },
      { key: 'email', label: 'Email', type: 'email' },
      { key: 'telefono', label: 'Teléfono', type: 'phone' },
      { key: 'linkedin', label: 'LinkedIn', type: 'url' },
      { key: 'principal', label: 'Contacto principal', type: 'checkbox' },
    ],
    views: [
      { name: 'Todos', kind: 'table', config: {} },
      {
        name: 'Tarjetas',
        kind: 'gallery',
        config: { cardFields: ['empresa', 'cargo', 'email'] },
      },
    ],
  },
  {
    id: 'tarea',
    label: 'Tareas',
    singular: 'tarea',
    gender: 'f',
    titleKey: 'titulo',
    seedVersion: 2,
    fields: [
      { key: 'titulo', label: 'Título', type: 'text', system: true, required: true },
      { key: 'descripcion', label: 'Descripción', type: 'longtext', system: true },
      {
        key: 'estado',
        label: 'Estado',
        type: 'select',
        config: {
          pipeline: true,
          options: [
            opt('pendiente', 'Pendiente', 'gris'),
            opt('en-curso', 'En curso', 'azul'),
            opt('revision', 'En revisión', 'ambar'),
            { ...opt('hecha', 'Hecha', 'verde'), done: true },
          ],
        },
      },
      { key: 'fecha_limite', label: 'Fecha límite', type: 'date' },
      {
        key: 'prioridad',
        label: 'Prioridad',
        type: 'select',
        config: {
          options: [
            opt('baja', 'Baja', 'gris'),
            opt('media', 'Media', 'azul'),
            opt('alta', 'Alta', 'ambar'),
            opt('urgente', 'Urgente', 'terracota'),
          ],
        },
      },
      { key: 'checklist', label: 'Checklist', type: 'checklist' },
      {
        key: 'etiquetas',
        label: 'Etiquetas',
        type: 'multiselect',
        config: {
          options: [
            opt('personal', 'Personal', 'lila'),
            opt('negocio', 'Negocio', 'azul'),
            opt('admin', 'Administración', 'gris'),
          ],
        },
      },
      { key: 'estimacion', label: 'Estimación (h)', type: 'number', config: { decimals: 1 } },
      { key: 'repeticion', label: 'Repetición', type: 'recurrence' },
      {
        key: 'notas',
        label: 'Notas',
        type: 'relation',
        config: { target: 'nota', multiple: true },
        visible: false,
      },
      { key: 'adjuntos', label: 'Adjuntos', type: 'files', since: 2 },
    ],
    views: [
      {
        name: 'Tablero',
        kind: 'kanban',
        config: { groupBy: 'estado', cardFields: ['fecha_limite', 'prioridad'] },
      },
      {
        name: 'Hoy',
        kind: 'list',
        config: {
          filters: [
            { fieldId: 'fecha_limite', op: 'today', value: null },
            { fieldId: 'estado', op: 'none_of', value: ['hecha'] },
          ],
          cardFields: ['prioridad', 'checklist'],
        },
      },
      {
        name: 'Atrasadas',
        kind: 'list',
        config: {
          filters: [
            { fieldId: 'fecha_limite', op: 'before_today', value: null },
            { fieldId: 'estado', op: 'none_of', value: ['hecha'] },
          ],
          sorts: [{ fieldId: 'fecha_limite', dir: 'asc' }],
          cardFields: ['fecha_limite', 'prioridad'],
        },
      },
      {
        name: 'Todas',
        kind: 'table',
        config: { sorts: [{ fieldId: 'fecha_limite', dir: 'asc' }] },
      },
      { name: 'Calendario', kind: 'calendar', config: { dateField: 'fecha_limite' } },
    ],
  },
  {
    // Biblioteca (fase 15, D-123): libros en PDF y ebook para leer en la app. La posición
    // y los ratos de lectura van aparte (books-service); aquí, la ficha del libro.
    id: 'libro',
    label: 'Biblioteca',
    singular: 'libro',
    gender: 'm',
    titleKey: 'titulo',
    seedVersion: 2,
    fields: [
      { key: 'titulo', label: 'Título', type: 'text', system: true, required: true },
      { key: 'autor', label: 'Autor', type: 'text', system: true },
      {
        key: 'estado',
        label: 'Estado',
        type: 'select',
        system: true,
        config: {
          options: [
            opt('por-leer', 'Por leer', 'gris'),
            opt('leyendo', 'Leyendo', 'azul'),
            opt('leido', 'Leído', 'verde'),
            opt('abandonado', 'Abandonado', 'terracota'),
          ],
        },
      },
      { key: 'archivo', label: 'Archivo', type: 'files', system: true },
      { key: 'valoracion', label: 'Valoración', type: 'rating', config: { max: 5 } },
      { key: 'etiquetas', label: 'Etiquetas', type: 'multiselect', config: { options: [] } },
      { key: 'empezado', label: 'Empezado', type: 'date', system: true },
      { key: 'terminado', label: 'Terminado', type: 'date', system: true },
      { key: 'paginas', label: 'Páginas', type: 'number', system: true, config: { decimals: 0 } },
      { key: 'notas', label: 'Notas', type: 'longtext' },
      { key: 'serie', label: 'Serie', type: 'text', since: 2 },
      {
        key: 'numero',
        label: 'Nº en la serie',
        type: 'number',
        config: { decimals: 1 },
        since: 2,
      },
    ],
    views: [
      { name: 'Estantería', kind: 'gallery', config: { cardFields: ['autor', 'estado'] } },
      {
        name: 'Todos',
        kind: 'table',
        config: { sorts: [{ fieldId: 'updatedAt', dir: 'desc' }] },
      },
      {
        name: 'Por estado',
        kind: 'kanban',
        config: { groupBy: 'estado', cardFields: ['autor', 'valoracion'] },
      },
    ],
  },
]

/** Entidades retiradas (D-136): lo que aún mande un equipo sin actualizar no entra. */
export const RETIRED_ENTITIES: ReadonlySet<string> = new Set([
  'cliente',
  'brief',
  'creatividad',
  'factura',
  'gasto',
  'hora',
  'documento',
  'prueba',
])

export function findEntity(id: string): EntityDef | undefined {
  return ENTITIES.find((e) => e.id === id)
}
