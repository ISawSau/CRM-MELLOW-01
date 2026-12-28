import { useState } from 'react'

/** Línea pequeña con la historia de un valor (sin ejes: el número va al lado). */
export function Spark({
  points,
  label,
  height = 48,
  step = false,
}: {
  points: [string, number][]
  label: string
  height?: number
  /** En escalones: valores que cambian de golpe (tipos de interés). */
  step?: boolean
}) {
  const [now] = useState(() => Date.now())
  if (points.length < 2) return null
  const W = 240
  const pad = 3
  const values = points.map(([, v]) => v)
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  // Cada punto, en su fecha: los tipos cambian cuando quieren, no cada mes.
  const at = points.map(([d]) => Date.parse(d.length === 7 ? `${d}-01` : d))
  const from = at[0]!
  const to = step ? Math.max(now, at.at(-1)!) : at.at(-1)!
  const x = (i: number) => ((at[i]! - from) / (to - from || 1)) * W
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2)
  const d = values
    .map((v, i) =>
      i === 0
        ? `M0 ${y(v).toFixed(1)}`
        : step
          ? `H${x(i).toFixed(1)}V${y(v).toFixed(1)}`
          : `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`,
    )
    .join('')
    // Un valor en escalones sigue igual hasta hoy.
    .concat(step ? `H${W}` : '')
  return (
    <svg
      className="spark"
      viewBox={`0 0 ${W} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <path d={`${d}V${height}H0Z`} className="spark-area" />
      <path d={d} className="spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
