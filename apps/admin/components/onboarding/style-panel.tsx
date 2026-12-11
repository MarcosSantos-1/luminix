'use client'

import { Label, Slider } from '@heroui/react'
import {
  Blend,
  Copy,
  Droplets,
  Layers2,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Sun,
  X,
} from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { isPerfLite, setPerfMode } from '@/lib/performance'
import '@/components/manager/manager-appearance.css'

/*
 * Card style of the onboarding, adjustable on screen so the owner can pick the look that stays.
 * Once chosen, move the values into `desktopLook` / `mobileLook` and take the button out.
 */
type Look = {
  mode: 'glass' | 'white'
  opacity: number
  blur: number
  saturation: number
  edge: number
  /** Empty follows the space theme. */
  tint: string
}

const desktopLook: Look = {
  mode: 'glass',
  opacity: 46,
  blur: 20,
  saturation: 135,
  edge: 42,
  tint: '',
}
const mobileLook: Look = {
  mode: 'glass',
  opacity: 100,
  blur: 0,
  saturation: 100,
  edge: 40,
  tint: '',
}

const presets = [
  { label: 'Cristal', icon: Droplets, mode: 'glass', opacity: 18, blur: 10, edge: 70 },
  { label: 'Acetinado', icon: Blend, mode: 'glass', opacity: 46, blur: 20, edge: 42 },
  { label: 'Fosco', icon: Layers2, mode: 'glass', opacity: 78, blur: 30, edge: 28 },
  { label: 'Sólido', icon: Square, mode: 'glass', opacity: 100, blur: 0, edge: 40 },
  { label: 'Branco', icon: Sun, mode: 'white', opacity: 100, blur: 0, edge: 40 },
] as const

const controls = [
  { key: 'opacity', label: 'Opacidade', min: 10, max: 100, unit: '%' },
  { key: 'blur', label: 'Desfoque', min: 0, max: 40, unit: ' px' },
  { key: 'saturation', label: 'Saturação', min: 50, max: 180, unit: '%' },
  { key: 'edge', label: 'Brilho da borda', min: 0, max: 100, unit: '%' },
] as const

const key = 'luminix.onboarding.look.v1'
let temporary: string | null = null

function snapshot() {
  if (temporary !== null) return temporary
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function subscribe(notify: () => void) {
  window.addEventListener(key, notify)
  window.addEventListener('storage', notify)
  return () => {
    window.removeEventListener(key, notify)
    window.removeEventListener('storage', notify)
  }
}
function save(look: Look | null) {
  const raw = look ? JSON.stringify(look) : null
  try {
    if (raw) localStorage.setItem(key, raw)
    else localStorage.removeItem(key)
    temporary = null
  } catch {
    temporary = raw
  }
  window.dispatchEvent(new Event(key))
}
function parse(raw: string | null): Look | null {
  try {
    const item = JSON.parse(raw ?? 'null')
    const valid =
      item &&
      (item.mode === 'glass' || item.mode === 'white') &&
      typeof item.tint === 'string' &&
      controls.every(({ key }) => Number.isFinite(item[key]))
    return valid ? item : null
  } catch {
    return null
  }
}

const mobileQuery = '(max-width: 719px)'
function subscribeMobile(notify: () => void) {
  const media = window.matchMedia(mobileQuery)
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}

function useLook() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null)
  const mobile = useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(mobileQuery).matches,
    () => false,
  )
  const saved = parse(raw)
  return { look: saved ?? (mobile ? mobileLook : desktopLook), saved: saved !== null }
}

/** Paints the chosen look on <html>, so cards in drawers and dialogs follow it too. */
export function OnboardingLook() {
  const { look } = useLook()
  useEffect(() => {
    const root = document.documentElement
    root.dataset.obCards = look.mode
    const values: Record<string, string> = {
      '--ob-opacity': `${look.opacity}%`,
      '--ob-filter': look.blur ? `blur(${look.blur}px) saturate(${look.saturation}%)` : 'none',
      '--ob-edge': `${look.edge}%`,
    }
    if (look.tint) values['--ob-tint'] = look.tint
    for (const [name, value] of Object.entries(values)) root.style.setProperty(name, value)
    return () => {
      delete root.dataset.obCards
      for (const name of ['--ob-opacity', '--ob-filter', '--ob-edge', '--ob-tint'])
        root.style.removeProperty(name)
    }
  }, [look.mode, look.opacity, look.blur, look.saturation, look.edge, look.tint])
  return null
}

