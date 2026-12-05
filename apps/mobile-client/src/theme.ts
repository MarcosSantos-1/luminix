import { clientThemes } from '@luminix/contracts/client-theme'

// The space themes are the ones of the web client area (packages/contracts). Only the four brand
// tokens change per space; neutrals, radii and type stay fixed. `luminix` is the app's own.
export type Palette = { deep: string; accent: string; light: string; muted: string }

export const palettes: Record<string, Palette> = {
  luminix: { deep: '#5a0b2e', accent: '#d8165f', light: '#fde8f0', muted: '#7a5a68' },
  ...Object.fromEntries(
    clientThemes.map(({ id, deep, accent, light, muted }) => [id, { deep, accent, light, muted }]),
  ),
}

export function paletteFor(theme: string | null | undefined): Palette {
  return palettes[theme ?? 'luminix'] ?? palettes.luminix
}

export const colors = {
  bg: '#f7f4f6',
  card: '#ffffff',
  ink: '#17171c',
  line: 'rgba(23,23,28,0.09)',
  danger: '#b3261e',
  ok: '#14613a',
  okBg: '#dff3e6',
}

export const fonts = {
  display: 'Outfit_700Bold',
  displayMedium: 'Outfit_600SemiBold',
  body: 'Figtree_500Medium',
  bodyBold: 'Figtree_700Bold',
  bodySemi: 'Figtree_600SemiBold',
}

export const radius = { card: 26, field: 16, button: 18, pill: 999 }

export const shadow = {
  shadowColor: '#17171c',
  shadowOpacity: 0.11,
  shadowRadius: 18,
  shadowOffset: { width: 0, height: 10 },
  elevation: 4,
}

/** Luminix brand (logo pétala): vinho profundo ao rosa vivo. */
export const brand = {
  wine: '#3b0a20',
  wineDeep: '#24040f',
  berry: '#7d0f3c',
  pink: '#e0115f',
  pinkSoft: '#ff6fa3',
  blush: '#fde8f0',
}

/** `amount` of `other` into `color` (both #rrggbb). */
function mix(color: string, other: string, amount: number) {
  const part = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16)
  return `#${[1, 3, 5]
    .map((at) =>
      Math.round(part(color, at) * (1 - amount) + part(other, at) * amount)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/** The site's dark fill (`--deep-grad`): light from the accent, ending darker. */
export const deepFill = (palette: Palette) => ({
  backgroundColor: palette.deep,
  experimental_backgroundImage: `linear-gradient(140deg, ${mix(palette.deep, palette.accent, 0.55)} 0%, ${palette.deep} 55%, ${mix(palette.deep, '#000000', 0.22)} 100%)`,
})

/** The site's vivid fill (`--accent-grad`), for icons and actions. White goes on top. */
export const accentFill = (palette: Palette) => ({
  backgroundColor: palette.accent,
  experimental_backgroundImage: `linear-gradient(140deg, ${mix(palette.accent, '#ffffff', 0.12)} 0%, ${palette.accent} 50%, ${mix(palette.accent, palette.deep, 0.35)} 100%)`,
})
