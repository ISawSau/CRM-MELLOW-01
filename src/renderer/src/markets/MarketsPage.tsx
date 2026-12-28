import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { formatNumber } from '@shared/format'
import { intlLocale, t } from '@shared/i18n'
import {
  MAX_COINS,
  priceDecimals,
  seriesTone,
  type Markets,
  type Price,
  type Series,
  type SeriesId,
} from '@shared/markets'
import { useTimeZone } from '../data/nav'
import { call, subscribe } from '../lib/ipc'
import { Dialog } from '../ui/Dialog'
import { Spark } from '../ui/Spark'
import { useToast } from '../ui/Toast'

const SERIES: Record<SeriesId, { label: string; unit: string; about: string }> = {
  bce: {
    label: 'Tipo del BCE',
    unit: '%',
    about: 'Lo que cobran los bancos por dejar su dinero en el BCE. Si baja, crédito más barato.',
  },
  fed: {
    label: 'Tipo de la Fed',
    unit: '%',
    about: 'El tope del tipo oficial de Estados Unidos. Mueve el dólar, la bolsa y el oro.',
  },
  'ipc-es': {
    label: 'Inflación en España',
    unit: '%',
    about: 'Lo que han subido los precios en un año.',
  },
  'ipc-ea': {
    label: 'Inflación en la zona euro',
    unit: '%',
    about: 'El objetivo del BCE es el 2 %.',
  },
  'ipc-us': {
    label: 'Inflación en EE. UU.',
    unit: '%',
    about: 'La que mira la Fed para mover los tipos.',
  },
  m3: {
    label: 'Crecimiento del dinero (M3)',
    unit: '%',
    about:
      'Cuánto crece al año el dinero en la zona euro. Si crece más que lo que se produce, los precios suben después.',
  },
  euribor: {
    label: 'Euríbor a 12 meses',
    unit: '%',
    about: 'La referencia de las hipotecas variables.',
  },
  eurusd: { label: 'Dólares por euro', unit: '', about: 'Si baja, tus dólares valen más euros.' },
}

const TONES = { peligro: 'Peligro', atencion: 'Atención', neutral: '' } as const

function price(n: number, currency: string): string {
  const d = priceDecimals(n)
  return new Intl.NumberFormat(intlLocale(), {
    style: 'currency',
    useGrouping: 'always',
    currency,
    minimumFractionDigits: Math.min(d, 2),
    maximumFractionDigits: d,
  }).format(n)
}

function PriceCard({ p, currency }: { p: Price; currency: string }) {
  const up = (p.change ?? 0) >= 0
  return (
    <li className="market-card" data-testid="market-price">
      <span className="market-name">
        {t(p.name)}
        <span className="faint">{p.kind === 'metal' ? t('la onza') : p.id}</span>
      </span>
      <strong className="num">{p.price === null ? '—' : price(p.price, currency)}</strong>
      {p.change !== null && (
        <span className="num market-change" data-up={up}>
          {up ? '▲' : '▼'} {formatNumber(Math.abs(p.change), 2)} %
        </span>
      )}
      <Spark points={p.points} label={t('Historia de {name}', { name: t(p.name) })} />
    </li>
  )
}

