'use client'

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { money, shortDateBr } from './format'

/**
 * Peças dos Relatórios: um único balão de detalhes (mouse, toque e teclado), o gráfico dia a dia
 * com escala e o mapa de horários.
 */
type TipContent = { title: string; rows: { label: string; value: string; color?: string }[] }
type Bind = (content: TipContent) => {
  tabIndex: number
  onPointerEnter: (event: PointerEvent<Element>) => void
  onPointerDown: (event: PointerEvent<Element>) => void
  onPointerLeave: (event: PointerEvent<Element>) => void
  onFocus: (event: FocusEvent<Element>) => void
  onBlur: () => void
  'aria-label': string
}

const TipContext = createContext<Bind | null>(null)
export const useTip = () => useContext(TipContext)!

export function TipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<{ x: number; y: number; content: TipContent } | null>(null)

  useEffect(() => {
    if (!tip) return
    const hide = () => setTip(null)
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [tip])

  const bind: Bind = (content) => {
    const show = (target: Element) => {
      const box = target.getBoundingClientRect()
      const half = 110
      const x = Math.min(window.innerWidth - half - 8, Math.max(half + 8, box.left + box.width / 2))
      setTip({ x, y: box.top, content })
    }
    return {
      tabIndex: 0,
      onPointerEnter: (event) => show(event.currentTarget),
      onPointerDown: (event) => show(event.currentTarget),
      // No toque o balão fica até tocar em outro lugar ou rolar a página.
      onPointerLeave: (event) => event.pointerType === 'mouse' && setTip(null),
      onFocus: (event) => show(event.currentTarget),
      onBlur: () => setTip(null),
      'aria-label': `${content.title}: ${content.rows.map((row) => `${row.label} ${row.value}`).join(', ')}`,
    }
  }

  return (
    <TipContext.Provider value={bind}>
      {children}
      {tip
        ? createPortal(
            <div
              className={`report-tip${tip.y < 150 ? ' is-below' : ''}`}
              style={{ left: tip.x, top: tip.y < 150 ? tip.y + 28 : tip.y - 8 }}
              role="tooltip"
            >
              <strong>{tip.content.title}</strong>
              {tip.content.rows.map((row) => (
                <span key={row.label}>
                  {row.color ? <i style={{ background: row.color }} /> : null}
                  {row.label}
                  <b>{row.value}</b>
                </span>
              ))}
            </div>,
            document.body,
          )
        : null}
    </TipContext.Provider>
  )
}

export const INCOME = '#2fbf71'
export const EXPENSE = '#f5762a'

export type Day = {
  day: string
  appointments: number
  incomeCents: number
  expenseCents?: number
}

const weekdayOf = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(`${iso}T12:00:00Z`),
  )

/** Round scale top: 1, 2, 5 × 10ⁿ. */
function niceTop(value: number) {
  if (value <= 4) return 4
  const unit = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 4, 5, 8, 10].map((step) => step * unit).find((top) => top >= value)!
}

const compact = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(
    cents / 100,
  )

export function DailyChart({ days, mode }: { days: Day[]; mode: 'appointments' | 'money' }) {
  const tip = useTip()
  const cash = mode === 'money'
  const peak = Math.max(
    0,
    ...days.map((row) =>
      cash ? Math.max(row.incomeCents, row.expenseCents ?? 0) : row.appointments,
    ),
  )
  const top = cash ? niceTop(peak / 100) * 100 : niceTop(peak)
  const label = (value: number) => (cash ? compact(value) : String(Math.round(value)))
  const every = Math.max(1, Math.ceil(days.length / 10))
  const height = (value: number) => `${value ? Math.max(2, (value / top) * 100) : 0}%`

  return (
    <div className="report-plot">
      <div className="report-axis" aria-hidden>
        {[1, 0.75, 0.5, 0.25, 0].map((step) => (
          <span key={step}>{label(top * step)}</span>
        ))}
      </div>
      <div className="report-area">
        <div className="report-grid-lines" aria-hidden>
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="report-days">
          {days.map((row, index) => (
            <div
              key={row.day}
              className="report-day"
              {...tip({
                title: `${weekdayOf(row.day)}, ${shortDateBr(row.day)}`,
                rows: [
                  { label: 'Atendimentos', value: String(row.appointments) },
                  { label: 'Entrou', value: money(row.incomeCents), color: INCOME },
                  { label: 'Saiu', value: money(row.expenseCents ?? 0), color: EXPENSE },
                ],
              })}
            >
              <span className="report-day-bars">
                {cash ? (
                  <>
                    <b style={{ height: height(row.incomeCents), background: INCOME }} />
                    <b style={{ height: height(row.expenseCents ?? 0), background: EXPENSE }} />
                  </>
                ) : (
                  <b className="is-single" style={{ height: height(row.appointments) }} />
                )}
              </span>
              <small>{index % every === 0 ? row.day.slice(8, 10) : ''}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

const shortDays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const longDays = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo']

/** Day × hour: the darker the square, the fuller that time usually is. */
export function Heatmap({ slots }: { slots: { weekday: number; hour: number; count: number }[] }) {
  const tip = useTip()
  if (!slots.length) return <p className="settings-muted">Sem atendimentos no período.</p>
  const first = Math.min(...slots.map((slot) => slot.hour))
  const last = Math.max(...slots.map((slot) => slot.hour))
  const hours = Array.from({ length: last - first + 1 }, (_, index) => first + index)
  const max = Math.max(...slots.map((slot) => slot.count))
  const count = (weekday: number, hour: number) =>
    slots.find((slot) => slot.weekday === weekday && slot.hour === hour)?.count ?? 0
  return (
    <>
      <div className="report-heat" style={{ ['--hours' as string]: hours.length }}>
        <span />
        {hours.map((hour) => (
          <small key={hour}>{hour}h</small>
        ))}
        {longDays.map((day, weekday) => (
          <div key={day} className="report-heat-row">
            <small>{shortDays[weekday]}</small>
            {hours.map((hour) => {
              const value = count(weekday, hour)
              return (
                <i
                  key={hour}
                  style={{ ['--level' as string]: `${value ? 22 + (value / max) * 78 : 0}%` }}
                  {...tip({
                    title: `${day}, ${hour}h`,
                    rows: [{ label: 'Atendimentos', value: String(value) }],
                  })}
                />
              )
            })}
          </div>
        ))}
      </div>
      <p className="settings-muted">
        Quadrados fortes são horários disputados; apagados são bons para uma promoção.
      </p>
    </>
  )
}
