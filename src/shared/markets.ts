import { z } from 'zod'

/**
 * Mercados (D-146): precios del oro, la plata y tus criptomonedas favoritas, y la
 * «temperatura» de la economía con datos oficiales. Solo informa: no recomienda nada.
 */

/** Un dato oficial con su historia. */
export interface Series {
  id: SeriesId
  /** Del más antiguo al más nuevo: mes o día, y valor. */
  points: [string, number][]
}

export const SERIES_IDS = [
  'bce',
  'fed',
  'ipc-es',
  'ipc-ea',
  'ipc-us',
  'm3',
  'euribor',
  'eurusd',
] as const
export type SeriesId = (typeof SERIES_IDS)[number]

/** Criptomonedas con nombre conocido; de las demás solo se sabe la sigla. */
export const COIN_NAMES: Record<string, string> = {
  BTC: 'Bitcoin',
  ETH: 'Ethereum',
  SOL: 'Solana',
  XRP: 'XRP',
  BNB: 'BNB',
  ADA: 'Cardano',
  DOGE: 'Dogecoin',
  TRX: 'TRON',
  XMR: 'Monero',
  LTC: 'Litecoin',
  BCH: 'Bitcoin Cash',
  DOT: 'Polkadot',
  LINK: 'Chainlink',
  AVAX: 'Avalanche',
  XLM: 'Stellar',
  ZEC: 'Zcash',
  ETC: 'Ethereum Classic',
  ATOM: 'Cosmos',
  UNI: 'Uniswap',
  AAVE: 'Aave',
  NEAR: 'NEAR',
  ICP: 'Internet Computer',
  HBAR: 'Hedera',
  SUI: 'Sui',
  TON: 'Toncoin',
  SHIB: 'Shiba Inu',
  PEPE: 'Pepe',
  HYPE: 'Hyperliquid',
  TAO: 'Bittensor',
  KAS: 'Kaspa',
  ALGO: 'Algorand',
  XTZ: 'Tezos',
  FIL: 'Filecoin',
  ARB: 'Arbitrum',
  OP: 'Optimism',
  POL: 'Polygon',
  DASH: 'Dash',
  NANO: 'Nano',
  RENDER: 'Render',
  INJ: 'Injective',
  APT: 'Aptos',
  STX: 'Stacks',
  GRT: 'The Graph',
  LDO: 'Lido',
  MKR: 'Maker',
  CRV: 'Curve',
  USDC: 'USD Coin',
  USDT: 'Tether',
  DAI: 'Dai',
  PAXG: 'PAX Gold',
}

const coin = z.string().regex(/^[A-Z0-9]{1,15}$/)
export const MAX_COINS = 15
export const marketSettingsSchema = z.object({
  /** Criptomonedas favoritas, en orden: solo se bajan y se ven estas. */
  coins: z.array(coin).max(MAX_COINS).default(['BTC']),
})
export type MarketSettings = z.infer<typeof marketSettingsSchema>

export interface Price {
  id: string
  name: string
  kind: 'metal' | 'cripto'
  /** En la moneda del perfil si es EUR o USD; si no, en euros. */
  price: number | null
  /** Variación de hoy, en % (null: aún no se sabe). */
  change: number | null
  points: [string, number][]
}

export interface Markets {
  prices: Price[]
  series: Series[]
  settings: MarketSettings
  currency: 'EUR' | 'USD'
  checkedAt: string | null
  failed: string[]
}

/** Precio con los decimales que hacen falta: 45.812 €, 0,000012 €. */
export function priceDecimals(n: number): number {
  const a = Math.abs(n)
  return a >= 1000 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 4 : 8
}

/** Frase sobre un dato, según la escuela austriaca (se traduce al pintarla). */
export function seriesTone(s: Series): 'peligro' | 'atencion' | 'neutral' {
  const last = s.points.at(-1)?.[1]
  if (last === undefined) return 'neutral'
  const months = (n: number) => s.points.at(-1 - n)?.[1]
  switch (s.id) {
    case 'bce':
    case 'fed': {
      // El último cambio: bajar los tipos es la señal de peligro.
      const prev = [...s.points].reverse().find(([, v]) => v !== last)?.[1]
      return prev === undefined ? 'neutral' : last < prev ? 'peligro' : 'atencion'
    }
    case 'ipc-es':
    case 'ipc-ea':
    case 'ipc-us':
      return last >= 4 ? 'peligro' : last > 2 ? 'atencion' : 'neutral'
    case 'm3':
      return last >= 6 ? 'peligro' : last > (months(3) ?? last) ? 'atencion' : 'neutral'
    default:
      return 'neutral'
  }
}
