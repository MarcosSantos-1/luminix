import sharp, { type OverlayOptions } from 'sharp'
import type { Direction } from './types.js'
import { font, textPath, textWidth } from './fonts.js'

const svg = (body: string) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350">${body}</svg>`)
const hex = (s: string | undefined, fallback: string) =>
  s && /^#[\da-f]{6}$/i.test(s) ? s : fallback

// AI art is a separate layer. Neither original ever goes through a generative image edit.
export async function comparisonImage(
  before: Buffer,
  after: Buffer,
  title: string,
  style: Direction['comparison'],
  artwork: Buffer,
  brand: { logo: Buffer | null; name: string; cta: string; primary: string },
) {
  const stacked = style?.layout === 'stacked'
  const bottom = style?.titlePosition === 'bottom'
  const base = hex(style?.background, '#F7EBE5')
  const accent = hex(style?.accent, '#C2996C')
  const dark =
    [1, 3, 5].reduce(
      (n, i) => n + parseInt(base.slice(i, i + 2), 16) * (i === 3 ? 0.58 : i === 1 ? 0.3 : 0.12),
      0,
    ) < 148
  const primary = hex(brand.primary, '#893555')
  const shade =
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(parseInt(primary.slice(i, i + 2), 16) * 0.53)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  const ink = dark ? '#FFFAF4' : shade
  const paper = dark ? '#21151E' : '#FFF9F2'
  const signed = style?.showBrand || style?.showCta
  const headingY = bottom ? 1214 : 119
  const gap = style?.labels ? 58 : 34
  const maxW = stacked ? 880 : 468
  const maxH = stacked ? Math.floor(((signed ? 862 : 1030) - gap) / 2) : signed ? 788 : 972
  const panels = await Promise.all(
    [before, after].map(async (bytes) => {
      const meta = await sharp(bytes).metadata()
      const aspect = (meta.width ?? 1) / (meta.height ?? 1)
      // Matched wide crops only for landscape photographs. Limit vertical trim.
      const width =
        stacked && aspect >= 1.2 ? Math.min(maxW, Math.round(maxH * aspect * 1.35)) : maxW
      const photo = await sharp(bytes)
        .rotate()
        .resize(width, maxH, {
          fit: stacked && aspect >= 1.2 && aspect <= maxW / maxH ? 'cover' : 'inside',
          position: 'centre',
        })
        .png()
        .toBuffer({ resolveWithObject: true })
      return { input: photo.data, w: photo.info.width, h: photo.info.height }
    }),
  )
  const center = signed ? 668 : bottom ? 557 : 793
  let y = center - Math.round((panels[0]!.h + panels[1]!.h + gap) / 2)
  const layers: OverlayOptions[] = []
  let frames = ''
  let details = ''
  for (const [i, p] of panels.entries()) {
    const left = stacked
      ? Math.round((1080 - p.w) / 2) + (style?.finish === 'editorial' ? (i ? 22 : -22) : 0)
      : Math.round((i ? 792 : 288) - p.w / 2)
    const top = stacked ? y : center - Math.round(p.h / 2) + (i ? 30 : -30)
    y += p.h + gap
    const radius = style?.finish === 'editorial' ? 3 : style?.finish === 'arch' ? 65 : 26
    const box = (offset: number) =>
      `x="${left - offset}" y="${top - offset}" width="${p.w + 2 * offset}" height="${p.h + 2 * offset}" rx="${radius}"`
    frames += `<rect ${box(12)} fill="#160E19" opacity=".32" filter="url(#blur)" transform="translate(0 14)"/><rect ${box(11)} fill="${paper}"/><rect ${box(6)} fill="none" stroke="${accent}" stroke-width="2"/>`
    const mask = Buffer.from(
      `<svg width="${p.w}" height="${p.h}"><rect width="100%" height="100%" rx="${Math.max(0, radius - 10)}"/></svg>`,
    )
    const input = await sharp(p.input)
      .ensureAlpha()
      .composite([{ input: mask, blend: 'dest-in' }])
      .png()
      .toBuffer()
    layers.push({ input, left, top })
    if (style?.labels) {
      const face = font(['manrope', 800])
      const word = i ? 'DEPOIS' : 'ANTES'
      const cx = left + p.w / 2,
        cy = top + p.h + 6
      details += `<rect x="${cx - 103}" y="${cy - 25}" width="206" height="50" rx="25" fill="${ink}" stroke="${accent}" stroke-width="2"/><path fill="${paper}" d="${textPath(face, word, 22, cx - textWidth(face, word, 22, 0.15) / 2, cy + 8, 0.15)}"/>`
    }
  }
  if (signed) {
    const cy = bottom ? 111 : 1234
    const cx = style?.showBrand ? 322 : 540
    const logoX = style?.showCta ? 801 : 540
    if (style?.showCta) {
      const face = font(['manrope', 800])
      const size = Math.min(44, 405 / Math.max(1, textWidth(face, brand.cta, 1, 0.04)))
      const d = textPath(
        face,
        brand.cta,
        size,
        cx - textWidth(face, brand.cta, size, 0.04) / 2,
        cy + size * 0.35,
        0.04,
      )
      details += `<rect x="${cx - 247}" y="${cy - 50}" width="494" height="100" rx="50" fill="${shade}" stroke="${accent}" stroke-width="3"/><path fill="#fff" d="${d}"/>`
    }
    if (style?.showBrand) {
      const logo = brand.logo
        ? await sharp(brand.logo)
            .resize(350, 172, { fit: 'inside' })
            .png()
            .toBuffer({ resolveWithObject: true })
            .catch(() => null)
        : null
      if (logo) {
        layers.push({
          input: logo.data,
          left: Math.round(logoX - logo.info.width / 2),
          top: Math.round(cy - logo.info.height / 2),
        })
      } else {
        const face = font(['dm-serif-display', 400])
        const size = Math.min(54, 395 / Math.max(1, textWidth(face, brand.name, 1)))
        details += `<path fill="${shade}" d="${textPath(face, brand.name, size, logoX - textWidth(face, brand.name, size) / 2, cy + size * 0.33)}"/>`
      }
    }
  }
  const words = title.split(/\s+/)
  const first = words.shift()!
  const rest = words.join(' ')
  const face = font(style?.serif ? ['dm-serif-display', 400] : ['manrope', 800])
  const second = font(
    style?.finish === 'editorial' ? ['manrope', 500] : ['playfair-display', 400, 'italic'],
  )
  const size = Math.min(
    style?.smallTitle ? 65 : 139,
    920 / (textWidth(face, first, 1) + (rest ? 0.22 + textWidth(second, rest, 1) : 0)),
  )
  const start =
    (1080 -
      textWidth(face, first, size) -
      (rest ? size * 0.22 + textWidth(second, rest, size) : 0)) /
    2
  const baseline = headingY + size * 0.31
  const paths =
    textPath(face, first, size, start, baseline) +
    (rest
      ? ' ' +
        textPath(second, rest, size, start + textWidth(face, first, size) + size * 0.22, baseline)
      : '')
  const rule = headingY + (bottom ? -86 : 86)
  const gradient = bottom ? '0%' : '100%'
  const footer = signed ? `<rect width="1080" height="1350" fill="url(#footer)"/>` : ''
  const under = svg(
    `<defs><linearGradient id="footer" x2="0%" y1="${gradient}" y2="${bottom ? '100%' : '0%'}"><stop stop-color="#FFF9F5" stop-opacity=".97"/><stop offset=".1" stop-color="#FFF9F5" stop-opacity=".84"/><stop offset=".23" stop-color="#FFF9F5" stop-opacity="0"/></linearGradient><filter id="blur" x="-30%" y="-30%" width="160%" height="180%"><feGaussianBlur stdDeviation="14"/></filter><linearGradient id="wash" x2="0%" y1="${bottom ? '100%' : '0%'}" y2="${gradient}"><stop stop-color="${base}" stop-opacity=".96"/><stop offset=".15" stop-color="${base}" stop-opacity=".76"/><stop offset=".32" stop-color="${base}" stop-opacity="0"/></linearGradient></defs><rect width="1080" height="1350" fill="url(#wash)"/>${footer}${frames}`,
  )
  const over = svg(
    `<path fill="${ink}" d="${paths}"/><g transform="translate(540 ${rule})"><path stroke="${accent}" stroke-width="2" d="M-175 0H-24 M24 0H175"/><path fill="${accent}" d="M0 -15 Q2 -2 15 0 Q2 2 0 15 Q-2 2 -15 0 Q-2 -2 0 -15"/></g>${details}`,
  )
  return sharp(artwork)
    .resize(1080, 1350)
    .composite([{ input: under }, ...layers, { input: over }])
    .webp({ quality: 96 })
    .toBuffer()
}
