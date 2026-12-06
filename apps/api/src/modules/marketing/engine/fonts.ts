import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as fontkit from 'fontkit'
import type { Font } from 'fontkit'

import type { FontPair } from './families.js'
import type { TextRole } from './types.js'

/** Fontes OFL empacotadas (@fontsource): o texto vira vetor, sem depender de fontes do servidor. */
const require = createRequire(import.meta.url)
const cache = new Map<string, Font>()

type Face = [family: string, weight: number, style?: 'italic']

export function font([family, weight, style]: Face): Font {
  const key = `${family}-latin-${weight}-${style ?? 'normal'}`
  let loaded = cache.get(key)
  if (!loaded) {
    const path = require.resolve(`@fontsource/${family}/files/${key}.woff`)
    loaded = fontkit.create(readFileSync(path)) as Font
    cache.set(key, loaded)
  }
  return loaded
}

type Pair = { display: Face; accent: Face; strong: Face; body: Face }

const pairs: Record<FontPair, Pair> = {
  editorial_serif: {
    display: ['dm-serif-display', 400],
    accent: ['dm-serif-display', 400, 'italic'],
    strong: ['manrope', 800],
    body: ['manrope', 500],
  },
  luxury_serif: {
    display: ['playfair-display', 500],
    accent: ['playfair-display', 400, 'italic'],
    strong: ['montserrat', 600],
    body: ['montserrat', 400],
  },
  impact_condensed: {
    display: ['anton', 400],
    accent: ['anton', 400],
    strong: ['montserrat', 800],
    body: ['montserrat', 600],
  },
  geometric_bold: {
    display: ['montserrat', 900],
    accent: ['montserrat', 400],
    strong: ['montserrat', 800],
    body: ['montserrat', 500],
  },
  soft_script: {
    display: ['dm-serif-display', 400],
    accent: ['great-vibes', 400],
    strong: ['manrope', 800],
    body: ['manrope', 500],
  },
  modern_clean: {
    display: ['manrope', 800],
    accent: ['manrope', 500],
    strong: ['manrope', 800],
    body: ['manrope', 500],
  },
  tattoo_gothic: {
    display: ['pirata-one', 400],
    accent: ['oswald', 600],
    strong: ['oswald', 700],
    body: ['oswald', 400],
  },
  street_marker: {
    display: ['oswald', 700],
    accent: ['permanent-marker', 400],
    strong: ['oswald', 700],
    body: ['oswald', 400],
  },
  tall_poster: {
    display: ['bebas-neue', 400],
    accent: ['playfair-display', 400, 'italic'],
    strong: ['manrope', 800],
    body: ['manrope', 500],
  },
}

export function faceFor(pair: FontPair, role: TextRole): Font {
  const set = pairs[pair]
  if (role === 'headline') return font(set.display)
  if (role === 'accent') return font(set.accent)
  if (role === 'price' || role === 'discount' || role === 'cta' || role === 'date')
    return font(set.strong)
  if (role === 'kicker') return font(set.strong)
  return font(set.body)
}

export function textWidth(face: Font, value: string, size: number, tracking = 0) {
  const run = face.layout(value)
  return (
    (run.advanceWidth / face.unitsPerEm) * size + Math.max(0, value.length - 1) * tracking * size
  )
}

/** SVG path data of one line, with its left edge at x and baseline at y. */
export function textPath(
  face: Font,
  value: string,
  size: number,
  x: number,
  y: number,
  tracking = 0,
) {
  const run = face.layout(value)
  const scale = size / face.unitsPerEm
  let pen = x
  const parts: string[] = []
  run.glyphs.forEach((glyph, index) => {
    const position = run.positions[index]!
    const d = glyph.path
      .scale(scale, -scale)
      .translate(pen + position.xOffset * scale, y - position.yOffset * scale)
      .toSVG()
    if (d) parts.push(d)
    pen += position.xAdvance * scale + tracking * size
  })
  return parts.join('')
}
