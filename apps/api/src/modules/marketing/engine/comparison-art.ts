import sharp from 'sharp'

/**
 * Before and after drawn by the image model (title, labels, signature, decoration), with the two
 * photos left as flat green windows. The originals are placed inside them here, so a client's photo
 * never goes through a generative edit.
 */
export type Window = { left: number; top: number; width: number; height: number }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Two equal windows shaped like the photos (within limits, so the crop stays small). */
export async function photoWindows(
  photos: Buffer[],
  width: number,
  height: number,
  layout?: 'stacked' | 'side',
  titleBelow = false,
) {
  const ratios = await Promise.all(
    photos.map(async (bytes) => {
      const meta = await sharp(bytes).metadata()
      const turned = (meta.orientation ?? 1) >= 5
      const w = meta.width ?? 1
      const h = meta.height ?? 1
      return turned ? h / w : w / h
    }),
  )
  const ratio = (ratios[0]! + ratios[1]!) / 2
  const stacked = layout ? layout === 'stacked' : ratio >= 1.15
  let w: number
  let h: number
  if (stacked) {
    h = Math.min(height * 0.33, (width * 0.86) / clamp(ratio, 0.9, 1.9))
    w = Math.min(width * 0.86, h * clamp(ratio, 0.9, 1.9))
  } else {
    w = width * 0.445
    h = Math.min(height * 0.55, w / clamp(ratio, 0.6, 1.2))
  }
  w = Math.round(w)
  h = Math.round(h)
  const gap = Math.round(stacked ? height * 0.025 : width * 0.03)
  const first = stacked
    ? { left: Math.round((width - w) / 2), top: Math.round(height * 0.19) }
    : { left: Math.round((width - 2 * w - gap) / 2), top: Math.round(height * 0.23) }
  // The title goes under the photos: they move up to open room for it.
  if (titleBelow) first.top = Math.round(height * 0.05)
  return {
    stacked,
    windows: [
      { ...first, width: w, height: h },
      stacked
        ? { left: first.left, top: first.top + h + gap, width: w, height: h }
        : { left: first.left + w + gap, top: first.top, width: w, height: h },
    ] as Window[],
  }
}

/** The layout guide sent to the model. */
export function windowTemplate(width: number, height: number, windows: Window[]) {
  const boxes = windows
    .map(
      (w) =>
        `<rect x="${w.left}" y="${w.top}" width="${w.width}" height="${w.height}" fill="#00FF00"/>`,
    )
    .join('')
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#d9d9d9"/>${boxes}</svg>`,
    ),
  )
    .png()
    .toBuffer()
}

// The model keeps a window green or, reading it as a screen to fill later, leaves it transparent.
const isWindow = (r: number, g: number, b: number, a: number) =>
  a < 235 || (g > 150 && g - r > 80 && g - b > 80)

/** The photo windows of the drawn piece (RGBA pixels), or null when there are not exactly two usable ones. */
export function findWindows(pixels: Buffer, width: number, height: number) {
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < mask.length; i += 1) {
    const at = i * 4
    if (isWindow(pixels[at]!, pixels[at + 1]!, pixels[at + 2]!, pixels[at + 3]!)) mask[i] = 1
  }
  const seen = new Uint8Array(mask.length)
  const found: (Window & { pixels: number[] })[] = []
  const queue = new Int32Array(mask.length)
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue
    let head = 0
    let tail = 0
    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    queue[tail++] = start
    seen[start] = 1
    while (head < tail) {
      const at = queue[head++]!
      const x = at % width
      const y = (at - x) / width
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width])
        if (next >= 0 && next < mask.length && mask[next] && !seen[next]) {
          seen[next] = 1
          queue[tail++] = next
        }
    }
    if (tail > mask.length * 0.04)
      found.push({
        left: minX,
        top: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
        pixels: Array.from(queue.subarray(0, tail)),
      })
  }
  // A window mostly covered by a label or an ornament is not a window any more.
  if (found.length !== 2 || found.some((w) => w.pixels.length < w.width * w.height * 0.8))
    return null
  const [a, b] = found as [(typeof found)[number], (typeof found)[number]]
  const sideBySide = Math.abs(a.left - b.left) > Math.abs(a.top - b.top)
  return found.sort((x, y) => (sideBySide ? x.left - y.left : x.top - y.top))
}

/** How rounded the drawn corner is, read along the diagonal from the window's top left. */
function cornerRadius(window: Window & { pixels: number[] }, width: number) {
  const inside = new Set(window.pixels)
  const limit = Math.floor(Math.min(window.width, window.height) / 4)
  let step = 0
  while (step < limit && !inside.has((window.top + step) * width + window.left + step)) step += 1
  // On a circle the diagonal meets the edge at r × (1 − 1/√2) from the corner.
  return Math.round(step / 0.293)
}

