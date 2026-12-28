import { useMemo, useState } from 'react'
import {
  applyMap,
  guessMap,
  readTable,
  type CsvMap,
  type CsvTable,
  type DateOrder,
} from '@shared/bank-csv'
import { SCOPES, type ImportPreview, type Movement, type Scope } from '@shared/finance'
import { t, tn } from '@shared/i18n'
import { call } from '../lib/ipc'
import { Alert } from '../ui/Alert'
import { Dialog } from '../ui/Dialog'
import { useToast } from '../ui/Toast'
import { money } from './hooks'
import { SCOPE_LABELS } from './MovementForm'

/** Los bancos usan UTF-8, UTF-16 o el Windows de siempre. */
async function readText(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer())
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf)
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}

const MAX_BYTES = 5_000_000

/** Subir el extracto del banco: se ve lo que ha entendido, se corrige y se elige (D-145). */
export function ImportCsv({
  currency,
  categories,
  defaultScope,
  onClose,
}: {
  currency: string
  categories: string[]
  defaultScope: Scope
  onClose: (month: string | null) => void
}) {
  const toast = useToast()
  const [table, setTable] = useState<CsvTable | null>(null)
  const [map, setMap] = useState<CsvMap | null>(null)
  const [scope, setScope] = useState<Scope>(defaultScope)
  const [list, setList] = useState<ImportPreview[] | null>(null)
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const [cats, setCats] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [columns, setColumns] = useState(false)
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<string | null>(null)

  const read = useMemo(() => (table && map ? applyMap(table, map) : null), [table, map])

  const preview = async (tb: CsvTable, m: CsvMap, who: Scope) => {
    const { rows } = applyMap(tb, m)
    if (!rows.length) return setList([])
    const p = await call('finance:previewImport', { rows: rows.slice(0, 5000), scope: who })
    setList(p)
    // Lo que ya está no se marca: así no se duplica.
    setOff(new Set(p.filter((x) => x.known || x.similar).map((x) => x.movement.id)))
  }
  const change = (m: CsvMap, who = scope) => {
    setMap(m)
    if (table) void preview(table, m, who).catch(() => setError(t('No se ha podido leer.')))
  }
  const open = async (file: File) => {
    setError(null)
    setList(null)
    if (file.size > MAX_BYTES) return setError(t('El archivo es demasiado grande.'))
    if (/\.(xlsx?|pdf|ods)$/i.test(file.name))
      return setError(t('Tiene que ser un CSV. En la web del banco, elige «CSV» al descargarlo.'))
    const tb = readTable(await readText(file))
    const m = tb && guessMap(tb)
    if (!tb || !m)
      return setError(t('No encuentro movimientos en este archivo. ¿Es el extracto en CSV?'))
    setTable(tb)
    setMap(m)
    await preview(tb, m, scope)
  }
  const chosen = (list ?? []).filter((x) => !off.has(x.movement.id))
  const save = async () => {
    setBusy(true)
    try {
      const movements = chosen.map(({ movement: m }): Movement => ({
        ...m,
        category: (cats[m.id] ?? m.category).trim(),
      }))
      const n = await call('finance:importMovements', { movements })
      toast.show(tn(n, '{n} movimiento añadido.', '{n} movimientos añadidos.'))
      const last = movements
        .map((m) => m.date)
        .sort()
        .at(-1)
      onClose(last ? last.slice(0, 7) : null)
    } catch {
      setError(t('No se ha podido guardar.'))
      setBusy(false)
    }
  }
  const column = (
    label: string,
    value: number | null,
    set: (v: number | null) => void,
    optional = false,
  ) => (
    <label className="fin-field">
      <span>{label}</span>
      <select
        className="input"
        value={value ?? ''}
        onChange={(e) => set(e.target.value === '' ? null : Number(e.target.value))}
      >
        {optional && <option value="">{t('Ninguna')}</option>}
        {table!.header.map((h, i) => (
          <option key={i} value={i}>
            {h || t('Columna {n}', { n: i + 1 })}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <Dialog
      title={t('Subir el extracto del banco')}
      onClose={() => onClose(null)}
      wide
      testId="import-csv"
    >
      <p className="muted">
        {t(
          'Descarga los movimientos en CSV desde la web de tu banco y elígelos aquí. El archivo se lee en este equipo y no se guarda.',
        )}
      </p>
      <label className="btn import-pick">
        <input
          type="file"
          className="sr-only"
          accept=".csv,.txt,.tsv,text/csv,text/plain"
          onChange={(e) => {
            const f = e.target.files?.[0]
            setFile(f?.name ?? null)
            if (f) void open(f).catch(() => setError(t('No se ha podido leer.')))
            // Para poder elegir otra vez el mismo archivo.
            e.target.value = ''
          }}
          data-testid="import-file"
        />
        {file ? t('Elegir otro archivo') : t('Elegir archivo CSV')}
      </label>
      {file && <span className="faint import-name">{file}</span>}
      {error && <Alert>{error}</Alert>}
      {map && table && list && (
        <>
          <div className="import-bar">
            <label className="fin-field">
              <span>{t('De quién es')}</span>
              <select
                className="input"
                value={scope}
                onChange={(e) => {
                  const who = e.target.value as Scope
                  setScope(who)
                  change(map, who)
                }}
              >
                {SCOPES.map((s) => (
                  <option key={s} value={s}>
                    {t(SCOPE_LABELS[s])}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn-link"
              aria-expanded={columns}
              onClick={() => setColumns((c) => !c)}
              data-testid="import-columns"
            >
              {t('¿Algo no cuadra? Cambia las columnas')}
            </button>
          </div>
          {columns && (
            <div className="import-columns">
              {column(t('Fecha'), map.date, (v) => v !== null && change({ ...map, date: v }))}
              {column(
                t('Concepto'),
                map.concept[0] ?? null,
                (v) => change({ ...map, concept: v === null ? [] : [v] }),
                true,
              )}
              {column(
                t('Importe'),
                map.amount,
                (v) => change({ ...map, amount: v }),
                map.credit !== null || map.debit !== null,
              )}
              {column(
                t('Solo lo que entra'),
                map.credit,
                (v) => change({ ...map, credit: v, ...(v === null ? {} : { amount: null }) }),
                true,
              )}
              {column(
                t('Solo lo que sale'),
                map.debit,
                (v) => change({ ...map, debit: v, ...(v === null ? {} : { amount: null }) }),
                true,
              )}
              <label className="fin-field">
                <span>{t('Orden de la fecha')}</span>
                <select
                  className="input"
                  value={map.order}
                  onChange={(e) => change({ ...map, order: e.target.value as DateOrder })}
                >
                  <option value="dma">{t('día/mes/año')}</option>
                  <option value="mda">{t('mes/día/año')}</option>
                  <option value="amd">{t('año-mes-día')}</option>
                </select>
              </label>
            </div>
          )}
          <p className="muted" data-testid="import-summary">
            {tn(list.length, '{n} movimiento leído.', '{n} movimientos leídos.')}{' '}
            {off.size > 0 && tn(off.size, '{n} sin marcar.', '{n} sin marcar.')}{' '}
            {read &&
              read.skipped > 0 &&
              tn(
                read.skipped,
                '{n} línea sin fecha o importe se ha saltado.',
                '{n} líneas sin fecha o importe se han saltado.',
              )}
          </p>
          <datalist id="import-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <ul className="import-list">
            {list.map(({ movement: m, known, similar }) => (
              <li key={m.id} data-off={off.has(m.id) || undefined} data-testid="import-row">
                <label className="import-check">
                  <input
                    type="checkbox"
                    aria-label={t('Añadir')}
                    checked={!off.has(m.id)}
                    onChange={(e) => {
                      const next = new Set(off)
                      if (e.target.checked) next.delete(m.id)
                      else next.add(m.id)
                      setOff(next)
                    }}
                  />
                </label>
                <span className="import-text">
                  <span>{m.concept || t('Sin concepto')}</span>
                  <span className="faint">
                    {m.date.split('-').reverse().join('/')}
                    {known && ` · ${t('ya estaba')}`}
                    {similar && ` · ${t('parece que ya lo tienes')}`}
                  </span>
                </span>
                <span className="fin-item-money num" data-type={m.type}>
                  {m.type === 'ingreso' ? '+' : '−'}
                  {money(m.amount, m.currency || currency)}
                </span>
                <input
                  className="input"
                  list="import-categories"
                  aria-label={t('Categoría')}
                  placeholder={t('Categoría')}
                  maxLength={60}
                  value={cats[m.id] ?? m.category}
                  onChange={(e) => setCats((c) => ({ ...c, [m.id]: e.target.value }))}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="form-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !chosen.length}
          onClick={() => void save()}
          data-testid="import-save"
        >
          {chosen.length
            ? tn(chosen.length, 'Añadir {n} movimiento', 'Añadir {n} movimientos')
            : t('Añadir')}
        </button>
        <button type="button" className="btn" onClick={() => onClose(null)}>
          {t('Cancelar')}
        </button>
      </div>
    </Dialog>
  )
}
