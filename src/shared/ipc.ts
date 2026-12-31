import { z } from 'zod'
import type { CloneStatus, GoogleLoginStatus } from './google'
import { lockAnimationSchema, type LockAnimation } from './lock-animation'
import { appearancePatchSchema, type Appearance } from './appearance'
import { customThemesSchema, type Theme } from './themes'
import { homeLayoutSchema, type HomeLayout } from './home'
import { localeSchema, type Locale } from './i18n'
import { collectionIdSchema, collectionInputSchema } from './data/collections'
import { FIELD_TYPES, idSchema, type FieldDef, type FileRef } from './data/fields'
import { profileSchema, type Profile } from './profile'
import type {
  DataChange,
  HistoryEntry,
  RecordRow,
  SearchHit,
  TrashItem,
  UndoState,
} from './data/records'
import { filterSchema, sortSchema, VIEW_KINDS, type View } from './data/views'
import { notifySettingsSchema, type NotifySettings } from './notify'
import { updateSettingsSchema, type UpdateSettings, type UpdateStatus } from './updates'
import {
  financeSettingsSchema,
  monthSchema,
  movementSchema,
  SCOPES,
  type FinanceSettings,
  type FinanceSummary,
  type MonthDetail,
  type Movement,
  subscriptionSchema,
  type ImportPreview,
  type SubscriptionList,
} from './finance'
import { onlineQuerySchema, type OnlineResult } from './dictionary'
import type { LibraryResult } from './library-search'
import type { WeekSummary } from './week'
import { marketSettingsSchema, type Markets, type MarketSettings } from './markets'
import { newsSettingsSchema, type AuthorInfo, type NewsList, type NewsSettings } from './news'
import {
  bookProgressSchema,
  readerPrefsSchema,
  readingGoalSchema,
  readingSessionSchema,
  type BookProgress,
  type ReaderPrefs,
  type ReadingGoal,
  type ReadingCuriosities,
  type ReadingStats,
} from './books'

/**
 * Contrato IPC entre la interfaz (renderer) y el proceso principal.
 *
 * Cada canal define el esquema de entrada (validado en el proceso principal con zod,
 * porque el renderer no es de confianza) y el tipo de salida. La lista de canales
 * permitidos está en `channels.ts` para que el preload no tenga que cargar zod.
 */

/** Longitud mínima de la contraseña maestra. Ver docs/DECISIONS.md. */
export const MIN_PASSWORD_LENGTH = 8

const password = z.string().min(MIN_PASSWORD_LENGTH).max(1024)
const anyPassword = z.string().min(1).max(1024)
const absolutePath = z.string().min(1).max(4096)

