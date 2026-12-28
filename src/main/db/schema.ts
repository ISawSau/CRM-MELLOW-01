import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

/**
 * Esquema de la base de datos (Drizzle). Las migraciones SQL se generan con
 * `npm run db:generate` a partir de este archivo y se guardan en `drizzle/`.
 */

/** Ajustes de la app que viven dentro de la bóveda (valor en JSON). */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
  updatedAt: text('updated_at').notNull(),
})

// --- Motor de datos (fase 1, SPEC §6) ------------------------------------------
//
// Todas las entidades (notas, contactos, tareas, libros y colecciones) comparten la tabla
// `records`. Los valores de los campos van en la columna JSON `data`, con el id del
// campo como clave (así renombrar un campo no toca los datos).

/** Registros de cualquier entidad. `deleted_at` no nulo = en la papelera. */
export const records = sqliteTable(
  'records',
  {
    id: text('id').primaryKey(),
    entity: text('entity').notNull(),
    data: text('data', { mode: 'json' }).notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    index('records_entity_idx').on(t.entity, t.deletedAt),
    index('records_updated_idx').on(t.updatedAt),
  ],
)

/** Definición de los campos de cada entidad (de sistema y personalizados). */
export const fieldDefs = sqliteTable(
  'field_defs',
  {
    id: text('id').primaryKey(),
    entity: text('entity').notNull(),
    /** Nombre corto para las fórmulas (a-z, 0-9 y _). */
    key: text('key').notNull(),
    label: text('label').notNull(),
    type: text('type').notNull(),
    config: text('config', { mode: 'json' }).notNull(),
    position: integer('position').notNull(),
    visible: integer('visible', { mode: 'boolean' }).notNull(),
    required: integer('required', { mode: 'boolean' }).notNull(),
    system: integer('system', { mode: 'boolean' }).notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    /** Campo eliminado (restaurable): sus valores siguen en `records.data`. */
    deletedAt: text('deleted_at'),
  },
  (t) => [uniqueIndex('field_defs_entity_key_idx').on(t.entity, t.key)],
)

/** Vínculos de los campos de tipo relación: registro origen → registro destino. */
export const links = sqliteTable(
  'links',
  {
    fieldId: text('field_id').notNull(),
    fromId: text('from_id').notNull(),
    toId: text('to_id').notNull(),
    position: integer('position').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.fieldId, t.fromId, t.toId] }),
    index('links_from_idx').on(t.fromId),
    index('links_to_idx').on(t.toId),
  ],
)

/** Vistas guardadas (tabla, lista, kanban, calendario, galería). */
export const views = sqliteTable(
  'views',
  {
    id: text('id').primaryKey(),
    entity: text('entity').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    config: text('config', { mode: 'json' }).notNull(),
    position: integer('position').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('views_entity_idx').on(t.entity)],
)

/** Historial de cambios por registro. */
export const history = sqliteTable(
  'history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    recordId: text('record_id').notNull(),
    entity: text('entity').notNull(),
    at: text('at').notNull(),
    /** create | update | delete | restore */
    action: text('action').notNull(),
    /** { [fieldId]: { from, to } } */
    changes: text('changes', { mode: 'json' }).notNull(),
  },
  (t) => [index('history_record_idx').on(t.recordId, t.at)],
)

/**
 * Archivos de la bóveda (fase 4). El contenido va cifrado en `files/`; aquí solo
 * los metadatos. El id es un HMAC del contenido (deduplica sin revelar su hash).
 */
export const files = sqliteTable('files', {
  id: text('id').primaryKey(),
  size: integer('size').notNull(),
  mime: text('mime').notNull(),
  width: integer('width'),
  height: integer('height'),
  /** Duración en segundos (vídeo y audio). */
  duration: integer('duration'),
  hasThumb: integer('has_thumb').notNull().default(0),
  createdAt: text('created_at').notNull(),
})

// --- Finanzas ----------------------------------------------------------------------------

/** Tipos de cambio de referencia del BCE: unidades de `currency` por 1 EUR. */
export const fxRates = sqliteTable(
  'fx_rates',
  {
    date: text('date').notNull(),
    currency: text('currency').notNull(),
    rate: real('rate').notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.currency] })],
)

