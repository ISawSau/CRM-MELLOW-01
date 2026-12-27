import { afterEach, describe, expect, it } from 'vitest'
import { fixedDate, monthsToGoal, pendingMonth, percentOf, type Movement } from '@shared/finance'
import { FinanceService } from '../../src/main/finance/finance-service'
import { convertCents, parseEcbXml } from '../../src/main/finance/fx'
import { Notifier } from '../../src/main/notifier'
import type { Platform } from '../../src/main/platform'
import { VaultService } from '../../src/main/vault/vault-service'
import { TEST_KDF, tempDir } from './helpers'

const vaults: VaultService[] = []
afterEach(() => {
  for (const v of vaults.splice(0)) v.dispose()
})

const XML = `<Cube><Cube time="2026-06-12"><Cube currency="USD" rate="1.25"/><Cube currency="GBP" rate="0.8"/></Cube>
<Cube time="2026-06-11"><Cube currency="USD" rate="1.2"/></Cube></Cube>`

async function setup(xml: string | null = XML) {
  const vault = new VaultService({ kdf: TEST_KDF })
  vaults.push(vault)
  await vault.create(tempDir(), 'Boveda', 'contraseña de prueba')
  let now = new Date('2026-06-15T10:00:00Z')
  const urls: string[] = []
  const finance = new FinanceService(vault, {
    now: () => now,
    http: (url) => {
      urls.push(String(url))
      return xml ? Promise.resolve(new Response(xml)) : Promise.reject(new Error('sin red'))
    },
  })
  let n = 0
  const mov = (o: Partial<Movement>): Movement => ({
    id: `movimiento-${++n}`,
    date: '2026-06-10',
    type: 'gasto',
    amount: 1000,
    currency: 'EUR',
    scope: 'personal',
    concept: '',
    category: '',
    ...o,
  })
  return { vault, finance, mov, urls, setNow: (s: string) => (now = new Date(s)) }
}

