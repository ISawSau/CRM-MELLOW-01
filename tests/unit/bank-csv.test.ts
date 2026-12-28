import { describe, expect, it } from 'vitest'
import {
  applyMap,
  guessMap,
  hintCategory,
  merchant,
  readTable,
  toCents,
  toDate,
} from '@shared/bank-csv'

/** Lee un extracto entero como lo haría la app. */
function read(text: string) {
  const table = readTable(text)!
  const map = guessMap(table)!
  return applyMap(table, map).rows.map((r) => [r.date, r.concept, r.amount, r.currency])
}

describe('extractos de banco (D-145)', () => {
  it('importes de cualquier formato, en céntimos exactos', () => {
    const cases: [string, number | null][] = [
      ['1.234,56', 123_456],
      ['1,234.56', 123_456],
      ['-12,5', -1250],
      ['-12.50EUR', -1250],
      ['12,50-', -1250],
      ['(12.50)', -1250],
      ['+1.000', 100_000],
      ['1,000,000', 100_000_000],
      ['€ 3,10', 310],
      ['0,295', 30],
      ['1 234,56 €', 123_456],
      ['12/03/2026', null],
      ['ES12 3456', null],
      ['', null],
    ]
    for (const [raw, cents] of cases) expect(toCents(raw), raw).toBe(cents)
  })

  it('fechas: orden, año corto y días que no existen', () => {
    expect(toDate('03/04/2026', 'dma')).toBe('2026-04-03')
    expect(toDate('03/04/2026', 'mda')).toBe('2026-03-04')
    expect(toDate('2026-04-03 10:15:00', 'dma')).toBe('2026-04-03')
    expect(toDate('31-12-26', 'dma')).toBe('2026-12-31')
    expect(toDate('31/02/2026', 'dma')).toBeNull()
  })

  it('con datos de la cuenta antes de la tabla, y sin contar el saldo', () => {
    expect(
      read(`\ufeffCuenta;ES00 0000 0000;;
Titular;Persona Inventada;;

Fecha operación;Fecha valor;Concepto;Importe EUR;Saldo
03/12/2026;04/12/2026;COMPRA TARJ. 1234 MERCADONA;-45,30;1.000,00
01/12/2026;01/12/2026;TRANSFERENCIA DE CLIENTE;1.200,00;1.045,30`),
    ).toEqual([
      ['2026-12-03', 'COMPRA TARJ. 1234 MERCADONA', -4530, null],
      ['2026-12-01', 'TRANSFERENCIA DE CLIENTE', 120_000, null],
    ])
  })

  it('con «Más datos», moneda pegada y en catalán', () => {
    expect(
      read(`Data;Data valor;Moviment;Més dades;Import;Saldo
13/12/2026;13/12/2026;REBUT;LLUM I GAS;-60,10EUR;100,00EUR
14/12/2026;14/12/2026;NÒMINA;EMPRESA;1.500,00EUR;1.600,00EUR`),
    ).toMatchObject([
      ['2026-12-13', expect.stringContaining('REBUT'), -6010, null],
      ['2026-12-14', expect.stringContaining('NÒMINA'), 150_000, null],
    ])
  })

  it('estilo Revolut: comas, comillas, comisión y moneda aparte', () => {
    expect(
      read(`Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-12-01 09:00:00,2026-12-02 10:00:00,"Shopify, Inc.",-29.00,0.00,USD,COMPLETED,971.00
TOPUP,Current,2026-12-03 09:00:00,2026-12-03 09:00:01,Top-Up,100.00,0.00,EUR,COMPLETED,1071.00`),
    ).toEqual([
      ['2026-12-02', 'Shopify, Inc.', -2900, 'USD'],
      ['2026-12-03', 'Top-Up', 10_000, 'EUR'],
    ])
  })

  it('banco de EE. UU.: mes primero, y columnas de cargo y abono', () => {
    expect(
      read(`Transaction Date,Description,Debit,Credit,Balance
12/03/2026,GOOGLE ADS,150.25,,849.75
12/28/2026,STRIPE PAYOUT,,"2,000.00",2849.75`),
    ).toEqual([
      ['2026-12-03', 'GOOGLE ADS', -15_025, null],
      ['2026-12-28', 'STRIPE PAYOUT', 200_000, null],
    ])
  })

  it('sin cabecera, y lo que no es un extracto', () => {
    expect(read('28/12/2026;Panadería;-3,20;50,00\n27/12/2026;Cine;-9,00;53,20')).toEqual([
      ['2026-12-28', 'Panadería', -320, null],
      ['2026-12-27', 'Cine', -900, null],
    ])
    expect(readTable('hola;esto;no\nes;un;extracto')).toBeNull()
  })

  it('reconoce el comercio y propone categoría', () => {
    expect(merchant('COMPRA TARJ. 1234 MERCADONA 03/12')).toBe('mercadona')
    expect(hintCategory('COMPRA MERCADONA VALENCIA')).toBe('Comida')
    expect(hintCategory('GOOGLE ADS 123')).toBe('Publicidad')
    expect(hintCategory('GOOGLE WORKSPACE')).toBe('Herramientas')
    expect(hintCategory('Algo raro')).toBe('')
  })
})