export const vaultNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  // eslint-disable-next-line no-control-regex -- se excluyen a propósito los caracteres de control
  .regex(/^[^\\/:*?"<>|\u0000-\u001f]+$/, 'Nombre de carpeta no válido')
  .refine((n) => n !== '.' && n !== '..', 'Nombre de carpeta no válido')

export type VaultState = 'none' | 'locked' | 'unlocked'

export interface VaultStatus {
  state: VaultState
  /** Ruta de la bóveda seleccionada (bloqueada o desbloqueada). */
  path: string | null
  /** Nombre visible (nombre de la carpeta). */
  name: string | null
  /** Minutos de inactividad antes del bloqueo automático (solo si está desbloqueada). */
  autoLockMinutes: number | null
  /** Móvil: minutos que sigue abierta tras salir de la app (D-130; solo si está desbloqueada). */
  awayMinutes: number | null
  /** Apariencia guardada en la bóveda (solo si está desbloqueada). */
  appearance: Appearance | null
  /** Temas propios del usuario (solo si está desbloqueada). */
  themes: Theme[] | null
}

export interface EntityInfo {
  id: string
  label: string
  singular: string
  gender: 'f' | 'm'
  /** Clave del campo de título. */
  titleKey: string
  /** Colección creada por el usuario (fase 12). */
  custom: boolean
  /** Letra de la barra lateral (solo colecciones). */
  letter: string | null
}

/** Valores por id de campo; el proceso principal los valida contra cada campo. */
const values = z
  .record(idSchema, z.unknown())
  .refine((v) => Object.keys(v).length <= 300, 'Demasiados campos')
/** Configuración libre: el proceso principal la valida según el tipo de campo o vista. */
const config = z.record(z.string().max(40), z.unknown())
const ids = z.array(idSchema).min(1).max(5000)
const label = z.string().max(120)
const fileId = z.string().regex(/^[a-f0-9]{64}$/)
/** Lo que se puede arrastrar a la app de una vez; lo mayor, con «Añadir archivos». */
export const MAX_UPLOAD_BYTES = 512 * 1024 * 1024

export interface FileInfo {
  id: string
  size: number
  mime: string
  width: number | null
  height: number | null
  duration: number | null
  hasThumb: boolean
}

export interface SyncStatus {
  /** Destino configurado: null si no hay sincronización. */
  kind: 'folder' | 'drive' | null
  label: string | null
  phase: 'idle' | 'syncing' | 'error' | 'conflict'
  error: string | null
  /** Conflicto pendiente: quién subió la versión de la nube y cuándo. */
  conflict: { device: string; uploadedAt: string } | null
  lastSyncAt: string | null
  /** Hay cambios de este equipo sin subir. */
  pending: boolean
  lastBackupAt: string | null
  /** Qué está haciendo ahora mismo (D-124): null si no está sincronizando. */
  progress: SyncProgress | null
  /** Con datos móviles, bajar también libros y archivos (este equipo, D-131). */
  mobileFiles: boolean
}

export interface SyncProgress {
  step: 'comprobando' | 'subiendo' | 'bajando'
  /**
   * Qué se mueve (D-133): `base`, la base de datos entera (instantánea, pasa pocas veces);
   * `archivos`, libros y archivos. Sin indicar, cambios.
   */
  what?: 'base' | 'archivos'
  /** Archivos terminados y total (en «comprobando», 0 de 0). */
  done: number
  total: number
  /** Bytes pasados y total de este paso. */
  bytes: number
  totalBytes: number
}

export interface BackupEntry {
  name: string
  date: string
  reason: string
  /** Tamaño de la base de datos (si la copia está en este equipo). */
  size: number | null
  local: boolean
  remote: boolean
}

export interface AppInfo {
  version: string
  platform: string
  hostname: string
  isPackaged: boolean
}

const readerDevice = z.enum(['escritorio', 'movil'])

const newsId = z.string().regex(/^[0-9a-f]{32}$/)

export const ipcSchemas = {
  'app:info': z.void(),
  'app:activity': z.void(),
  'app:locale': z.void(),
  'app:setLocale': z.object({ locale: localeSchema }),
  'app:lockAnimation': z.void(),
  'app:windowTransparent': z.object({ value: z.boolean() }),
  'app:setLockAnimation': z.object({ value: lockAnimationSchema }),
  'vault:status': z.void(),
  'vault:pickFolder': z.object({ purpose: z.enum(['create', 'open']) }),
  'vault:create': z.object({ parentPath: absolutePath, name: vaultNameSchema, password }),
  'vault:open': z.object({ path: absolutePath }),
  /**
   * Empieza a traer la bóveda desde Google Drive a una carpeta nueva dentro de `parentPath`
   * (D-101). Es un trabajo del motor: la interfaz sigue su estado (D-118).
   */
  'vault:cloneStart': z.object({
    parentPath: absolutePath,
    clientId: z.string().trim().min(1).max(300),
    clientSecret: z.string().trim().max(300),
  }),
  'vault:cloneStatus': z.void(),
  /** Cancela lo que esté en marcha y deja el estado en reposo. */
  'vault:cloneCancel': z.void(),
  /** Inicio de sesión con Google en curso (D-118). */
  'google:login': z.void(),
  /** Dirección a la que Google ha llevado al navegador, pegada por el usuario. */
  'google:paste': z.object({ url: z.string().trim().min(1).max(4000) }),
  'google:cancel': z.void(),
  'vault:unlock': z.object({ password: anyPassword, force: z.boolean().default(false) }),
  'vault:recover': z.object({
    recoveryKey: z.string().min(1).max(200),
    newPassword: password,
    force: z.boolean().default(false),
  }),
  'vault:lock': z.void(),
  'vault:close': z.void(),
  'vault:changePassword': z.object({ currentPassword: anyPassword, newPassword: password }),
  'vault:rotateKey': z.object({ password: anyPassword }),
  'settings:setAwayLock': z.object({ minutes: z.number().int().min(0).max(60) }),
  'settings:setAutoLock': z.object({
    minutes: z
      .number()
      .int()
      .min(1)
      .max(24 * 60),
  }),
  'settings:setAppearance': appearancePatchSchema,
  'settings:setThemes': z.object({ themes: customThemesSchema }),
  'settings:exportTheme': z.object({
    name: z.string().trim().min(1).max(60),
    json: z.string().min(2).max(200_000),
  }),
  'clipboard:writeText': z.object({ text: z.string().min(1).max(50_000) }),
  'clipboard:writeSecret': z.object({ text: z.string().min(1).max(500) }),

  // --- Motor de datos (fase 1) ---
  'data:entities': z.void(),
  'data:createCollection': collectionInputSchema,
  'data:updateCollection': collectionInputSchema.extend({ id: collectionIdSchema }),
  'data:deleteCollection': z.object({ id: collectionIdSchema }),
  'data:fields': z.object({ entity: idSchema, includeDeleted: z.boolean().default(false) }),
  'data:createField': z.object({
    entity: idSchema,
    label,
    type: z.enum(FIELD_TYPES),
    config: config.optional(),
  }),
  'data:updateField': z.object({
    id: idSchema,
    label: label.optional(),
    key: z.string().max(40).optional(),
    config: config.optional(),
    visible: z.boolean().optional(),
    required: z.boolean().optional(),
  }),
  'data:reorderFields': z.object({ entity: idSchema, ids: z.array(idSchema).max(300) }),
  'data:deleteField': z.object({ id: idSchema }),
  'data:restoreField': z.object({ id: idSchema }),
  'data:formulaProblem': z.object({
    entity: idSchema,
    expression: z.string().max(5000),
    fieldId: idSchema.optional(),
  }),
  'data:views': z.object({ entity: idSchema }),
  'data:createView': z.object({ entity: idSchema, name: label, kind: z.enum(VIEW_KINDS) }),
  'data:updateView': z.object({ id: idSchema, name: label.optional(), config: config.optional() }),
  'data:deleteView': z.object({ id: idSchema }),
  'data:query': z.object({
    entity: idSchema,
    filters: z.array(filterSchema).max(50).default([]),
    match: z.enum(['all', 'any']).default('all'),
    sorts: z.array(sortSchema).max(5).default([]),
  }),
  'data:get': z.object({ id: idSchema }),
  'data:create': z.object({
    entity: idSchema,
    values: values.default({}),
    title: z.string().max(10_000).optional(),
  }),
  'data:createInverseField': z.object({
    fieldId: idSchema,
    label,
    multiple: z.boolean().default(true),
  }),
  'files:pick': z.void(),
  'files:upload': z.object({
    name: z.string().min(1).max(255),
    data: z
      .instanceof(Uint8Array)
      .refine((d) => d.byteLength <= MAX_UPLOAD_BYTES, 'Archivo demasiado grande'),
  }),
  'files:info': z.object({ id: fileId }),
  'files:setMeta': z.object({
    id: fileId,
    width: z.number().int().min(1).max(100_000).optional(),
    height: z.number().int().min(1).max(100_000).optional(),
    duration: z.number().min(0).max(1e7).optional(),
    thumb: z
      .instanceof(Uint8Array)
      .refine((d) => d.byteLength <= 2_000_000, 'Miniatura demasiado grande')
      .optional(),
  }),
  'files:export': z.object({ id: fileId, name: z.string().min(1).max(255) }),
  'sync:status': z.void(),
  'sync:pickFolder': z.void(),
  'sync:connectDrive': z.object({
    clientId: z.string().trim().min(10).max(300),
    clientSecret: z.string().trim().max(300),
  }),
  'sync:disconnect': z.void(),
  'sync:now': z.void(),
  'sync:resolve': z.object({ keep: z.enum(['local', 'remote']) }),
  'sync:setMobileFiles': z.object({ on: z.boolean() }),
  'sync:fetchFile': z.object({ id: z.string().regex(/^[0-9a-f]{64}$/) }),
  'backups:list': z.void(),
  'backups:create': z.void(),
  'backups:restore': z.object({ name: z.string().regex(/^\d{8}-\d{6}-[a-z0-9-]{1,60}$/i) }),
  'backups:config': z.void(),
  'backups:setConfig': z.object({
    intervalDays: z.number().int().min(1).max(60),
    keepLast: z.number().int().min(1).max(100),
    keepMonthly: z.boolean(),
    cloud: z.boolean(),
  }),
  'tasks:summary': z.void(),
  'home:layout': z.void(),
  'home:setLayout': z.object({ layout: homeLayoutSchema.nullable() }),
  'notify:settings': z.void(),
  'notify:setSettings': notifySettingsSchema,
  'updates:status': z.void(),
  'updates:settings': z.void(),
  'updates:setSettings': updateSettingsSchema,
  'updates:dismiss': z.object({ version: z.string().trim().min(1).max(32) }),
  'updates:check': z.void(),
  'updates:install': z.void(),
  'profile:get': z.void(),
  'profile:set': profileSchema,
  'data:update': z.object({ id: idSchema, patch: values }),
  'data:setLinks': z.object({
    fieldId: idSchema,
    fromId: idSchema,
    toIds: z.array(idSchema).max(1000),
  }),
  'data:duplicate': z.object({ id: idSchema }),
  'data:trash': z.object({ ids }),
  'data:restore': z.object({ ids }),
  'data:purge': z.object({ ids }),
  'data:trashList': z.object({ entity: idSchema.optional() }),
  'data:setTrashDays': z.object({ days: z.number().int().min(1).max(3650) }),
  'data:history': z.object({ id: idSchema }),
  'data:search': z.object({
    text: z.string().max(200),
    limit: z.number().int().min(1).max(100).default(20),
  }),
  'data:undo': z.void(),
  'data:redo': z.void(),
  'data:undoState': z.void(),
  'data:exportCsv': z.object({ viewId: idSchema }),
  'books:readerUrl': z.void(),
  'books:progressAll': z.void(),
  'books:open': z.object({ recordId: idSchema }),
  'books:setProgress': bookProgressSchema,
  'books:finish': z.object({ recordId: idSchema }),
  'books:saveSession': readingSessionSchema,
  'books:stats': z.void(),
  'books:goal': z.void(),
  'books:setGoal': readingGoalSchema,
  'books:prefs': z.object({ device: readerDevice }),
  'books:setPrefs': z.object({ device: readerDevice, prefs: readerPrefsSchema }),
  'books:readingMode': z.object({ on: z.boolean(), volumeKeys: z.boolean().default(false) }),
  /** Android: dice una frase con la voz del sistema y contesta al acabar (D-137). */
  'books:speak': z.object({
    text: z.string().min(1).max(3000),
    lang: z.string().max(35).nullable().default(null),
    rate: z.number().min(0.5).max(2.5).default(1),
  }),
  'books:stopSpeaking': z.void(),
  'books:textStatus': z.void(),
  'books:saveText': z.object({
    fileId: z.string().regex(/^[a-f0-9]{64}$/),
    sections: z
      .array(
        z.tuple([
          z.number().int().min(0),
          z.string().max(1000).nullable(),
          z.string().max(20_000_000),
        ]),
      )
      .max(20_000),
  }),
  'books:searchAll': z.object({ query: z.string().trim().min(2).max(200) }),
  'books:curiosities': z.void(),
  'books:setCounts': z.object({ recordId: z.string().min(1).max(100), counts: z.boolean() }),
  'week:summary': z.void(),
  'dict:online': onlineQuerySchema,
  'news:list': z.void(),
  'news:refresh': z.object({ force: z.boolean() }),
  'news:setSettings': newsSettingsSchema,
  'news:save': z.object({ id: newsId, note: z.string().trim().max(2000) }),
  'news:unsave': z.object({ id: newsId }),
  'news:addTalk': z.object({
    id: newsId,
    title: z.string().trim().min(1).max(300),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  'news:author': z.object({ name: z.string().trim().min(2).max(60) }),
  'finance:summary': z.object({ scope: z.enum(SCOPES).nullable().default(null) }),
  'finance:month': z.object({
    month: monthSchema,
    scope: z.enum(SCOPES).nullable().default(null),
  }),
  'finance:save': movementSchema,
  'finance:remove': z.object({ id: movementSchema.shape.id }),
  'finance:setDone': z.object({ month: monthSchema, done: z.boolean() }),
  'finance:addFixed': z.object({ month: monthSchema }),
  'finance:settings': z.void(),
  'finance:setSettings': financeSettingsSchema,
  'finance:refreshRates': z.void(),
  'finance:exportCsv': z.void(),
  'finance:subscriptions': z.void(),
  'finance:saveSubscription': subscriptionSchema,
  'finance:removeSubscription': z.object({ id: subscriptionSchema.shape.id }),
  'finance:previewImport': z.object({
    rows: z
      .array(
        z.object({
          date: movementSchema.shape.date,
          concept: z.string().max(200),
          amount: z.number().int().min(-100_000_000_000).max(100_000_000_000),
          currency: movementSchema.shape.currency.nullable(),
        }),
      )
      .max(5000),
    scope: z.enum(SCOPES),
  }),
  'finance:importMovements': z.object({ movements: z.array(movementSchema).max(5000) }),
  'markets:list': z.void(),
  'markets:refresh': z.object({ force: z.boolean() }),
  'markets:refreshInflation': z.void(),
  'markets:setSettings': marketSettingsSchema,
  'markets:coins': z.void(),
} as const

export interface IpcOutputs {
  'app:info': AppInfo
  'app:activity': void
  'app:locale': Locale
  'app:setLocale': void
  'app:lockAnimation': LockAnimation
  /** Si la ventana ya es transparente (se decide al abrir la app). */
  'app:windowTransparent': { active: boolean }
  'app:setLockAnimation': void
  'vault:status': VaultStatus
  'vault:pickFolder': string | null
  'vault:create': { status: VaultStatus; recoveryKey: string }
  'vault:open': VaultStatus
  'vault:cloneStart': CloneStatus
  'vault:cloneStatus': CloneStatus
  'vault:cloneCancel': CloneStatus
  'google:login': GoogleLoginStatus
  'google:paste': GoogleLoginStatus
  'google:cancel': GoogleLoginStatus
  'vault:unlock': VaultStatus
  'vault:recover': VaultStatus
  'vault:lock': VaultStatus
  'vault:close': VaultStatus
  'vault:changePassword': void
  'vault:rotateKey': { recoveryKey: string }
  'settings:setAutoLock': VaultStatus
  'settings:setAwayLock': VaultStatus
  'settings:setAppearance': VaultStatus
  'settings:setThemes': VaultStatus
  'settings:exportTheme': boolean
  'clipboard:writeText': void
  'clipboard:writeSecret': void
  'data:entities': EntityInfo[]
  'data:createCollection': EntityInfo[]
  'data:updateCollection': EntityInfo[]
  'data:deleteCollection': EntityInfo[]
  'data:fields': FieldDef[]
  'data:createField': FieldDef
  'data:updateField': FieldDef
  'data:reorderFields': FieldDef[]
  'data:deleteField': void
  'data:restoreField': FieldDef
  'data:formulaProblem': string | null
  'data:views': View[]
  'data:createView': View
  'data:updateView': View
  'data:deleteView': void
  'data:query': RecordRow[]
  'data:get': RecordRow
  'data:create': RecordRow
  'data:createInverseField': FieldDef
  'files:pick': FileRef[]
  'files:upload': FileRef
  'files:info': FileInfo | null
  'files:setMeta': FileInfo
  'files:export': string | null
  'sync:status': SyncStatus
  'sync:pickFolder': SyncStatus | null
  'sync:connectDrive': SyncStatus
  'sync:disconnect': SyncStatus
  'sync:now': SyncStatus
  'sync:resolve': SyncStatus
  'sync:setMobileFiles': SyncStatus
  'sync:fetchFile': boolean
  'backups:list': BackupEntry[]
  'backups:create': string
  'backups:restore': 'reopened' | 'locked'
  'backups:config': {
    intervalDays: number
    keepLast: number
    keepMonthly: boolean
    cloud: boolean
  }
  'backups:setConfig': SyncStatus
  'tasks:summary': { today: number; overdue: number }
  'home:layout': HomeLayout
  'home:setLayout': HomeLayout
  'notify:settings': NotifySettings
  'notify:setSettings': NotifySettings
  'updates:status': UpdateStatus
  'updates:settings': UpdateSettings
  'updates:setSettings': UpdateSettings
  'updates:dismiss': UpdateStatus
  'updates:check': UpdateStatus
  'updates:install': UpdateStatus
  'profile:get': Profile
  'profile:set': Profile
  'data:update': RecordRow
  'data:setLinks': RecordRow
  'data:duplicate': RecordRow
  'data:trash': void
  'data:restore': void
  'data:purge': void
  'data:trashList': { items: TrashItem[]; days: number }
  'data:setTrashDays': { items: TrashItem[]; days: number }
  'data:history': HistoryEntry[]
  'data:search': SearchHit[]
  'data:undo': string | null
  'data:redo': string | null
  'data:undoState': UndoState
  /** Ruta donde se guardó el CSV, o null si se canceló. */
  'data:exportCsv': string | null
  /** Dirección del marco aislado que pinta los ebooks (D-123). */
  'books:readerUrl': string
  'books:progressAll': BookProgress[]
  'books:open': BookProgress | null
  'books:setProgress': BookProgress
  'books:finish': void
  'books:saveSession': void
  'books:stats': ReadingStats
  'books:goal': ReadingGoal
  'books:setGoal': ReadingGoal
  'books:prefs': ReaderPrefs
  'books:setPrefs': ReaderPrefs
  'books:readingMode': void
  /** dicha, cortada o que no hay voz (sin motor de voz instalado). */
  'books:speak': 'done' | 'stopped' | 'none'
  'books:stopSpeaking': void
  /** Libros sin preparar para buscar, y cuántos no están en este equipo. */
  'books:textStatus': { missing: { fileId: string; name: string; size: number }[]; away: number }
  'books:saveText': void
  'books:searchAll': LibraryResult[]
  'books:curiosities': ReadingCuriosities
  'books:setCounts': void
  'week:summary': WeekSummary
  'dict:online': OnlineResult
  'news:list': NewsList
  'news:refresh': void
  'news:setSettings': NewsSettings
  'news:save': void
  'news:unsave': void
  /** Id de la tarea creada. */
  'news:addTalk': string
  'news:author': AuthorInfo
  'finance:summary': FinanceSummary
  'finance:month': MonthDetail
  'finance:save': Movement
  'finance:remove': void
  'finance:setDone': void
  'finance:addFixed': number
  'finance:settings': FinanceSettings
  'finance:setSettings': FinanceSettings
  /** Ha llegado algún tipo de cambio que faltaba. */
  'finance:refreshRates': boolean
  'finance:exportCsv': string | null
  'finance:subscriptions': SubscriptionList
  'finance:saveSubscription': void
  'finance:removeSubscription': void
  'finance:previewImport': ImportPreview[]
  /** Cuántos se han guardado. */
  'finance:importMovements': number
  'markets:list': Markets
  'markets:refresh': void
  'markets:refreshInflation': boolean
  'markets:setSettings': MarketSettings
  'markets:coins': { id: string; name: string }[]
}

export type IpcChannel = keyof typeof ipcSchemas
export type IpcInput<C extends IpcChannel> = z.input<(typeof ipcSchemas)[C]>
export type IpcParsedInput<C extends IpcChannel> = z.output<(typeof ipcSchemas)[C]>
export type IpcOutput<C extends IpcChannel> = IpcOutputs[C]

/** Eventos que el proceso principal envía a la interfaz. */
export interface IpcEvents {
  'vault:changed': VaultStatus
  'data:changed': DataChange
  'sync:changed': SyncStatus
  /** La consulta de versión nueva tiene resultado (D-114). */
  'updates:changed': null
  'vault:cloneChanged': CloneStatus
  'google:changed': GoogleLoginStatus
  /** Ha cambiado la posición, un rato de lectura o el objetivo (biblioteca). */
  'books:changed': null
  /** Ha cambiado algo de Finanzas. */
  'finance:changed': null
  /** Hay noticias nuevas o han cambiado sus ajustes. */
  'news:changed': null
  /** Han llegado precios o datos oficiales. */
  'markets:changed': null
}
export type IpcEvent = keyof IpcEvents
