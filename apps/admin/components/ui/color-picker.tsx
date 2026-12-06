'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import './color-picker.css'

type Hsv = { h: number; s: number; v: number }

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))

export const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value)

function toHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [
    number,
    number,
    number,
  ]
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  let h = 0
  if (delta) {
    if (max === r) h = ((g - b) / delta) % 6
    else if (max === g) h = (b - r) / delta + 2
    else h = (r - g) / delta + 4
  }
  return { h: (h * 60 + 360) % 360, s: max ? delta / max : 0, v: max }
}

function toHex({ h, s, v }: Hsv) {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6
    const value = v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${channel(5)}${channel(3)}${channel(1)}`
}

/**
 * Seletor de cor do painel (sem o seletor nativo do navegador): área de saturação/brilho,
 * faixa de matiz e o código exato. Funciona com mouse, toque e teclado (setas).
 */
export function ColorPicker({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (hex: string) => void
}) {
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(isHex(value) ? value : '#c8135f'))
  const [text, setText] = useState(value)
  const last = useRef(value)

  // A value set from outside (a theme) moves the handles too.
  useEffect(() => {
    if (value === last.current || !isHex(value)) return
    last.current = value
    setHsv(toHsv(value))
    setText(value)
  }, [value])

  const commit = (next: Hsv) => {
    setHsv(next)
    const hex = toHex(next)
    last.current = hex
    setText(hex)
    onChange(hex)
  }

  const fromArea = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    commit({
      h: hsv.h,
      s: clamp((event.clientX - box.left) / box.width),
      v: clamp(1 - (event.clientY - box.top) / box.height),
    })
  }
  const fromHue = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    commit({ ...hsv, h: clamp((event.clientX - box.left) / box.width) * 359.9 })
  }
  const capture = (event: PointerEvent<HTMLDivElement>) =>
    event.currentTarget.setPointerCapture(event.pointerId)
  const keys = (event: KeyboardEvent, kind: 'area' | 'hue') => {
    const step = event.shiftKey ? 0.1 : 0.02
    const map: Record<string, Partial<Hsv>> = kind === 'hue'
      ? {
          ArrowLeft: { h: (hsv.h - step * 360 + 360) % 360 },
          ArrowRight: { h: (hsv.h + step * 360) % 360 },
        }
      : {
          ArrowLeft: { s: clamp(hsv.s - step) },
          ArrowRight: { s: clamp(hsv.s + step) },
          ArrowUp: { v: clamp(hsv.v + step) },
          ArrowDown: { v: clamp(hsv.v - step) },
        }
    const patch = map[event.key]
    if (!patch) return
    event.preventDefault()
    commit({ ...hsv, ...patch })
  }

  return (
    <div className="lx-color" role="group" aria-label={label}>
      <div
        className="lx-color-area"
        style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
        role="slider"
        tabIndex={0}
        aria-label={`${label}: saturação e brilho`}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={toHex(hsv)}
        onPointerDown={(event) => {
          capture(event)
          fromArea(event)
        }}
        onPointerMove={(event) => event.buttons && fromArea(event)}
        onKeyDown={(event) => keys(event, 'area')}
      >
        <span
          className="lx-color-handle"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            background: toHex(hsv),
          }}
        />
      </div>
      <div
        className="lx-color-hue"
        role="slider"
        tabIndex={0}
        aria-label={`${label}: tom`}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        onPointerDown={(event) => {
          capture(event)
          fromHue(event)
        }}
        onPointerMove={(event) => event.buttons && fromHue(event)}
        onKeyDown={(event) => keys(event, 'hue')}
      >
        <span
          className="lx-color-handle"
          style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }}
        />
      </div>
      <div className="lx-color-code">
        <span className="lx-color-swatch" style={{ background: toHex(hsv) }} aria-hidden />
        <input
          aria-label={`${label}: código`}
          value={text}
          maxLength={7}
          spellCheck={false}
          onChange={(event) => {
            let next = event.target.value.trim()
            if (next && !next.startsWith('#')) next = `#${next}`
            setText(next)
            if (isHex(next)) {
              last.current = next.toLowerCase()
              setHsv(toHsv(next))
              onChange(next.toLowerCase())
            }
          }}
          onBlur={() => setText(toHex(hsv))}
        />
      </div>
    </div>
  )
}
