import type { FamilyId, FontPair } from './families.js'

export const formatIds = ['square', 'portrait', 'story', 'banner'] as const
export type Format = (typeof formatIds)[number]

/** `generate` is the model size already in the final proportion: nothing is ever stretched. */
export const formats: Record<
  Format,
  {
    label: string
    generate: string
    width: number
    height: number
    safe: { top: number; right: number; bottom: number; left: number }
  }
> = {
  square: {
    label: 'Feed quadrado 1:1',
    generate: '1024x1024',
    width: 1080,
    height: 1080,
    safe: { top: 0.06, right: 0.06, bottom: 0.06, left: 0.06 },
  },
  portrait: {
    label: 'Feed vertical 4:5 e WhatsApp',
    generate: '1088x1360',
    width: 1080,
    height: 1350,
    safe: { top: 0.055, right: 0.065, bottom: 0.055, left: 0.065 },
  },
  story: {
    // Instagram and WhatsApp cover the top and bottom of a story with their own controls.
    label: 'Story 9:16',
    generate: '1152x2048',
    width: 1080,
    height: 1920,
    safe: { top: 0.115, right: 0.07, bottom: 0.13, left: 0.07 },
  },
  banner: {
    label: 'Banner do app 2:1',
    generate: '1536x768',
    width: 1600,
    height: 800,
    safe: { top: 0.07, right: 0.045, bottom: 0.07, left: 0.045 },
  },
}

export const colorRoles = [
  'primary',
  'secondary',
  'accent',
  'dark',
  'light',
  'white',
  'black',
] as const
export type ColorRole = (typeof colorRoles)[number]
export type Palette = Record<'primary' | 'secondary' | 'accent' | 'dark' | 'light', string>

export const textRoles = [
  'kicker',
  'headline',
  'accent',
  'subtitle',
  'price',
  'oldPrice',
  'discount',
  'date',
  'cta',
  'contact',
  'brand',
] as const
export type TextRole = (typeof textRoles)[number]
export type Content = Partial<Record<TextRole, string>>

export type TextItem = {
  role: TextRole
  size: number
  color: ColorRole
  style: 'solid' | 'outline'
  upper: boolean
  backing: 'none' | 'pill' | 'block' | 'tag'
  backingColor: ColorRole
  gap: number
  rotate: number
  layer: 'back' | 'front'
}
export type Stack = {
  x: number
  y: number
  w: number
  anchor: 'top' | 'center' | 'bottom'
  align: 'left' | 'center' | 'right'
  items: TextItem[]
}
export const shapeTypes = [
  'rect',
  'circle',
  'halfcircle',
  'arch',
  'diagonal',
  'blob',
  'pill',
  'ring',
  'wave',
  'dots',
  'stripes',
] as const
export type Shape = {
  type: (typeof shapeTypes)[number]
  layer: 'back' | 'front'
  x: number
  y: number
  w: number
  h: number
  color: ColorRole
  opacity: number
  rotate: number
}
export type Layout = {
  fontPair: FontPair
  background: ColorRole
  photo: {
    treatment: 'full' | 'framed' | 'cutout'
    x: number
    y: number
    w: number
    h: number
    mask: 'none' | 'arch' | 'circle' | 'rounded' | 'wave'
    focus: 'center' | 'top' | 'bottom' | 'left' | 'right'
  }
  shapes: Shape[]
  scrim: {
    side: 'none' | 'top' | 'bottom' | 'left' | 'right'
    color: ColorRole
    extent: number
    strength: number
  }
  stacks: Stack[]
  logo: { show: boolean; x: number; y: number; size: number }
  texture: 'none' | 'grain'
}

export type Copy = {
  kicker: string
  headline: string[]
  accent: string
  subtitle: string
  cta: string
  caption: string
  whatsappMessage: string
  hashtags: string[]
}

export type Piece = {
  format: Format
  imageBrief: string
  layout: Layout
}

export type Direction = {
  comparison?: {
    layout: 'stacked' | 'side'
    finish: 'arch' | 'soft' | 'editorial'
    accent: string
    background: string
    titlePosition: 'top' | 'bottom'
    labels: boolean
    showBrand: boolean
    showCta: boolean
    serif: boolean
    smallTitle: boolean
  }
  concept: {
    name: string
    idea: string
    audience: string
    opportunity: string
    approach: string
  }
  copy: Copy
  family: FamilyId
  mode: 'integral' | 'hybrid'
  referenceIds: string[]
  artDirection: {
    composition: string
    typography: string
    photography: string
    colorUse: string
    textures: string
    geometry: string
    lighting: string
  }
  pieces: Piece[]
}

export const objectives = [
  'service',
  'promotion',
  'booking',
  'seasonal',
  'institutional',
  'product',
  'free',
] as const
export type Objective = (typeof objectives)[number]
