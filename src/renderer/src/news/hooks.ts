import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { call, subscribe } from '../lib/ipc'

/** Las noticias guardadas; al entrar mira si hay algo nuevo (como mucho cada 20 minutos). */
export function useNews() {
  const qc = useQueryClient()
  useEffect(
    () => subscribe('news:changed', () => void qc.invalidateQueries({ queryKey: ['news'] })),
    [qc],
  )
  useEffect(() => {
    void call('news:refresh', { force: false }).catch(() => {})
  }, [])
  return useQuery({ queryKey: ['news', 'list'], queryFn: () => call('news:list') }).data
}
