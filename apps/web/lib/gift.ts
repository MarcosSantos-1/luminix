import type { GiftView } from './client-app/types'

// Presente (ADR-049): what the gift page and its link preview read on the server. The preview
// never marks the gift as opened (WhatsApp reads it before anyone taps).

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'https://luminix-api.fly.dev').replace(
  /\/$/,
  '',
)

export const giftTokenPattern = /^[A-Za-z0-9_-]{43}$/

export async function loadGift(token: string): Promise<GiftView | null> {
  if (!giftTokenPattern.test(token)) return null
  try {
    const response = await fetch(`${API_URL}/client/gift-links/${token}`, {
      next: { revalidate: 120 },
    })
    return response.ok ? ((await response.json()) as GiftView) : null
  } catch {
    return null
  }
}

/** Strong colors of the space's theme (no pastels: white text on its gradient). */
export const giftPalettes: Record<string, { deep: string; accent: string; glow: string }> = {
  rosa: { deep: '#a8105a', accent: '#d6246e', glow: '#ff7fb3' },
  grafite: { deep: '#0d0f13', accent: '#445061', glow: '#8d9bb0' },
  violeta: { deep: '#210a45', accent: '#7144a3', glow: '#b48cf0' },
  dourado: { deep: '#30200b', accent: '#86601e', glow: '#e6b45c' },
  esmeralda: { deep: '#042c26', accent: '#216e58', glow: '#5fd1a8' },
  azul: { deep: '#071e3b', accent: '#2c629d', glow: '#6fb0f2' },
}
export const giftPalette = (theme: string | null | undefined) =>
  giftPalettes[theme ?? ''] ?? giftPalettes.rosa

/** "3 sessões de Limpeza de pele" or the combo's services. */
export function giftContents(gift: GiftView) {
  const { package: pack } = gift
  if (pack.kind === 'service') return pack.name
  if (pack.kind === 'combo')
    return `${pack.sessions} ${pack.sessions === 1 ? 'visita' : 'visitas'} com ${pack.items
      .map((item) => item.name)
      .join(' + ')}`
  return pack.items
    .map((item) => `${item.sessions} ${item.sessions === 1 ? 'sessão' : 'sessões'} de ${item.name}`)
    .join(' · ')
}