describe('finanzas (D-138)', () => {
  it('suma el mes en céntimos exactos, por categoría y por dueño', async () => {
    const { finance, mov } = await setup()
    finance.save(mov({ type: 'ingreso', amount: 100_010, scope: 'llc' }))
    // 0,10 + 0,20 en coma flotante no da 0,30.
    finance.save(mov({ amount: 10, category: 'Comida' }))
    finance.save(mov({ amount: 20, category: 'Comida' }))
    finance.save(mov({ amount: 5000, category: 'Vivienda' }))
    finance.save(mov({ type: 'ahorro', amount: 15_000 }))
    finance.save(mov({ type: 'retirada', amount: 5_000 }))
    finance.save(mov({ date: '2026-05-31', amount: 999 }))
    const m = finance.month('2026-06')
    expect(m.totals).toEqual({
      month: '2026-06',
      income: 100_010,
      expense: 5030,
      saved: 10_000,
      left: 84_980,
      count: 6,
    })
    expect(m.byCategory).toEqual([
      { category: 'Vivienda', amount: 5000 },
      { category: 'Comida', amount: 30 },
    ])
    expect(m.target).toBe(20_002)
    expect(finance.month('2026-06', 'llc').totals).toMatchObject({ income: 100_010, expense: 0 })
    const s = finance.summary()
    expect(s.months.map((x) => x.month)).toEqual(['2026-06', '2026-05'])
    expect(s.savedTotal).toBe(10_000)
    expect(() => finance.save(mov({ amount: 10.5 }))).toThrow()
    expect(() => finance.save(mov({ amount: 0 }))).toThrow()
  })

  it('editar no duplica y borrar quita', async () => {
    const { finance, mov } = await setup()
    const a = finance.save(mov({ amount: 500 }))
    finance.save({ ...a, amount: 700 })
    expect(finance.month('2026-06').movements).toMatchObject([{ id: a.id, amount: 700 }])
    finance.remove(a.id)
    expect(finance.month('2026-06').movements).toEqual([])
    expect(() => finance.remove(a.id)).toThrow()
  })

  it('otra moneda: baja el tipo del BCE de ese día y mientras no lo hay no se suma', async () => {
    const { finance, mov, urls } = await setup()
    // Domingo: vale el del viernes 12.
    finance.save(mov({ type: 'ingreso', amount: 12_500, currency: 'USD', date: '2026-06-14' }))
    expect(finance.summary()).toMatchObject({ missingRates: true })
    expect(finance.month('2026-06').totals.income).toBe(0)
    expect(await finance.refreshRates()).toBe(true)
    expect(urls).toEqual(['https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml'])
    expect(finance.month('2026-06').totals.income).toBe(10_000)
    expect(finance.summary().missingRates).toBe(false)
    // Ya está: no se vuelve a pedir.
    expect(await finance.refreshRates()).toBe(false)
    expect(urls).toHaveLength(1)
  })

  it('sin red el importe se ve igual y no falla nada', async () => {
    const { finance, mov } = await setup(null)
    finance.save(mov({ amount: 100, currency: 'USD' }))
    await expect(finance.refreshRates()).rejects.toThrow('sin red')
    expect(finance.month('2026-06').movements[0]).toMatchObject({ amount: 100, base: null })
  })

  it('los fijos se añaden una vez por mes, aunque el mes sea corto', async () => {
    const { finance, mov } = await setup()
    const { type, amount, currency, scope, category, id } = mov({ amount: 60_000 })
    const fixed = { type, amount, currency, scope, category, id, concept: 'Alquiler', day: 31 }
    finance.setSettings({ ...finance.settings(), fixed: [fixed] })
    expect(finance.month('2026-06').pendingFixed).toBe(1)
    expect(finance.addFixed('2026-06')).toBe(1)
    expect(finance.addFixed('2026-06')).toBe(0)
    expect(finance.month('2026-06').movements).toMatchObject([
      { date: '2026-06-30', concept: 'Alquiler' },
    ])
    expect(fixedDate('2028-02', 31)).toBe('2028-02-29')
  })

  it('el aviso: del mes anterior, desde el día elegido y hasta que se repasa', async () => {
    const { vault, finance, setNow } = await setup()
    const sent: string[] = []
    const platform = { notify: (_: string, body: string) => sent.push(body) } as unknown as Platform
    let now = new Date('2026-06-15T10:00:00Z')
    const go = (iso: string) => {
      now = new Date(iso)
      setNow(iso)
    }
    const notifier = new Notifier(
      vault,
      platform,
      () => finance.pending(),
      () => now,
    )
    // Sin haber entrado nunca en Finanzas no molesta.
    notifier.check()
    expect(sent).toEqual([])
    finance.summary()
    expect(finance.pending()).toBeNull()
    go('2026-07-01T10:00:00Z')
    expect(finance.pending()).toBe('2026-06')
    notifier.check()
    notifier.check()
    expect(sent).toEqual(['Toca apuntar lo ingresado y lo gastado el mes pasado.'])
    go('2026-07-02T10:00:00Z')
    notifier.check()
    expect(sent).toHaveLength(2)
    finance.setDone('2026-06', true)
    go('2026-07-03T10:00:00Z')
    notifier.check()
    expect(sent).toHaveLength(2)
    finance.setSettings({ ...finance.settings(), remindDay: 5 })
    go('2026-08-04T10:00:00Z')
    expect(finance.pending()).toBeNull()
    go('2026-08-05T10:00:00Z')
    expect(finance.pending()).toBe('2026-07')
    finance.setSettings({ ...finance.settings(), remind: false })
    expect(finance.pending()).toBeNull()
  })

  it('el CSV: separador «;», coma decimal y sin fórmulas', async () => {
    const { finance, mov } = await setup()
    finance.save(mov({ amount: 123_456, concept: '=SUMA(A1)', category: 'a;b' }))
    const [head, row] = finance.exportCsv().slice(1).split('\r\n')
    expect(head).toBe('Fecha;Tipo;Importe;Moneda;Importe (EUR);De quién;Categoría;Concepto')
    expect(row).toBe(`10/06/2026;gasto;1234,56;EUR;1234,56;Personal;"a;b";'=SUMA(A1)`)
  })

  it('cuentas sueltas', async () => {
    const { vault } = await setup()
    expect(percentOf(333, 20)).toBe(67)
    expect(parseEcbXml(XML).map((d) => d.date)).toEqual(['2026-06-11', '2026-06-12'])
    expect(convertCents(vault.sqlite, 100, 'USD', 'EUR', '2026-06-12')).toBeNull()
    const m = (saved: number) => ({ month: 'x', income: 0, expense: 0, saved, left: 0, count: 1 })
    expect(monthsToGoal(1000, 5000, [m(1000), m(1000)])).toBe(4)
    expect(monthsToGoal(5000, 5000, [])).toBe(0)
    expect(monthsToGoal(0, 5000, [m(0), m(0)])).toBeNull()
    expect(pendingMonth('2026-01-10', { remind: true, remindDay: 1 }, '2025-12', () => false)).toBe(
      '2025-12',
    )
  })
})
