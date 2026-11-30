/**
 * Palettes of the client area (portal /cliente). The first six are the space themes (same as the
 * public site); the rest exist only in the client area for now. `deep`/`accent`/`light`/`muted`
 * are the four brand tokens the portal swaps (see apps/web/app/cliente/cliente.css).
 * The API keeps the same ids in `clientAppThemes` (apps/api clinics routes) and in the 0082 check.
 */
export const clientThemes = [
  {
    id: 'rosa',
    label: 'Rosa',
    deep: '#780033',
    accent: '#b31b58',
    light: '#fbeaf1',
    muted: '#745d69',
  },
  {
    id: 'grafite',
    label: 'Grafite',
    deep: '#0d0f13',
    accent: '#445061',
    light: '#edf0f3',
    muted: '#606770',
  },
  {
    id: 'violeta',
    label: 'Violeta',
    deep: '#210a45',
    accent: '#7144a3',
    light: '#f0eafa',
    muted: '#6e627c',
  },
  {
    id: 'dourado',
    label: 'Dourado',
    deep: '#30200b',
    accent: '#86601e',
    light: '#f9f0dc',
    muted: '#786e58',
  },
  {
    id: 'esmeralda',
    label: 'Esmeralda',
    deep: '#042c26',
    accent: '#216e58',
    light: '#e6f3ed',
    muted: '#536d64',
  },
  {
    id: 'azul',
    label: 'Azul',
    deep: '#071e3b',
    accent: '#2c629d',
    light: '#eaf1fa',
    muted: '#596e85',
  },
  {
    id: 'salmao',
    label: 'Salmão',
    deep: '#6b2a1c',
    accent: '#c4553f',
    light: '#fdece6',
    muted: '#7a625b',
  },
  {
    id: 'coral',
    label: 'Coral',
    deep: '#6e1f22',
    accent: '#d2484f',
    light: '#fde9ea',
    muted: '#7b5f60',
  },
  {
    id: 'blush',
    label: 'Rosa-bebê',
    deep: '#6d2944',
    accent: '#c25a83',
    light: '#fdf0f5',
    muted: '#7c6670',
  },
  {
    id: 'pink',
    label: 'Pink',
    deep: '#6a0b3f',
    accent: '#d6247f',
    light: '#fde7f2',
    muted: '#7a5a6b',
  },
  {
    id: 'lilas',
    label: 'Lilás',
    deep: '#3b2056',
    accent: '#9161b8',
    light: '#f5eefb',
    muted: '#72667e',
  },
  {
    id: 'nude',
    label: 'Nude',
    deep: '#4a3127',
    accent: '#9a6b55',
    light: '#f8efe9',
    muted: '#7a6c64',
  },
  {
    id: 'terracota',
    label: 'Terracota',
    deep: '#4f1f0f',
    accent: '#a9502c',
    light: '#f9ebe3',
    muted: '#7a655b',
  },
  {
    id: 'vinho',
    label: 'Vinho',
    deep: '#3d0716',
    accent: '#8c1d3a',
    light: '#f8e8ec',
    muted: '#735b62',
  },
  {
    id: 'turquesa',
    label: 'Turquesa',
    deep: '#06363a',
    accent: '#1c8189',
    light: '#e4f4f4',
    muted: '#56706f',
  },
  {
    id: 'oliva',
    label: 'Oliva',
    deep: '#2b3014',
    accent: '#6a7535',
    light: '#f1f3e3',
    muted: '#686c58',
  },
] as const

export type ClientThemeId = (typeof clientThemes)[number]['id']

export function isClientTheme(value: unknown): value is ClientThemeId {
  return clientThemes.some((theme) => theme.id === value)
}

/** Most services the manager can pin to the top of the client area home. */
export const clientHomeServicesMax = 6
