import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Diálogo: se cierra con Escape o al pulsar fuera. */
export function Dialog({
  title,
  onClose,
  children,
  wide = false,
  testId,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  testId?: string
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  // Fuera de la página: así nada de alrededor lo recorta ni lo tapa.
  return createPortal(
    <>
      <div className="overlay" onClick={onClose} />
      <div
        className={`dialog dialog-scroll${wide ? ' dialog-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
      >
        <h2>{title}</h2>
        {children}
      </div>
    </>,
    document.body,
  )
}