const month = (d: string) =>
  new Intl.DateTimeFormat(intlLocale(), {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${d.slice(0, 7)}-01T00:00:00Z`))

function SeriesCard({ s }: { s: Series }) {
  const info = SERIES[s.id]
  const last = s.points.at(-1)
  const tone = seriesTone(s)
  const digits = s.id === 'eurusd' ? 3 : 2
  return (
    <li className="market-card" data-tone={tone} data-testid={`series-${s.id}`}>
      <span className="market-name">
        {t(info.label)}
        {TONES[tone] && <span className="market-tone">{t(TONES[tone])}</span>}
      </span>
      <strong className="num">
        {last ? `${formatNumber(last[1], digits)}${info.unit ? ` ${info.unit}` : ''}` : '—'}
      </strong>
      {last && <span className="faint">{month(last[0])}</span>}
      <Spark
        points={s.points}
        label={t('Historia de {name}', { name: t(info.label) })}
        step={s.id === 'bce' || s.id === 'fed'}
      />
      <span className="faint market-about">{t(info.about)}</span>
    </li>
  )
}

/** Elegir criptomonedas favoritas entre todas las que cotizan en euros. */
function CoinPicker({ data, onClose }: { data: Markets; onClose: () => void }) {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const all = useQuery({
    queryKey: ['markets', 'coins'],
    queryFn: () => call('markets:coins'),
    staleTime: Infinity,
  })
  const mine = data.settings.coins
  const q = search.trim().toLowerCase()
  const list = (all.data ?? []).filter(
    (c) => !q || c.id.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
  )
  const toggle = (id: string) => {
    const on = mine.includes(id)
    if (!on && mine.length >= MAX_COINS)
      return toast.show(t('Como mucho {n} favoritas.', { n: MAX_COINS }), 'error')
    void call('markets:setSettings', { coins: on ? mine.filter((c) => c !== id) : [...mine, id] })
      .then(() => call('markets:refresh', { force: false }))
      .catch(() => toast.show(t('No se ha podido guardar.'), 'error'))
  }
  return (
    <Dialog title={t('Tus criptomonedas')} onClose={onClose} testId="coin-picker">
      <input
        className="input"
        type="search"
        value={search}
        placeholder={t('Buscar entre todas…')}
        aria-label={t('Buscar entre todas…')}
        onChange={(e) => setSearch(e.target.value)}
        data-testid="coin-search"
      />
      {all.isPending ? (
        <p className="muted">{t('Mirando…')}</p>
      ) : all.isError ? (
        <p className="muted">{t('No se han podido mirar: hace falta conexión.')}</p>
      ) : (
        <ul className="coin-list">
          {/* Sin buscar, primero las tuyas y luego las más conocidas. */}
          {(q
            ? list
            : [
                ...list.filter((c) => mine.includes(c.id)),
                ...list.filter((c) => !mine.includes(c.id)),
              ]
          )
            .slice(0, 60)
            .map((c) => (
              <li key={c.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={mine.includes(c.id)}
                    onChange={() => toggle(c.id)}
                    data-testid={`coin-${c.id}`}
                  />
                  <span>
                    {c.name} {c.name !== c.id && <span className="faint">{c.id}</span>}
                  </span>
                </label>
              </li>
            ))}
          {list.length === 0 && <li className="faint">{t('No hay ninguna con ese nombre.')}</li>}
          {list.length > 60 && (
            <li className="faint">
              {t('Escribe para encontrar las demás ({n}).', { n: list.length })}
            </li>
          )}
        </ul>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={onClose} data-testid="coin-done">
          {t('Listo')}
        </button>
      </div>
    </Dialog>
  )
}

/** Mercados: oro, plata, tus criptomonedas y la temperatura de la economía (D-146). */
export function MarketsPage() {
  const qc = useQueryClient()
  const zone = useTimeZone()
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(
    () =>
      subscribe(
        'markets:changed',
        () => void qc.invalidateQueries({ queryKey: ['markets', 'list'] }),
      ),
    [qc],
  )
  useEffect(() => {
    const look = () => void call('markets:refresh', { force: false }).catch(() => {})
    look()
    const timer = setInterval(look, 5 * 60_000)
    return () => clearInterval(timer)
  }, [])
  const data = useQuery({
    queryKey: ['markets', 'list'],
    queryFn: () => call('markets:list'),
    placeholderData: keepPreviousData,
  }).data
  if (!data) return <div className="page" aria-busy="true" />
  return (
    <div className="page page-wide markets" data-testid="page-mercados">
      <div className="section-head section-head-actions">
        <h1 className="title">{t('Mercados')}</h1>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void call('markets:refresh', { force: true })
              .catch(() => {})
              .finally(() => setBusy(false))
          }}
        >
          {busy ? t('Mirando…') : t('Actualizar')}
        </button>
      </div>
      {data.failed.length > 0 && (
        <p className="muted" role="status">
          {t('No han respondido: {list}.', { list: data.failed.join(', ') })}
        </p>
      )}
      <section>
        <div className="market-head">
          <h2 className="panel-subtitle">{t('Precios')}</h2>
          <button
            type="button"
            className="btn-link"
            onClick={() => setPicking(true)}
            data-testid="coins-choose"
          >
            {t('Elegir criptomonedas')}
          </button>
        </div>
        <ul className="market-grid">
          {data.prices.map((p) => (
            <PriceCard key={p.id} p={p} currency={data.currency} />
          ))}
        </ul>
        {data.checkedAt && (
          <p className="faint">
            {t('Actualizado a las {time}. La variación es la de hoy.', {
              time: new Intl.DateTimeFormat(intlLocale(), {
                hour: '2-digit',
                minute: '2-digit',
                timeZone: zone,
              }).format(new Date(data.checkedAt)),
            })}
          </p>
        )}
      </section>
      <section>
        <h2 className="panel-subtitle">{t('Temperatura de la economía')}</h2>
        <ul className="market-grid market-grid-wide">
          {data.series.map((s) => (
            <SeriesCard key={s.id} s={s} />
          ))}
        </ul>
        <p className="faint">
          {t(
            'Datos oficiales del BCE, Eurostat, la Reserva Federal y la oficina de estadística de EE. UU. Precios de Kraken y gold-api.com. Informa, no es un consejo de inversión.',
          )}
        </p>
      </section>
      {picking && <CoinPicker data={data} onClose={() => setPicking(false)} />}
    </div>
  )
}