/**
 * A photo shaped like its window fills it. One far from that shape (a standing photo beside a lying
 * one) is shown whole over its own blur: cropping it could cut the treated area away.
 */
async function fitted(photo: Buffer, width: number, height: number) {
  const upright = await sharp(photo).rotate().png().toBuffer()
  const meta = await sharp(upright).metadata()
  const apart = (meta.width ?? 1) / (meta.height ?? 1) / (width / height)
  const filled = sharp(upright).resize(width, height, { fit: 'cover', position: 'centre' })
  if (Math.max(apart, 1 / apart) <= 1.35) return filled.png().toBuffer()
  const whole = await sharp(upright).resize(width, height, { fit: 'inside' }).png().toBuffer()
  return filled
    .blur(28)
    .composite([{ input: whole, gravity: 'centre' }])
    .png()
    .toBuffer()
}

/**
 * Places the originals over the windows. The model's own edge is ragged, so each photo gets a
 * clean rounded cut that covers it. Null: draw again.
 */
export async function placePhotos(art: Buffer, photos: Buffer[]) {
  const { data, info } = await sharp(art).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const windows = findWindows(data, info.width, info.height)
  if (!windows) return null
  const bleed = 3
  const layers = await Promise.all(
    windows.map(async (window, index) => {
      const left = Math.max(0, window.left - bleed)
      const top = Math.max(0, window.top - bleed)
      const width = Math.min(info.width - left, window.width + bleed * 2)
      const height = Math.min(info.height - top, window.height + bleed * 2)
      const radius = cornerRadius(window, info.width) + bleed
      const cut = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}"/></svg>`,
      )
      const input = await sharp(await fitted(photos[index]!, width, height))
        .ensureAlpha()
        .composite([{ input: cut, blend: 'dest-in' }])
        .png()
        .toBuffer()
      return { input, left, top }
    }),
  )
  return sharp(art)
    .flatten({ background: '#ffffff' })
    .composite(layers)
    .webp({ quality: 95 })
    .toBuffer()
}

export function comparisonPrompt(options: {
  brief: string
  texts: string[]
  stacked: boolean
  business: string
  colors: string
  hasLogo: boolean
  signed: boolean
  titleBelow?: boolean
  smallTitle?: boolean
  fix?: string
}) {
  const where = options.stacked ? 'first the top one, then the bottom one' : 'left, then right'
  return [
    'Create a complete, finished, high-end social media advertisement (portrait 4:5) in Brazilian Portuguese for a beauty business, as an award-level graphic designer would.',
    'Image 1 is the LAYOUT GUIDE. Its two pure green (#00FF00) rectangles are windows where real photographs will be inserted later. Keep both rectangles in exactly the same position and size, filled with completely flat, uniform pure green: no picture, texture, gradient, shadow, reflection, text, label or ornament inside them or overlapping them. The grey area around them is where you design everything.',
    `Design direction: ${options.brief}`,
    `Business: ${options.business}. Brand colors: ${options.colors}. Never use bright green anywhere outside the two windows.`,
    'Frame each window elegantly, as part of the design. Integrate type, frames and decoration into one cohesive composition with depth, light and material: it must look designed as a whole, never like captions pasted over a background.',
    `Write EXACTLY these texts, each once, with these accents and spelling: ${options.texts.map((line) => `"${line}"`).join(', ')}. No other words, numbers or watermarks.`,
    `The first text is the headline: one single lettering style for the whole phrase, well balanced, ${options.smallTitle ? 'discreet and clearly smaller than usual' : 'large'}, on one or two lines, ${options.titleBelow ? 'BELOW the two windows' : 'above the two windows'}.`,
    options.texts.includes('Antes')
      ? `"Antes" and "Depois" are matching labels, each just outside its own window (${where}), never on top of the green.`
      : '',
    options.hasLogo
      ? 'Image 2 is the business logo. Sign the piece with it once, faithful to its shape and colors, blended into the design: remove its white or solid background, never a box around it. If it is only a symbol, write the business name beside it.'
      : options.signed
        ? 'Sign with the business name as elegant text. Do not invent a logo.'
        : 'No logo, brand mark or business name.',
    'No people, faces, bodies, products or photographs anywhere: the only photographs are the ones inserted later.',
    options.fix ? `Fix these problems from the previous attempt: ${options.fix}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}
