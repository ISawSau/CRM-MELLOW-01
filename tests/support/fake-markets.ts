/** Respuestas inventadas de cada fuente de Mercados (D-146). */
export function marketBody(u: string, now = new Date()): string | null {
  const year = now.getUTCFullYear()
  const ecb = (...rows: [string, number][]) =>
    `KEY,TIME_PERIOD,OBS_VALUE\r\n${rows.map(([d, v]) => `X,${d},${v}`).join('\r\n')}\r\n`
  const day = (n: number) => Math.floor(now.getTime() / 86_400_000) * 86_400 - n * 86_400
  if (u.includes('/AssetPairs'))
    return JSON.stringify({
      error: [],
      result: Object.fromEntries(
        ['XBT/EUR', 'ETH/EUR', 'PEPE/EUR', 'ZZZ/EUR', 'ETH/USD', 'USD/EUR'].map((w) => [
          w,
          { wsname: w, status: 'online' },
        ]),
      ),
    })
  if (u.includes('/Ticker'))
    return JSON.stringify({ error: [], result: { E: { c: ['1.25', '1'], o: '1.2' } } })
  if (u.includes('/OHLC')) {
    if (u.includes('ZZZEUR')) return JSON.stringify({ error: ['EQuery:Unknown asset pair'] })
    const base = u.includes('PEPE') ? 0.0000123 : 40_000
    return JSON.stringify({
      error: [],
      result: {
        PAR: Array.from({ length: 30 }, (_, i) => [
          day(29 - i),
          String(base),
          '0',
          '0',
          String(base * (1 + i / 100)),
          '0',
          '0',
          1,
        ]),
        last: 1,
      },
    })
  }
  if (u.includes('gold-api.com')) return JSON.stringify({ price: u.endsWith('XAU') ? 3600 : 42.5 })
  if (u.includes('KR.DFR')) return ecb([`${year - 1}-06-11`, 2], [`${year}-06-17`, 2.25])
  if (u.includes('/BSI/')) return ecb([`${year}-09`, 3.5], [`${year}-10`, 3.6])
  if (u.includes('EURIBOR')) return ecb([`${year}-10`, 3.2], [`${year}-11`, 3.3])
  if (u.includes('/EXR/')) return ecb([`${year}-10`, 1.08], [`${year}-11`, 1.07])
  if (u.includes('newyorkfed'))
    return JSON.stringify({
      refRates: [
        { effectiveDate: `${year}-12-10`, targetRateTo: 4 },
        { effectiveDate: `${year}-12-09`, targetRateTo: 4.25 },
        { effectiveDate: `${year}-12-08`, targetRateTo: 4.25 },
      ],
    })
  if (u.includes('eurostat')) {
    const months = Array.from({ length: 24 }, (_, i) =>
      new Date(Date.UTC(year, now.getUTCMonth() - 24 + i, 1)).toISOString().slice(0, 7),
    )
    return JSON.stringify({
      id: ['freq', 'unit', 'coicop18', 'geo', 'time'],
      size: [1, 1, 1, 2, 24],
      value: Object.fromEntries(Array.from({ length: 48 }, (_, i) => [i, 100 + (i % 24) / 2])),
      dimension: {
        geo: { category: { index: { EA: 0, ES: 1 } } },
        time: { category: { index: Object.fromEntries(months.map((m, i) => [m, i])) } },
      },
    })
  }
  if (u.includes('bls.gov'))
    return JSON.stringify({
      Results: {
        series: [
          {
            data: [
              { year: String(year), period: 'M11', value: '336.0' },
              { year: String(year - 1), period: 'M11', value: '320.0' },
              { year: String(year - 1), period: 'M13', value: '1' },
            ],
          },
        ],
      },
    })
  return null
}
