import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { Movement, Scope } from '@shared/finance'
import { formatCurrency } from '@shared/format'
import { call, subscribe } from '../lib/ipc'

export function useFinanceEvents(): void {
  const qc = useQueryClient()
  useEffect(
    () => subscribe('finance:changed', () => void qc.invalidateQueries({ queryKey: ['finance'] })),
    [qc],
  )
}

export function useFinanceSummary(scope: Scope | null = null) {
  return useQuery({
    queryKey: ['finance', 'summary', scope],
    queryFn: () => call('finance:summary', { scope }),
    placeholderData: keepPreviousData,
  })
}

export function useFinanceMonth(month: string, scope: Scope | null = null) {
  return useQuery({
    queryKey: ['finance', 'month', month, scope],
    queryFn: () => call('finance:month', { month, scope }),
    placeholderData: keepPreviousData,
  })
}

export function useFinanceSettings() {
  return useQuery({ queryKey: ['finance', 'settings'], queryFn: () => call('finance:settings') })
}

export const money = (cents: number, currency: string) => formatCurrency(cents / 100, currency)

/** «diciembre de 2026» */
export function monthLabel(month: string, locale: string, short = false): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Intl.DateTimeFormat(
    locale,
    short
      ? { month: 'short', timeZone: 'UTC' }
      : { month: 'long', year: 'numeric', timeZone: 'UTC' },
  ).format(new Date(Date.UTC(y, m - 1, 1)))
}

export const newId = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('')

/** Solo los campos que se guardan (sin el importe convertido). */
export function toMovement(m: Movement): Movement {
  const { id, date, type, amount, currency, scope, concept, category } = m
  return { id, date, type, amount, currency, scope, concept, category }
}
