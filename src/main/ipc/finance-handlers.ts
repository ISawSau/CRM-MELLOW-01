import { writeFileSync } from 'node:fs'
import { t } from '@shared/i18n'
import type { FinanceService } from '../finance/finance-service'
import type { Platform } from '../platform'
import type { IpcHandlers } from './run'

type FinanceChannel = Extract<keyof IpcHandlers, `finance:${string}`>
export type FinanceHandlers = Pick<IpcHandlers, FinanceChannel>

/** Finanzas (fase 18, D-138). */
export function createFinanceHandlers(
  finance: FinanceService,
  platform: Platform,
): FinanceHandlers {
  return {
    'finance:summary': ({ scope }) => finance.summary(scope),
    'finance:month': ({ month, scope }) => finance.month(month, scope),
    'finance:save': (m) => finance.save(m),
    'finance:remove': ({ id }) => finance.remove(id),
    'finance:setDone': ({ month, done }) => finance.setDone(month, done),
    'finance:addFixed': ({ month }) => finance.addFixed(month),
    'finance:settings': () => finance.settings(),
    'finance:setSettings': (s) => finance.setSettings(s),
    'finance:refreshRates': () => finance.refreshRates().catch(() => false),
    'finance:subscriptions': () => finance.subscriptions(),
    'finance:saveSubscription': (x) => finance.saveSubscription(x),
    'finance:removeSubscription': ({ id }) => finance.removeSubscription(id),
    'finance:previewImport': ({ rows, scope }) => finance.previewImport(rows, scope),
    'finance:importMovements': ({ movements }) => finance.importMovements(movements),
    // Exportar es una acción explícita: el archivo va donde elija el usuario.
    'finance:exportCsv': async () => {
      const csv = finance.exportCsv()
      const path = await platform.saveAs({
        title: t('Exportar movimientos'),
        defaultName: 'finanzas.csv',
        folder: 'documents',
        buttonLabel: t('Exportar'),
        filters: [{ name: 'CSV (Excel)', extensions: ['csv'] }],
      })
      if (!path) return null
      writeFileSync(path, csv, 'utf8')
      return platform.delivered(path)
    },
  }
}
