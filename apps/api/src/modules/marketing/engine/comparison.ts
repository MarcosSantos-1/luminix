import sharp, { type OverlayOptions } from 'sharp'
import type { Direction } from './types.js'
import { font, textPath, textWidth } from './fonts.js'

// The model selects layout and colors. No generated pixels can replace a clinical result.
export async function comparisonImage(
  before: Buffer,
  after: Buffer,
  title: string,
  style: Direction['comparison'],
) {
  const stacked = style?.layout === 'stacked'
  const background =
    style && /^#[0-9a-f]{6}$/i.test(style.background) ? style.background : '#FAF6F2'
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ]
  const ink = 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#201E22' : '#FFFFFF'
  const top = style?.titlePosition === 'bottom' ? 44 : 228
  const width = stacked ? 992 : 488
  const height = stacked ? 530 : 1076
  const layers: OverlayOptions[] = []
  const face = font(style?.serif ? ['dm-serif-display', 400] : ['manrope', 800])
  const size = Math.min(style?.smallTitle ? 52 : 82, 940 / Math.max(1, textWidth(face, title, 1)))
  const x = (1080 - textWidth(face, title, size)) / 2
  let paths = textPath(face, title, size, x, (top === 44 ? 1230 : 124) + size * 0.34)
  const label = font(['manrope', 800])
  for (const [i, photo] of [before, after].entries()) {
    const left = 44 + (stacked ? 0 : i * 504)
    const y = top + (stacked ? i * 546 : 0)
    const h = height - (style?.labels ? 56 : 0)
    const input = await sharp(photo)
      .rotate()
      .resize(width, h, { fit: 'contain', background })
      .png()
      .toBuffer()
    layers.push({ input, left, top: y })
    if (style?.labels) {
      const word = i ? 'Depois' : 'Antes'
      paths +=
        ' ' + textPath(label, word, 32, left + (width - textWidth(label, word, 32)) / 2, y + h + 38)
    }
  }
  layers.push({
    input: Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><path fill="${ink}" d="${paths}"/></svg>`,
    ),
  })
  return sharp({ create: { width: 1080, height: 1350, channels: 3, background } })
    .composite(layers)
    .webp({ quality: 95 })
    .toBuffer()
}