/** Ingresos, gastos y ahorro. `amount`: céntimos enteros en su moneda. */
export const movements = sqliteTable(
  'movements',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    /** ingreso | gasto | ahorro | retirada */
    type: text('type').notNull(),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull(),
    /** personal | llc */
    scope: text('scope').notNull(),
    concept: text('concept').notNull(),
    category: text('category').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('movements_date_idx').on(t.date)],
)

/**
 * Titulares de los canales RSS (D-139). No se sincroniza ni se exporta: cada equipo los baja
 * y se borran a los 60 días.
 */
export const newsItems = sqliteTable(
  'news_items',
  {
    id: text('id').primaryKey(),
    source: text('source').notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    publishedAt: text('published_at').notNull(),
    /** baja | sube | mantiene, en las decisiones de tipos */
    decision: text('decision'),
  },
  (t) => [index('news_items_date_idx').on(t.publishedAt)],
)

/** Noticias guardadas con la estrella (D-143): no caducan y sí se sincronizan. */
export const savedNews = sqliteTable('saved_news', {
  id: text('id').primaryKey(),
  source: text('source').notNull(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  publishedAt: text('published_at').notNull(),
  decision: text('decision'),
  note: text('note').notNull(),
  savedAt: text('saved_at').notNull(),
})

/** Suscripciones (D-145): lo que se paga cada cierto tiempo, con su próximo cobro. */
export const subscriptions = sqliteTable('subscriptions', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  amount: integer('amount').notNull(),
  currency: text('currency').notNull(),
  period: text('period').notNull(),
  anchor: text('anchor').notNull(),
  scope: text('scope').notNull(),
  category: text('category').notNull(),
  notifyDays: integer('notify_days'),
  active: integer('active').notNull(),
  updatedAt: text('updated_at').notNull(),
})

/** Datos públicos de mercados e inflación (D-146): cada equipo los baja, no se sincronizan. */
export const marketData = sqliteTable(
  'market_data',
  {
    series: text('series').notNull(),
    date: text('date').notNull(),
    value: real('value').notNull(),
  },
  (t) => [primaryKey({ columns: [t.series, t.date] })],
)

// --- Biblioteca (fase 15, D-123) -------------------------------------------------------

/** Por dónde va cada libro (uno por registro de la entidad `libro`). */
export const bookProgress = sqliteTable('book_progress', {
  recordId: text('record_id').primaryKey(),
  /** CFI del ebook o número de página del PDF. */
  location: text('location').notNull(),
  fraction: real('fraction').notNull(),
  page: integer('page'),
  pages: integer('pages'),
  chapter: text('chapter'),
  updatedAt: text('updated_at').notNull(),
})

/** Ratos de lectura: tiempo leyendo de verdad y páginas pasadas. */
export const readingSessions = sqliteTable(
  'reading_sessions',
  {
    id: text('id').primaryKey(),
    recordId: text('record_id').notNull(),
    /** AAAA-MM-DD en la zona horaria del perfil (día en que empezó el rato). */
    day: text('day').notNull(),
    startedAt: text('started_at').notNull(),
    endedAt: text('ended_at').notNull(),
    seconds: integer('seconds').notNull(),
    fromFraction: real('from_fraction').notNull(),
    toFraction: real('to_fraction').notNull(),
    pages: integer('pages').notNull(),
  },
  (t) => [
    index('reading_sessions_day_idx').on(t.day),
    index('reading_sessions_record_idx').on(t.recordId),
  ],
)

// --- Sincronización por cambios (D-125) -----------------------------------------------

/**
 * Filas cambiadas en este equipo que aún no se han subido. La clave es la identidad de la
 * fila (JSON); al volver a cambiarla se reemplaza y su id crece, así nunca se pierde un
 * cambio hecho mientras se subía el anterior.
 */
export const syncOutbox = sqliteTable(
  'sync_outbox',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tbl: text('tbl').notNull(),
    key: text('key').notNull(),
    /** Reloj híbrido del cambio (milisegundos, siempre creciente). */
    ts: integer('ts').notNull(),
  },
  (t) => [uniqueIndex('sync_outbox_row').on(t.tbl, t.key)],
)

/** Último cambio conocido de cada fila, de este equipo o de otro: decide quién gana. */
export const syncRows = sqliteTable(
  'sync_rows',
  {
    tbl: text('tbl').notNull(),
    key: text('key').notNull(),
    ts: integer('ts').notNull(),
    /** Equipo que lo hizo (desempata dos cambios con el mismo reloj). */
    dev: text('dev').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tbl, t.key] })],
)
