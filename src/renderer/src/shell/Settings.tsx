import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { DEFAULT_APPEARANCE, type Density } from '@shared/appearance'
import { LOCK_ANIMATION_LABELS, LOCK_ANIMATIONS, type LockAnimation } from '@shared/lock-animation'
import { MIN_PASSWORD_LENGTH, type VaultStatus } from '@shared/ipc'
import { call } from '../lib/ipc'
import { useAction } from '../lib/hooks'
import { RecoveryKeyPanel } from '../screens/RecoveryKey'
import { BUILT_IN_THEMES, findTheme, type Theme } from '@shared/themes'
import { CollectionsSettings } from '../data/CollectionsSettings'
import { ProfileSettings } from './ProfileSettings'
import { SectionIconsSettings } from './SectionIconsSettings'
import { MobileTabsSettings } from './MobileTabsSettings'
import { useNarrow } from '../lib/use-narrow'
import { isMobile } from '../lib/platform'
import { DataSettings } from '../data/FieldsSettings'
import { SyncSettings } from './SyncSettings'
import { UPDATES_KEY, UpdateProgress, useUpdateStatus } from './UpdateBanner'
import { formatDateTime } from '@shared/format'
import { Alert } from '../ui/Alert'
import { PasswordField } from '../ui/PasswordField'
import { newThemeFrom, ThemeEditor } from '../theme/ThemeEditor'
import { ThemeShare } from '../theme/ThemeShare'
import { LanguageSwitch } from '../ui/LanguageSwitch'
import { t, tn } from '@shared/i18n'
import type { NotifySettings } from '@shared/notify'

const AUTO_LOCK_OPTIONS = [5, 10, 15, 30, 60, 120]
/** Móvil (D-130): minutos que sigue abierta tras salir de la app; 0, al momento. */
const AWAY_OPTIONS = [0, 1, 5, 15, 30, 60]

function Block({
  title,
  desc,
  children,
}: {
  title: string
  desc: string
  children: React.ReactNode
}) {
  return (
    <section className="settings-block">
      <div>
        <h2>{title}</h2>
        <p className="desc">{desc}</p>
      </div>
      <div className="settings-body">{children}</div>
    </section>
  )
}

