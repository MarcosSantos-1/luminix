'use client'

import { useEffect, useRef, useState } from 'react'
import { MIN_AGE } from '@luminix/contracts/anamnesis'

const ROW = 40
const months = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]
const pad = (value: number) => String(value).padStart(2, '0')

/** One spinning column: scroll snaps to a row; a tap or the arrow keys also pick it. */
function Column({
  label,
  items,
  index,
  onPick,
}: {
  label: string
  items: string[]
  index: number
  onPick: (index: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const timer = useRef(0)
  useEffect(() => {
    const element = box.current
    if (element && Math.round(element.scrollTop / ROW) !== index) element.scrollTop = index * ROW
  }, [index, items.length])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const clamp = (next: number) => Math.max(0, Math.min(items.length - 1, next))
  const move = (next: number) =>
    box.current?.scrollTo({ top: clamp(next) * ROW, behavior: 'smooth' })

  return (
    <div
      ref={box}
      className="aw-wheel-column"
      tabIndex={0}
      role="spinbutton"
      aria-label={label}
      aria-valuenow={index}
      aria-valuemin={0}
      aria-valuemax={items.length - 1}
      aria-valuetext={items[index]}
      onScroll={(event) => {
        const top = event.currentTarget.scrollTop
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => onPick(clamp(Math.round(top / ROW))), 90)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        move(index + (event.key === 'ArrowDown' ? 1 : -1))
      }}
    >
      {items.map((item, position) => (
        <div
          key={item}
          data-active={position === index || undefined}
          onClick={() => move(position)}
        >
          {item}
        </div>
      ))}
    </div>
  )
}

/** Birth date with an iOS-like wheel (day, month, year), as in the manager panel. */
export function BirthDateField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const newest = new Date().getFullYear() - MIN_AGE
  const [year, month, day] = (value || '2000-01-01').split('-').map(Number)
  const days = new Date(year, month, 0).getDate()
  const years = Array.from({ length: 101 - MIN_AGE }, (_, i) => String(newest - i))
  const set = (y: number, m: number, d: number) =>
    onChange(`${y}-${pad(m)}-${pad(Math.min(d, new Date(y, m, 0).getDate()))}`)

  return (
    <div className="aw-field">
      <span className="aw-legend">{label}</span>
      <button
        type="button"
        className="aw-birth"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open)
          if (!open && !value) onChange('2000-01-01')
        }}
      >
        <span aria-hidden>🎂</span>
        {value ? `${day} de ${months[month - 1]} de ${year}` : 'Escolher a data'}
      </button>
      {open ? (
        <div className="aw-wheel">
          <div className="aw-wheel-columns">
            <Column
              label="Dia"
              items={Array.from({ length: days }, (_, i) => String(i + 1))}
              index={day - 1}
              onPick={(i) => set(year, month, i + 1)}
            />
            <Column
              label="Mês"
              items={months}
              index={month - 1}
              onPick={(i) => set(year, i + 1, day)}
            />
            <Column
              label="Ano"
              items={years}
              index={Math.max(0, years.indexOf(String(year)))}
              onPick={(i) => set(Number(years[i]), month, day)}
            />
          </div>
          <button type="button" className="aw-wheel-done" onClick={() => setOpen(false)}>
            Pronto
          </button>
        </div>
      ) : null}
    </div>
  )
}
