import { afterEach, describe, expect, it } from 'vitest'
import { priceDecimals, seriesTone } from '@shared/markets'
import { MarketService, parseEcbCsv, yearChange } from '../../src/main/markets/market-service'
import { VaultService } from '../../src/main/vault/vault-service'
import { marketBody } from '../support/fake-markets'
import { TEST_KDF, tempDir } from './helpers'

const vaults: VaultService[] = []
afterEach(() => {
  for (const v of vaults.splice(0)) v.dispose()
})

async function setup(down: (u: string) => boolean = () => false) {
  const vault = new VaultService({ kdf: TEST_KDF })
  vaults.push(vault)
  await vault.create(tempDir(), 'Boveda', 'contraseña de prueba')
  let now = new Date('2026-12-28T10:00:00Z')
  const urls: string[] = []
  const markets = new MarketService(vault, {
    now: () => now,
    http: (input) => {
      const u = String(input)
      urls.push(u)
      const body = down(u) ? null : marketBody(u, now)
      return Promise.resolve(new Response(body ?? '', { status: body === null ? 500 : 200 }))
    },
  })
  return { vault, markets, urls, setNow: (s: string) => (now = new Date(s)) }
}

describe('mercados (D-146)', () => {
  it('precios en la moneda del perfil y datos oficiales', async () => {
    const { vault, markets, urls } = await setup()
    markets.setSettings({ coins: ['BTC', 'PEPE'] })
    await markets.refresh()
    const m = markets.list()
    expect(m.failed).toEqual([])
    expect(m.prices.map((p) => p.id)).toEqual(['XAU', 'XAG', 'BTC', 'PEPE'])
    // 3.600 $ a 1,25 $ por euro.
    expect(m.prices[0]?.price).toBeCloseTo(2880)
    // Con historia desde el primer día.
    expect(m.prices[0]?.points).toHaveLength(30)
    expect(m.prices[1]?.points).toHaveLength(1)
    expect(m.prices[2]?.price).toBeCloseTo(51_600)
    expect(m.prices[2]?.change).toBeCloseTo(29)
    const last = (id: string) => m.series.find((s) => s.id === id)?.points.at(-1)
    expect(last('bce')).toEqual(['2026-06-17', 2.25])
    // La Fed: solo los cambios.
    expect(m.series.find((s) => s.id === 'fed')?.points).toEqual([
      ['2026-12-08', 4.25],
      ['2026-12-10', 4],
    ])
    expect(last('ipc-us')).toEqual(['2026-11', 5])
    expect(last('ipc-es')?.[0]).toBe('2026-11')
    expect(markets.priceIndex('ES').size).toBe(24)
    // Enseguida no se vuelve a pedir nada.
    const n = urls.length
    await markets.refresh()
    expect(urls).toHaveLength(n)
    vault.data.setProfile({ ...vault.data.getProfile(), currency: 'USD' })
    expect(markets.list().prices[0]?.price).toBe(3600)
    expect(markets.list().prices[2]?.price).toBeCloseTo(64_500)
  })

  it('si una fuente falla, las demás siguen y se dice cuál', async () => {
    const { markets, urls, setNow } = await setup((u) => u.includes('eurostat'))
    markets.setSettings({ coins: ['BTC', 'ZZZ'] })
    await markets.refresh()
    const m = markets.list()
    expect(m.failed).toEqual(['Eurostat'])
    expect(m.prices.find((p) => p.id === 'BTC')?.price).toBeGreaterThan(0)
    expect(m.prices.find((p) => p.id === 'ZZZ')?.price).toBeNull()
    // Los datos oficiales se reintentan al cuarto de hora, no antes.
    urls.length = 0
    setNow('2026-12-28T10:06:00Z')
    await markets.refresh()
    expect(urls.some((u) => u.includes('eurostat'))).toBe(false)
    setNow('2026-12-28T10:20:00Z')
    await markets.refresh()
    expect(urls.some((u) => u.includes('eurostat'))).toBe(true)
  })

  it('elegir entre todas: las conocidas primero, sin monedas de verdad', async () => {
    const { markets } = await setup()
    expect(await markets.allCoins()).toEqual([
      { id: 'BTC', name: 'Bitcoin' },
      { id: 'ETH', name: 'Ethereum' },
      { id: 'PEPE', name: 'Pepe' },
      { id: 'ZZZ', name: 'ZZZ' },
    ])
  })

  it('cuentas sueltas', () => {
    expect(parseEcbCsv('A,TIME_PERIOD,OBS_VALUE\r\nx,2026-01,1.5\r\nx,2026-02,\r\n')).toEqual([
      ['2026-01', 1.5],
    ])
    expect(() => parseEcbCsv('<html>')).toThrow()
    expect(
      yearChange([
        ['2025-01', 100],
        ['2026-01', 103.44],
        ['2026-02', 1],
      ]),
    ).toEqual([['2026-01', 3.4]])
    expect([45_000, 3, 0.05, 0.00001].map(priceDecimals)).toEqual([0, 2, 4, 8])
    const tone = (id: 'bce' | 'ipc-es', ...v: number[]) =>
      seriesTone({ id, points: v.map((x, i) => [`2026-0${i + 1}`, x]) })
    // Bajar los tipos, en rojo.
    expect([
      tone('bce', 3, 2.5),
      tone('bce', 2, 2.5),
      tone('ipc-es', 5),
      tone('ipc-es', 1.5),
    ]).toEqual(['peligro', 'atencion', 'peligro', 'neutral'])
  })
})