function Appearance({ status }: { status: VaultStatus }) {
  const appearance = status.appearance ?? DEFAULT_APPEARANCE
  const custom = status.themes ?? []
  const all = [...BUILT_IN_THEMES, ...custom]
  const current = findTheme(appearance.theme, all)
  const [editing, setEditing] = useState<{ theme: Theme; isNew: boolean } | null>(null)
  const save = useAction((theme: string, density: Density) =>
    call('settings:setAppearance', { theme, density }),
  )
  return (
    <Block
      title={t('Apariencia')}
      desc={t(
        'Elige un tema o crea el tuyo: parte de uno existente y cambia colores, esquinas, fondo (imagen o vídeo) y el color de los iconos. Los temas se exportan e importan como archivo, y una IA te puede crear uno.',
      )}
    >
      <div className="field">
        <label>{t('Idioma')}</label>
        <LanguageSwitch />
        <span className="hint">
          {t('En inglés, los números y las fechas se escriben al estilo británico (1,234.56).')}
        </span>
      </div>
      <div className="field">
        <label>{t('Tema')}</label>
        <div className="segmented segmented-wrap" role="group" aria-label={t('Tema')}>
          {all.map((th) => (
            <button
              key={th.id}
              type="button"
              aria-pressed={appearance.theme === th.id}
              disabled={editing !== null}
              onClick={() => void save.run(th.id, appearance.density)}
              data-testid={`theme-${th.id}`}
            >
              {t(th.name)}
            </button>
          ))}
        </div>
        {!editing && (
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              onClick={() => setEditing({ theme: newThemeFrom(current, custom), isNew: true })}
            >
              {t('Nuevo tema a partir de «{name}»', { name: t(current.name) })}
            </button>
            {custom.some((th) => th.id === current.id) && (
              <button
                type="button"
                className="btn"
                onClick={() => setEditing({ theme: current, isNew: false })}
              >
                {t('Editar «{name}»', { name: t(current.name) })}
              </button>
            )}
          </div>
        )}
        {!editing && <ThemeShare current={current} custom={custom} density={appearance.density} />}
      </div>
      {editing && (
        <ThemeEditor
          key={editing.theme.id}
          initial={editing.theme}
          isNew={editing.isNew}
          themes={custom}
          current={appearance.theme}
          density={appearance.density}
          onClose={() => setEditing(null)}
        />
      )}
      <div className="field">
        <label>{t('Densidad')}</label>
        <div className="segmented" role="group" aria-label={t('Densidad')}>
          {(
            [
              ['compacta', 'Compacta'],
              ['comoda', 'Cómoda'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={appearance.density === id}
              disabled={editing !== null}
              onClick={() => void save.run(appearance.theme, id)}
              data-testid={`density-${id}`}
            >
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      <LockAnimationField />
      {save.error && <Alert>{save.error.message}</Alert>}
    </Block>
  )
}

/** Animación de la pantalla de contraseña: se guarda fuera de la bóveda (D-096). */
function LockAnimationField() {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['app', 'lockAnimation'],
    queryFn: () => call('app:lockAnimation'),
  })
  return (
    <div className="field">
      <label htmlFor="lock-animation">{t('Animación de la pantalla de contraseña')}</label>
      <select
        id="lock-animation"
        className="input"
        value={q.data ?? 'gravedad'}
        onChange={(e) => {
          const value = e.target.value as LockAnimation
          void call('app:setLockAnimation', { value }).then(() =>
            qc.setQueryData(['app', 'lockAnimation'], value),
          )
        }}
        data-testid="lock-animation"
      >
        {LOCK_ANIMATIONS.map((a) => (
          <option key={a} value={a}>
            {t(LOCK_ANIMATION_LABELS[a])}
          </option>
        ))}
      </select>
      <span className="hint">
        {t('Se ve a la derecha al desbloquear la bóveda y reacciona a lo que escribes.')}
      </span>
    </div>
  )
}

function AutoLock({ status }: { status: VaultStatus }) {
  const save = useAction((minutes: number) => call('settings:setAutoLock', { minutes }))
  const saveAway = useAction((minutes: number) => call('settings:setAwayLock', { minutes }))
  const lock = useAction(() => call('vault:lock'))
  const mobile = isMobile()
  return (
    <Block
      title={t('Bloqueo automático')}
      desc={
        mobile
          ? t(
              'Al salir de la app o apagar la pantalla, la bóveda sigue abierta el tiempo que elijas y luego se bloquea. Mientras, Android enseña un aviso con un botón para bloquearla ya.',
            )
          : t('La bóveda también se bloquea al suspender el equipo o bloquear la sesión.')
      }
    >
      {mobile && (
        <div className="field">
          <label htmlFor="awaylock">{t('Al salir de la app o apagar la pantalla')}</label>
          <select
            id="awaylock"
            className="input"
            value={status.awayMinutes ?? 15}
            onChange={(e) => void saveAway.run(Number(e.target.value))}
            data-testid="away-lock"
          >
            {AWAY_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m === 0
                  ? t('Bloquear al momento')
                  : tn(m, 'Seguir desbloqueada {n} minuto', 'Seguir desbloqueada {n} minutos')}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor="autolock">{t('Bloquear tras este tiempo sin usar la app')}</label>
        <select
          id="autolock"
          className="input"
          value={status.autoLockMinutes ?? 15}
          onChange={(e) => void save.run(Number(e.target.value))}
        >
          {AUTO_LOCK_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m < 60 ? t('{n} minutos', { n: m }) : tn(m / 60, '{n} hora', '{n} horas')}
            </option>
          ))}
        </select>
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => void lock.run()}>
          {t('Bloquear ahora')}
        </button>
      </div>
    </Block>
  )
}

