import type { MarketService } from '../markets/market-service'
import type { IpcHandlers } from './run'

type MarketChannel = Extract<keyof IpcHandlers, `markets:${string}`>
export type MarketHandlers = Pick<IpcHandlers, MarketChannel>

/** Mercados: precios y datos oficiales (D-146). */
export function createMarketHandlers(markets: MarketService): MarketHandlers {
  return {
    'markets:list': () => markets.list(),
    'markets:refresh': ({ force }) => markets.refresh(force),
    'markets:refreshInflation': () => markets.refreshInflation().catch(() => false),
    'markets:setSettings': (s) => markets.setSettings(s),
    'markets:coins': () => markets.allCoins(),
  }
}
