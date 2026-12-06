import { familyIds, type FamilyId } from './families.js'
import type { Palette } from './types.js'

/**
 * Perfil visual do espaço. Tudo tem valor inicial tirado do que já está cadastrado (cor do
 * painel/site, tipo do espaço, categorias); a dona só ajusta se quiser.
 */
export type VisualIdentity = {
  primary: string
  secondary: string
  accent: string
  intensity: 'soft' | 'balanced' | 'vivid'
  typography: 'auto' | 'serif' | 'sans' | 'condensed' | 'script' | 'alternative'
  sophistication: 'casual' | 'balanced' | 'premium'
  boldness: 'calm' | 'balanced' | 'bold'
  textAmount: 'little' | 'medium'
  photos: 'people' | 'details' | 'auto' | 'none'
  geometry: 'little' | 'medium' | 'strong'
  families: FamilyId[]
  tone: string
  avoid: string[]
}

export type SavedVisual = Partial<VisualIdentity>

/** Base palettes of the space themes: primary, secondary, accent. */
export const themes: Record<string, [string, string, string]> = {
  rosa: ['#c8135f', '#7d0b42', '#ffd9e6'],
  grafite: ['#181b21', '#6d7785', '#e8e2d8'],
  violeta: ['#3b1a6e', '#8c6bd1', '#f4c45a'],
  dourado: ['#5a4016', '#c79f4b', '#f6ecd8'],
  esmeralda: ['#0c4a3e', '#3f9b83', '#f3e9d6'],
  azul: ['#10386b', '#4d8bd0', '#ffb55a'],
}

export const hex = (value: unknown): string | null =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null

export function mix(a: string, b: string, amount: number) {
  const channel = (color: string, at: number) => parseInt(color.slice(at, at + 2), 16)
  return `#${[1, 3, 5]
    .map((at) =>
      Math.round(channel(a, at) * (1 - amount) + channel(b, at) * amount)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

const alternative = /tatu|tattoo|piercing|barbear|barber/i

export function resolveIdentity(source: {
  name: string
  kind: string
  theme: string
  brandColor?: string | null
  categories: string[]
  voice?: string
  saved?: SavedVisual
}): VisualIdentity {
  const isAlternative = alternative.test(`${source.name} ${source.categories.join(' ')}`)
  const [themePrimary, themeSecondary, themeAccent] = themes[source.theme] ?? themes.rosa!
  const brand = hex(source.brandColor)
  const saved = source.saved ?? {}
  const primary = hex(saved.primary) ?? brand ?? themePrimary
  const defaults: VisualIdentity = {
    primary,
    secondary: brand || saved.primary ? mix(primary, '#000000', 0.45) : themeSecondary,
    accent: brand || saved.primary ? mix(primary, '#ffffff', 0.82) : themeAccent,
    intensity: 'vivid',
    typography: isAlternative ? 'alternative' : 'auto',
    sophistication: source.kind === 'spa' || source.kind === 'clinica' ? 'premium' : 'balanced',
    boldness: isAlternative ? 'bold' : 'balanced',
    textAmount: 'little',
    photos: 'auto',
    geometry: 'medium',
    families: isAlternative ? ['urban_alternative'] : [],
    tone: source.voice || 'Acolhedor',
    avoid: [],
  }
  const pick = <K extends keyof VisualIdentity>(key: K): VisualIdentity[K] =>
    (saved[key] as VisualIdentity[K] | undefined) ?? defaults[key]
  return {
    primary,
    secondary: hex(saved.secondary) ?? defaults.secondary,
    accent: hex(saved.accent) ?? defaults.accent,
    intensity: pick('intensity'),
    typography: pick('typography'),
    sophistication: pick('sophistication'),
    boldness: pick('boldness'),
    textAmount: pick('textAmount'),
    photos: pick('photos'),
    geometry: pick('geometry'),
    families: saved.families?.filter((id) => familyIds.includes(id)) ?? defaults.families,
    tone: saved.tone || defaults.tone,
    avoid: saved.avoid ?? [],
  }
}

export function paletteOf(identity: VisualIdentity): Palette {
  return {
    primary: identity.primary,
    secondary: identity.secondary,
    accent: identity.accent,
    dark: mix(identity.primary, '#0b0708', 0.82),
    light: mix(identity.primary, '#fffaf5', 0.94),
  }
}