function ChangePassword() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [tried, setTried] = useState(false)
  const [done, setDone] = useState(false)
  const change = useAction(async () => {
    await call('vault:changePassword', { currentPassword: current, newPassword: next })
    setCurrent('')
    setNext('')
    setConfirm('')
    setTried(false)
    setDone(true)
  })
  const tooShort = next.length < MIN_PASSWORD_LENGTH
  const mismatch = next !== confirm
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    setDone(false)
    if (current && !tooShort && !mismatch) void change.run()
  }
  return (
    <Block
      title={t('Contraseña')}
      desc={t(
        'Cambiarla es instantáneo: los datos no se vuelven a cifrar. La clave de recuperación sigue sirviendo.',
      )}
    >
      <form className="form" onSubmit={submit} noValidate>
        <PasswordField label={t('Contraseña actual')} value={current} onChange={setCurrent} />
        <PasswordField
          label={t('Contraseña nueva')}
          value={next}
          onChange={setNext}
          autoComplete="new-password"
          hint={t('Como mínimo {n} caracteres.', { n: MIN_PASSWORD_LENGTH })}
        />
        <PasswordField
          label={t('Repite la contraseña nueva')}
          value={confirm}
          onChange={setConfirm}
          autoComplete="new-password"
        />
        {tried && tooShort && (
          <Alert>
            {t('La contraseña debe tener al menos {n} caracteres.', { n: MIN_PASSWORD_LENGTH })}
          </Alert>
        )}
        {tried && !tooShort && mismatch && <Alert>{t('Las contraseñas no coinciden.')}</Alert>}
        {change.error && <Alert>{change.error.message}</Alert>}
        {done && <p className="muted">{t('Contraseña cambiada.')}</p>}
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={change.pending}>
            {change.pending ? t('Guardando…') : t('Cambiar contraseña')}
          </button>
        </div>
      </form>
    </Block>
  )
}