export function OnboardingStyleButton({ className }: { className: string }) {
  return (
    <button
      type="button"
      className={className}
      popoverTarget="ob-style-panel"
      title="Ajustar design"
      aria-label="Ajustar design"
    >
      <SlidersHorizontal aria-hidden />
    </button>
  )
}

/** Render once per screen; the buttons above open it. No backdrop: the page stays visible. */
export function OnboardingStylePanel() {
  const { look, saved } = useLook()
  const [lite, setLite] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the mode lives on <html>
    setLite(isPerfLite())
  }, [])
  const change = (patch: Partial<Look>) => {
    setCopied(false)
    save({ ...look, ...patch })
  }
  return (
    <div
      id="ob-style-panel"
      className="manager-glass-editor ob2-style-panel"
      popover="auto"
      role="dialog"
      aria-labelledby="ob-style-title"
    >
      <header>
        <SlidersHorizontal size={20} aria-hidden />
        <h2 id="ob-style-title">Ajustar design</h2>
        <button
          type="button"
          popoverTarget="ob-style-panel"
          popoverTargetAction="hide"
          aria-label="Fechar ajustes"
        >
          <X size={18} />
        </button>
      </header>
      <div className="manager-glass-presets" role="group" aria-label="Estilos dos cards">
        {presets.map(({ label, icon: Icon, mode, opacity, blur, edge }) => (
          <button
            key={label}
            type="button"
            aria-pressed={
              look.mode === mode &&
              look.opacity === opacity &&
              look.blur === blur &&
              look.edge === edge
            }
            onClick={() => change({ mode, opacity, blur, edge })}
          >
            <Icon size={17} aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div className="manager-glass-sliders">
        {controls.map(({ key, label, unit, min, max }) => (
          <Slider
            key={key}
            value={look[key]}
            minValue={min}
            maxValue={max}
            onChange={(number) => {
              if (typeof number === 'number') change({ [key]: number })
            }}
          >
            <div className="manager-glass-scale">
              <Label>{label}</Label>
              <Slider.Output>
                {look[key]}
                {unit}
              </Slider.Output>
            </div>
            <Slider.Track>
              <Slider.Fill />
              <Slider.Thumb />
            </Slider.Track>
          </Slider>
        ))}
      </div>
      <label className="manager-glass-color">
        Cor do vidro
        <input
          type="color"
          value={look.tint || '#b3246a'}
          onChange={(event) => change({ tint: event.target.value })}
        />
      </label>
      <label className="manager-glass-color manager-perf-toggle">
        <span>
          Modo leve
          <small>Menos efeitos, mais rapidez em celulares simples</small>
        </span>
        <input
          type="checkbox"
          checked={lite}
          onChange={(event) => {
            setPerfMode(event.target.checked ? 'lite' : 'full')
            setLite(event.target.checked)
          }}
        />
      </label>
      <div className="ob2-style-actions">
        <button
          className="manager-glass-reset"
          type="button"
          disabled={!saved}
          onClick={() => save(null)}
        >
          <RotateCcw size={15} aria-hidden />
          Restaurar padrão
        </button>
        <button
          className="manager-glass-reset"
          type="button"
          onClick={() => {
            const width = window.matchMedia(mobileQuery).matches ? 'celular' : 'desktop'
            void navigator.clipboard
              ?.writeText(`${width}: ${JSON.stringify(look)}`)
              .then(() => setCopied(true))
          }}
        >
          <Copy size={15} aria-hidden />
          {copied ? 'Copiado' : 'Copiar ajuste'}
        </button>
      </div>
    </div>
  )
}