function RotateKey() {
  const [password, setPassword] = useState('')
  const [newKey, setNewKey] = useState<string | null>(null)
  const rotate = useAction(async () => {
    const r = await call('vault:rotateKey', { password })
    setPassword('')
    setNewKey(r.recoveryKey)
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (password) void rotate.run()
  }
  return (
    <Block
      title={t('Rotar la clave de cifrado')}
      desc={t(
        'Genera una clave nueva y vuelve a cifrar la base de datos. La clave de recuperación anterior deja de servir. Antes se hace una copia en backups/.',
      )}
    >
      {newKey ? (
        <RecoveryKeyPanel
          recoveryKey={newKey}
          doneLabel={t('Hecho')}
          onDone={() => setNewKey(null)}
        />
      ) : (
        <form className="form" onSubmit={submit}>
          <PasswordField label={t('Contraseña actual')} value={password} onChange={setPassword} />
          {rotate.error && <Alert>{rotate.error.message}</Alert>}
          <div className="form-actions">
            <button type="submit" className="btn btn-danger" disabled={rotate.pending || !password}>
              {rotate.pending ? t('Rotando…') : t('Rotar clave')}
            </button>
          </div>
        </form>
      )}
    </Block>
  )
}

/** Avisos del sistema (D-107). */
function NotifyBlock() {
  const qc = useQueryClient()
  const key = ['data', 'notify']
  const settings = useQuery({ queryKey: key, queryFn: () => call('notify:settings') })
  const save = useAction(async (patch: Partial<NotifySettings>) => {
    qc.setQueryData(key, await call('notify:setSettings', { ...settings.data!, ...patch }))
  })
  return (
    <Block
      title={t('Avisos')}
      desc={t(
        'Con la app abierta y la bóveda desbloqueada (también minimizada). De las tareas solo se dice cuántas hay, nunca sus nombres: el sistema guarda los avisos fuera de la bóveda.',
      )}
    >
      {settings.data && (
        <label className="check">
          <input
            type="checkbox"
            data-testid="notify-tasks"
            checked={settings.data.tasks}
            onChange={(e) => void save.run({ tasks: e.target.checked })}
          />
          <span>{t('Recordar una vez al día las tareas para hoy o atrasadas')}</span>
        </label>
      )}
      {settings.data && (
        <label className="check">
          <input
            type="checkbox"
            data-testid="notify-news"
            checked={settings.data.news}
            onChange={(e) => void save.run({ news: e.target.checked })}
          />
          <span>{t('Avisar cuando salga una noticia de peligro (en rojo)')}</span>
        </label>
      )}
      {settings.data && (
        <label className="check">
          <input
            type="checkbox"
            data-testid="notify-week"
            checked={settings.data.week}
            onChange={(e) => void save.run({ week: e.target.checked })}
          />
          <span>{t('Avisar el domingo por la tarde de que está el resumen de la semana')}</span>
        </label>
      )}
      {save.error && <Alert>{save.error.message}</Alert>}
    </Block>
  )
}

function UpdatesBlock() {
  const qc = useQueryClient()
  const settings = useQuery({
    queryKey: ['data', 'updates', 'settings'],
    queryFn: () => call('updates:settings'),
  })
  const status = useUpdateStatus()
  const save = useAction(async (check: boolean) => {
    const next = await call('updates:setSettings', { ...settings.data!, check })
    qc.setQueryData(['data', 'updates', 'settings'], next)
  })
  const checkNow = useAction(async () => {
    qc.setQueryData(UPDATES_KEY, await call('updates:check'))
  })
  const install = useAction(async () => {
    qc.setQueryData(UPDATES_KEY, await call('updates:install'))
  })
  const s = status.data
  const busy = s?.download.phase === 'downloading' || s?.download.phase === 'installing'
  return (
    <Block
      title={t('Actualizaciones')}
      desc={t(
        'Al abrir la bóveda y cada hora la app mira en GitHub si hay versión nueva, y se puede actualizar desde aquí. No envía ningún dato tuyo.',
      )}
    >
      {settings.data && (
        <label className="check">
          <input
            type="checkbox"
            data-testid="updates-check"
            checked={settings.data.check}
            onChange={(e) => void save.run(e.target.checked)}
          />
          <span>{t('Avisar cuando haya una versión nueva')}</span>
        </label>
      )}
      {s && (
        <div className="updates-state" data-testid="updates-state">
          <p className="hint">
            {t('Versión instalada: {current}.', { current: s.current })}{' '}
            {s.checking
              ? t('Buscando en GitHub…')
              : s.newer
                ? t('Hay una versión nueva: {latest}.', { latest: s.latest ?? '' })
                : s.checkedAt
                  ? t('Es la última (comprobado el {when}).', {
                      when: formatDateTime(s.checkedAt),
                    })
                  : ''}
          </p>
          {s.checkError && !s.checking && (
            <p className="hint hint-error">
              {t('No se ha podido consultar GitHub: {message}', { message: s.checkError })}
            </p>
          )}
          <UpdateProgress s={s} />
          <div className="form-actions">
            {s.newer && s.canInstall && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || install.pending}
                onClick={() => void install.run()}
                data-testid="updates-install"
              >
                {t('Actualizar a la {latest}', { latest: s.latest ?? '' })}
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={s.checking || checkNow.pending}
              onClick={() => void checkNow.run()}
              data-testid="updates-check-now"
            >
              {t('Buscar ahora')}
            </button>
            <a className="btn btn-link" href={s.url} target="_blank" rel="noreferrer">
              {t('Ver las versiones publicadas')}
            </a>
          </div>
        </div>
      )}
    </Block>
  )
}

function VaultBlock({ status }: { status: VaultStatus }) {
  const close = useAction(() => call('vault:close'))
  return (
    <Block
      title={t('Bóveda')}
      desc={t('Para llevarla a otro equipo, cierra la app y copia la carpeta entera.')}
    >
      <div className="path-box">
        <span>{status.path}</span>
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => void close.run()}>
          {t('Cerrar esta bóveda y abrir otra')}
        </button>
      </div>
    </Block>
  )
}

export function Settings({ status }: { status: VaultStatus }) {
  // La barra inferior solo existe con la pantalla estrecha (móvil).
  const narrow = useNarrow()
  return (
    <div className="page" data-testid="page-ajustes">
      <div className="section-head">
        <span className="eyebrow">
          <span className="num">⚙</span> {t('ajustes')}
        </span>
        <h1 className="title">{t('Ajustes')}</h1>
      </div>
      <div>
        <ProfileSettings />
        <Appearance status={status} />
        {narrow && <MobileTabsSettings status={status} />}
        <SectionIconsSettings status={status} />
        <CollectionsSettings />
        <DataSettings />
        <SyncSettings />
        <NotifyBlock />
        <AutoLock status={status} />
        <ChangePassword />
        <RotateKey />
        <UpdatesBlock />
        <VaultBlock status={status} />
      </div>
    </div>
  )
}
