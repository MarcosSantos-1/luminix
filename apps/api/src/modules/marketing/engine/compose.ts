import QRCode from 'qrcode'
import sharp from 'sharp'

import { faceFor, textPath, textWidth } from './fonts.js'
import {
  formats,
  type ColorRole,
  type Content,
  type Format,
  type Layout,
  type Palette,
  type Shape,
  type Stack,
  type TextItem,
} from './types.js'

/**
 * Composição em camadas: fundo → formas/texto de trás → foto → formas da frente → sombreado →
 * texto → logo → QR → granulado. Os dados (layout + conteúdo + cores) ficam salvos, então trocar
 * texto, preço ou cor monta a peça de novo sem pagar outra imagem.
 */
sharp.cache(false)
sharp.concurrency(1)

export type Composition = {
  format: Format
  /** False in integral mode: the image already carries the typography. */
  typeset: boolean
  layout: Layout
  palette: Palette
  content: Content
}

export type ComposeChecks = {
  contrast: { role: string; ratio: number; adjusted: boolean }[]
  shrunk: boolean
  overlap: boolean
  smallText: boolean
}

type Box = { x: number; y: number; w: number; h: number }
type Line = { text: string; width: number }
type Block = {
  item: TextItem
  lines: Line[]
  size: number
  height: number
  width: number
  pad: { x: number; y: number }
  tracking: number
  lineHeight: number
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function colorOf(palette: Palette, role: ColorRole) {
  return role === 'white' ? '#ffffff' : role === 'black' ? '#0b0b0c' : palette[role]
}

function luminance(r: number, g: number, b: number) {
  const channel = (value: number) => {
    const v = value / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}
const rgb = (color: string) =>
  [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as [number, number, number]
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
const contrastOf = (a: string, b: string) => ratio(luminance(...rgb(a)), luminance(...rgb(b)))

const svg = (width: number, height: number, body: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`,
  )

function shapeSvg(shape: Shape, palette: Palette, W: number, H: number) {
  const x = shape.x * W
  const y = shape.y * H
  const w = shape.w * W
  const h = shape.h * H
  const fill = colorOf(palette, shape.color)
  const cx = x + w / 2
  const cy = y + h / 2
  const common = `fill="${fill}"`
  let body: string
  switch (shape.type) {
    case 'circle':
      body = `<circle cx="${cx}" cy="${cy}" r="${Math.min(w, h) / 2}" ${common}/>`
      break
    case 'halfcircle':
      body = `<path d="M${x} ${y + h}A${w / 2} ${h} 0 0 1 ${x + w} ${y + h}Z" ${common}/>`
      break
    case 'arch': {
      const r = Math.min(w / 2, h)
      body = `<path d="M${x} ${y + h}V${y + r}A${w / 2} ${r} 0 0 1 ${x + w} ${y + r}V${y + h}Z" ${common}/>`
      break
    }
    case 'diagonal':
      body = `<path d="M${x} ${y + h * 0.28}L${x + w} ${y}V${y + h * 0.72}L${x} ${y + h}Z" ${common}/>`
      break
    case 'blob': {
      const p = (u: number, v: number) => `${x + u * w} ${y + v * h}`
      body = `<path d="M${p(0.12, 0.2)}C${p(0.32, -0.08)} ${p(0.72, 0.02)} ${p(0.9, 0.18)}C${p(1.1, 0.38)} ${p(0.92, 0.6)} ${p(0.94, 0.78)}C${p(0.96, 1.04)} ${p(0.58, 1.02)} ${p(0.4, 0.9)}C${p(0.24, 0.8)} ${p(-0.04, 0.88)} ${p(0.02, 0.62)}C${p(0.07, 0.44)} ${p(-0.02, 0.36)} ${p(0.12, 0.2)}Z" ${common}/>`
      break
    }
    case 'pill':
      body = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(w, h) / 2}" ${common}/>`
      break
    case 'ring':
      body = `<circle cx="${cx}" cy="${cy}" r="${Math.min(w, h) / 2}" fill="none" stroke="${fill}" stroke-width="${Math.max(3, W * 0.005)}"/>`
      break
    case 'wave':
      body = `<path d="M${x} ${y + h * 0.35}C${x + w * 0.25} ${y - h * 0.1} ${x + w * 0.45} ${y + h * 0.7} ${x + w * 0.7} ${y + h * 0.3}S${x + w * 0.95} ${y + h * 0.1} ${x + w} ${y + h * 0.2}V${y + h}H${x}Z" ${common}/>`
      break
    case 'dots':
    case 'stripes': {
      const step = Math.max(14, Math.min(W, H) * 0.024)
      const pattern =
        shape.type === 'dots'
          ? `<circle cx="${step / 2}" cy="${step / 2}" r="${step * 0.16}" ${common}/>`
          : `<rect width="${step * 0.28}" height="${step}" ${common}/>`
      const id = `p${Math.round(x)}${Math.round(y)}${shape.type}`
      body = `<defs><pattern id="${id}" width="${step}" height="${step}" patternUnits="userSpaceOnUse"${shape.type === 'stripes' ? ' patternTransform="rotate(45)"' : ''}>${pattern}</pattern></defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${id})"/>`
      break
    }
    default:
      body = `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${common}/>`
  }
  return `<g opacity="${shape.opacity}" transform="rotate(${shape.rotate} ${cx} ${cy})">${body}</g>`
}

function wrap(value: string, measure: (text: string) => number, maxWidth: number): Line[] | null {
  const lines: Line[] = []
  for (const forced of value.split('\n')) {
    let line = ''
    for (const word of forced.split(/\s+/).filter(Boolean)) {
      if (measure(word) > maxWidth) return null
      const next = line ? `${line} ${word}` : word
      if (measure(next) > maxWidth) {
        lines.push({ text: line, width: measure(line) })
        line = word
      } else line = next
    }
    if (line) lines.push({ text: line, width: measure(line) })
  }
  return lines
}

function block(
  item: TextItem,
  content: string,
  layout: Layout,
  short: number,
  maxWidth: number,
  scale: number,
): Block {
  const face = faceFor(layout.fontPair, item.role)
  const upper = item.upper || item.role === 'kicker'
  const value = upper ? content.toLocaleUpperCase('pt-BR') : content
  const tracking = item.role === 'kicker' ? 0.14 : item.role === 'headline' && !upper ? -0.01 : 0
  const lineHeight =
    item.role === 'headline' ? (upper ? 1.02 : 0.98) : item.role === 'accent' ? 1.05 : 1.28
  let size = clamp(item.size * short * scale, short * 0.018, short * 0.36)
  // A price, a date or a phone broken in two reads as a mistake: they shrink instead.
  const single = ['price', 'oldPrice', 'discount', 'date', 'contact'].includes(item.role)
  for (;;) {
    const pad =
      item.backing === 'none'
        ? { x: 0, y: 0 }
        : { x: size * (item.backing === 'pill' ? 0.75 : 0.5), y: size * 0.32 }
    const lines = wrap(value, (t) => textWidth(face, t, size, tracking), maxWidth - pad.x * 2)
    // A long headline gets smaller instead of breaking into a tall column.
    const tooMany = lines && lines.length > (single ? 1 : item.role === 'headline' ? 4 : 5)
    if ((lines && !tooMany) || size <= short * 0.019) {
      const safeLines = lines ?? [{ text: value, width: maxWidth - pad.x * 2 }]
      return {
        item,
        lines: safeLines,
        size,
        tracking,
        lineHeight,
        pad,
        width: Math.max(...safeLines.map((line) => line.width)) + pad.x * 2,
        height: size * (1 + (safeLines.length - 1) * lineHeight) + size * 0.12 + pad.y * 2,
      }
    }
    size *= 0.93
  }
}

type PlacedBlock = Block & { box: Box; align: Stack['align'] }

function arrange(layout: Layout, content: Content, format: Format, checks: ComposeChecks) {
  const { width: W, height: H, safe } = formats[format]
  const short = Math.min(W, H)
  const area = {
    left: safe.left * W,
    right: W - safe.right * W,
    top: safe.top * H,
    bottom: H - safe.bottom * H,
  }
  const columns = layout.stacks.map((stack) => {
    const w = clamp(stack.w * W, W * 0.2, area.right - area.left)
    const x = clamp(stack.x * W, area.left, area.right - w)
    const items = stack.items.filter((item) => content[item.role])
    let scale = 1
    for (;;) {
      const blocks = items.map((item) => block(item, content[item.role]!, layout, short, w, scale))
      const total = blocks.reduce(
        (sum, b, index) => sum + b.height + (index ? b.item.gap * b.size : 0),
        0,
      )
      if (total <= area.bottom - area.top || scale < 0.55) {
        const anchor = stack.y * H
        let y =
          stack.anchor === 'top'
            ? anchor
            : stack.anchor === 'bottom'
              ? anchor - total
              : anchor - total / 2
        y = clamp(y, area.top, Math.max(area.top, area.bottom - total))
        if (scale < 1) checks.shrunk = true
        return { stack, blocks, x, w, y, total, scale }
      }
      scale *= 0.92
    }
  })

  // Two columns on top of each other: move the lower one out of the way.
  for (let i = 0; i < columns.length; i += 1)
    for (let j = i + 1; j < columns.length; j += 1) {
      const [first, second] = [columns[i]!, columns[j]!].sort((a, b) => a.y - b.y)
      const sideways = first!.x < second!.x + second!.w && second!.x < first!.x + first!.w
      if (!sideways || second!.y >= first!.y + first!.total) continue
      const below = first!.y + first!.total + short * 0.02
      if (below + second!.total <= area.bottom) second!.y = below
      else if (
        second!.y - second!.total - short * 0.02 >= area.top &&
        first!.y >= area.top + second!.total
      )
        second!.y = first!.y - second!.total - short * 0.02
      else checks.overlap = true
    }

  const placed: PlacedBlock[] = []
  for (const column of columns) {
    let y = column.y
    column.blocks.forEach((b, index) => {
      if (index) y += b.item.gap * b.size
      const x =
        column.stack.align === 'left'
          ? column.x
          : column.stack.align === 'right'
            ? column.x + column.w - b.width
            : column.x + (column.w - b.width) / 2
      placed.push({ ...b, align: column.stack.align, box: { x, y, w: b.width, h: b.height } })
      y += b.height
      if (b.size < short * 0.022) checks.smallText = true
    })
  }
  return placed
}

function blockSvg(b: PlacedBlock, layout: Layout, palette: Palette, textColor: string) {
  const face = faceFor(layout.fontPair, b.item.role)
  const { x, y, w, h } = b.box
  let body = ''
  if (b.item.backing !== 'none') {
    const fill = colorOf(palette, b.item.backingColor)
    const r = b.item.backing === 'pill' ? h / 2 : 0
    body +=
      b.item.backing === 'tag'
        ? `<path d="M${x + h * 0.36} ${y}H${x + w}V${y + h - h * 0.36}Q${x + w} ${y + h} ${x + w - h * 0.36} ${y + h}H${x}V${y + h * 0.36}Q${x} ${y} ${x + h * 0.36} ${y}Z" fill="${fill}"/>`
        : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`
  }
  const inner = w - b.pad.x * 2
  b.lines.forEach((line, index) => {
    const offset =
      b.align === 'left' ? 0 : b.align === 'right' ? inner - line.width : (inner - line.width) / 2
    const baseline = y + b.pad.y + b.size * (0.86 + index * b.lineHeight)
    // "R$ 99,90": the cents are written smaller, as price tags do.
    const cents = b.item.role === 'price' ? /^(.*),(\d{2})$/.exec(line.text) : null
    let d: string
    if (cents) {
      const main = cents[1]!
      const tail = `,${cents[2]}`
      const start = x + b.pad.x + offset
      d =
        textPath(face, main, b.size, start, baseline) +
        textPath(face, tail, b.size * 0.6, start + textWidth(face, main, b.size), baseline)
    } else d = textPath(face, line.text, b.size, x + b.pad.x + offset, baseline, b.tracking)
    body +=
      b.item.style === 'outline'
        ? `<path d="${d}" fill="none" stroke="${textColor}" stroke-width="${Math.max(2, b.size * 0.018)}"/>`
        : `<path d="${d}" fill="${textColor}"/>`
    if (b.item.role === 'oldPrice')
      body += `<rect x="${x + b.pad.x + offset}" y="${baseline - b.size * 0.34}" width="${line.width}" height="${Math.max(2, b.size * 0.07)}" fill="${textColor}"/>`
  })
  return b.item.rotate
    ? `<g transform="rotate(${b.item.rotate} ${x + w / 2} ${y + h / 2})">${body}</g>`
    : body
}

/**
 * A color panel grows to hold a text block that crossed its edge: words half on the photo and
 * half on the panel look broken.
 */
function fitPanels(shapes: Shape[], blocks: PlacedBlock[], W: number, H: number): Shape[] {
  const margin = Math.min(W, H) * 0.025
  // A thin decorative strip that would run across words is dropped.
  const strikes = (shape: Shape) =>
    ['rect', 'pill'].includes(shape.type) &&
    shape.h * H < Math.min(W, H) * 0.06 &&
    blocks.some(
      ({ box }) =>
        shape.x * W < box.x + box.w &&
        (shape.x + shape.w) * W > box.x &&
        shape.y * H - margin < box.y + box.h &&
        (shape.y + shape.h) * H + margin > box.y,
    )
  return shapes
    .filter((shape) => !strikes(shape))
    .map((shape) => {
      if (shape.type !== 'rect' || shape.w < 0.35 || shape.h < 0.12 || shape.opacity < 0.8)
        return shape
      let top = shape.y * H
      let bottom = top + shape.h * H
      const left = shape.x * W
      const right = left + shape.w * W
      for (const { box } of blocks) {
        if (box.x + box.w / 2 < left || box.x + box.w / 2 > right) continue
        if (box.y < top && box.y + box.h > top) top = box.y - margin
        if (box.y < bottom && box.y + box.h > bottom) bottom = box.y + box.h + margin
      }
      return { ...shape, y: top / H, h: (bottom - top) / H }
    })
}

/** Crops a layer to what is inside the canvas, as sharp refuses overlays that spill out. */
async function place(image: Buffer, box: Box, W: number, H: number) {
  const left = Math.max(0, Math.round(box.x))
  const top = Math.max(0, Math.round(box.y))
  const cropX = left - Math.round(box.x)
  const cropY = top - Math.round(box.y)
  const width = Math.min(Math.round(box.w) - cropX, W - left)
  const height = Math.min(Math.round(box.h) - cropY, H - top)
  if (width < 1 || height < 1) return null
  const input = await sharp(image)
    .extract({ left: cropX, top: cropY, width, height })
    .png()
    .toBuffer()
  return { input, left, top }
}

/**
 * A cut-out subject fills its frame: transparent margins are removed, and a side where the model
 * cropped the subject stays glued to the canvas edge, so no hard cut floats in the middle.
 */
async function cutoutLayer(photo: Buffer, box: Box, W: number, H: number) {
  const source = await sharp(photo).metadata()
  const trimmed = await sharp(photo)
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 8 })
    .png()
    .toBuffer({ resolveWithObject: true })
  const { width, height } = trimmed.info
  const offsetLeft = -(trimmed.info.trimOffsetLeft ?? 0)
  const offsetTop = -(trimmed.info.trimOffsetTop ?? 0)
  const left = offsetLeft <= 3
  const right = offsetLeft + width >= source.width - 3
  const bottom = offsetTop + height >= source.height - 3
  const scale = Math.min(box.w / width, box.h / height)
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const x = left && !right ? 0 : right && !left ? W - w : box.x + (box.w - w) / 2
  const y = bottom ? H - h : box.y + box.h - h
  const image = await sharp(trimmed.data).resize(w, h).png().toBuffer()
  return place(image, { x, y, w, h }, W, H)
}

async function photoLayer(photo: Buffer, layout: Layout, W: number, H: number) {
  const settings = layout.photo
  const full = settings.treatment === 'full'
  const box = full
    ? { x: 0, y: 0, w: W, h: H }
    : { x: settings.x * W, y: settings.y * H, w: settings.w * W, h: settings.h * H }
  const w = Math.round(box.w)
  const h = Math.round(box.h)
  const cutout = settings.treatment === 'cutout' && (await sharp(photo).metadata()).hasAlpha
  if (cutout) return cutoutLayer(photo, { ...box, w, h }, W, H)
  const focus = { center: 'centre', top: 'north', bottom: 'south', left: 'west', right: 'east' }[
    settings.focus
  ]
  let resized = sharp(photo).resize(w, h, { fit: 'cover', position: focus })
  if (!full && settings.mask !== 'none') {
    const r = Math.min(w, h) / 2
    const path = {
      arch: `<path d="M0 ${h}V${w / 2}A${w / 2} ${w / 2} 0 0 1 ${w} ${w / 2}V${h}Z"/>`,
      circle: `<circle cx="${w / 2}" cy="${h / 2}" r="${r}"/>`,
      rounded: `<path d="M${r * 0.5} 0H${w}V${h - r * 0.5}Q${w} ${h} ${w - r * 0.5} ${h}H0V${r * 0.5}Q0 0 ${r * 0.5} 0Z"/>`,
      wave: `<path d="M0 ${h * 0.06}C${w * 0.3} ${-h * 0.05} ${w * 0.6} ${h * 0.13} ${w} ${h * 0.03}V${h * 0.95}C${w * 0.7} ${h * 1.06} ${w * 0.3} ${h * 0.9} 0 ${h * 0.97}Z"/>`,
    }[settings.mask]
    resized = resized.ensureAlpha().composite([{ input: svg(w, h, path), blend: 'dest-in' }])
  }
  return place(await resized.png().toBuffer(), { ...box, w, h }, W, H)
}

function scrimSvg(layout: Layout, palette: Palette, W: number, H: number) {
  const { side, extent, strength, color } = layout.scrim
  if (side === 'none' || strength <= 0) return ''
  const fill = colorOf(palette, color)
  const horizontal = side === 'left' || side === 'right'
  const w = horizontal ? W * extent : W
  const h = horizontal ? H : H * extent
  const x = side === 'right' ? W - w : 0
  const y = side === 'bottom' ? H - h : 0
  const [x1, y1, x2, y2] = {
    left: [0, 0, 1, 0],
    right: [1, 0, 0, 0],
    top: [0, 0, 0, 1],
    bottom: [0, 1, 0, 0],
  }[side]
  return `<defs><linearGradient id="scrim" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${fill}" stop-opacity="${strength}"/><stop offset="0.55" stop-color="${fill}" stop-opacity="${strength * 0.75}"/><stop offset="1" stop-color="${fill}" stop-opacity="0"/></linearGradient></defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#scrim)"/>`
}

/** Mean luminance and spread of the pixels under a text block. */
async function sample(canvas: Buffer, box: Box, W: number, H: number) {
  const left = clamp(Math.round(box.x), 0, W - 2)
  const top = clamp(Math.round(box.y), 0, H - 2)
  const region = await sharp(canvas, { raw: { width: W, height: H, channels: 4 } })
    .extract({
      left,
      top,
      width: clamp(Math.round(box.w), 1, W - left),
      height: clamp(Math.round(box.h), 1, H - top),
    })
    .removeAlpha()
    .raw()
    .toBuffer()
  let sum = 0
  let squares = 0
  let count = 0
  for (let i = 0; i < region.length; i += 3 * 7) {
    const value = luminance(region[i]!, region[i + 1]!, region[i + 2]!)
    sum += value
    squares += value * value
    count += 1
  }
  const mean = sum / count
  return { mean, spread: Math.sqrt(Math.max(0, squares / count - mean * mean)) }
}

function grain(W: number, H: number) {
  const w = Math.round(W / 2)
  const h = Math.round(H / 2)
  const data = Buffer.alloc(w * h * 4)
  let seed = 7
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 16807) % 2147483647
    const value = seed & 255
    data[i] = value
    data[i + 1] = value
    data[i + 2] = value
    data[i + 3] = 11
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .resize(W, H, { kernel: 'nearest' })
    .png()
    .toBuffer()
}

type Assets = { photo: Buffer | null; logo?: Buffer | null; qr?: string | null }
type Overlay = { input: Buffer; left: number; top: number }

/** Logo and QR code are the only things Luminix puts on top of a piece drawn by the model. */
async function signature(composition: Composition, assets: Assets): Promise<Overlay[]> {
  const { format, layout } = composition
  const { width: W, height: H, safe } = formats[format]
  const over: Overlay[] = []
  if (assets.logo && layout.logo.show) {
    const size = Math.round(clamp(layout.logo.size, 0.07, 0.24) * Math.min(W, H))
    const logo = await sharp(assets.logo)
      .resize(size, size, { fit: 'inside' })
      .png()
      .toBuffer({ resolveWithObject: true })
    const left = Math.round(
      clamp(layout.logo.x * W, safe.left * W, W - safe.right * W - logo.info.width),
    )
    const top = Math.round(
      clamp(layout.logo.y * H, safe.top * H, H - safe.bottom * H - logo.info.height),
    )
    over.push({ input: logo.data, left, top })
  }
  if (assets.qr) {
    const size = Math.round(Math.min(W, H) * 0.15)
    const code = await QRCode.toBuffer(assets.qr, { width: size, margin: 2 })
    over.push({
      input: code,
      left: Math.round(W - safe.right * W - size),
      top: Math.round(H - safe.bottom * H - size),
    })
  }
  return over
}

const thumbnail = (image: Buffer) =>
  sharp(image).resize(560, 560, { fit: 'inside' }).webp({ quality: 82 }).toBuffer()

/** One light pass (resize and sign): the API machine has little memory. */
async function finishArtwork(composition: Composition, assets: Assets) {
  if (!assets.photo) throw new Error('Image missing')
  const { width, height } = formats[composition.format]
  const image = await sharp(assets.photo)
    .resize(width, height, { fit: 'cover' })
    .composite(await signature(composition, assets))
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toBuffer()
  const checks: ComposeChecks = { contrast: [], shrunk: false, overlap: false, smallText: false }
  return { image, thumb: await thumbnail(image), checks }
}

export async function compose(composition: Composition, assets: Assets) {
  const { format, layout, palette, content, typeset } = composition
  const { width: W, height: H } = formats[format]
  if (!typeset) return finishArtwork(composition, assets)
  const checks: ComposeChecks = { contrast: [], shrunk: false, overlap: false, smallText: false }
  const background = colorOf(palette, layout.background)
  const full = (input: Buffer) => ({ input, left: 0, top: 0 })
  const blocks = typeset ? arrange(layout, content, format, checks) : []
  const cutout =
    typeset &&
    layout.photo.treatment === 'cutout' &&
    Boolean(assets.photo && (await sharp(assets.photo).metadata()).hasAlpha)
  const behind = cutout ? blocks.filter((b) => b.item.layer === 'back') : []
  const front = blocks.filter((b) => !behind.includes(b))
  const textColor = (b: PlacedBlock) => colorOf(palette, b.item.color)

  const shapes = fitPanels(layout.shapes, front, W, H)
  const under: { input: Buffer; left: number; top: number }[] = []
  if (typeset) {
    const back = shapes
      .filter((shape) => shape.layer === 'back')
      .slice(0, 5)
      .map((shape) => shapeSvg(shape, palette, W, H))
      .join('')
    const words = behind.map((b) => blockSvg(b, layout, palette, textColor(b))).join('')
    if (back || words) under.push(full(svg(W, H, back + words)))
    if (assets.photo) {
      const layer = await photoLayer(assets.photo, layout, W, H)
      if (layer) under.push(layer)
    }
    const over =
      shapes
        .filter((shape) => shape.layer === 'front')
        .slice(0, 5)
        .map((shape) => shapeSvg(shape, palette, W, H))
        .join('') + scrimSvg(layout, palette, W, H)
    if (over) under.push(full(svg(W, H, over)))
  }

  const canvas = await sharp({ create: { width: W, height: H, channels: 4, background } })
    .composite(under)
    .raw()
    .toBuffer()

  // Legibility: measured on what is really under each block, and fixed here when it fails.
  const halos: string[] = []
  const words: string[] = []
  for (const b of front) {
    let color = textColor(b)
    let measured: number
    let adjusted = false
    if (b.item.backing !== 'none') {
      const base = colorOf(palette, b.item.backingColor)
      measured = contrastOf(color, base)
      if (measured < 4.5) {
        color = contrastOf('#ffffff', base) > contrastOf('#0b0b0c', base) ? '#ffffff' : '#0b0b0c'
        measured = contrastOf(color, base)
        adjusted = true
      }
    } else {
      const { mean, spread } = await sample(canvas, b.box, W, H)
      const against = (value: string) => ratio(luminance(...rgb(value)), mean)
      measured = against(color)
      if (measured < 3.2 || (spread > 0.2 && measured < 5)) {
        const options = [palette.light, palette.dark, '#ffffff', '#0b0b0c']
        const best =
          options.find((value) => against(value) >= 4.5) ??
          (against('#ffffff') > against('#0b0b0c') ? '#ffffff' : '#0b0b0c')
        color = best
        measured = against(color)
        adjusted = true
        if (measured < 4.5 || spread > 0.2) {
          const shade = luminance(...rgb(color)) > 0.4 ? palette.dark : palette.light
          const { x, y, w, h } = b.box
          halos.push(
            `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w * 0.72}" ry="${h * 0.9}" fill="${shade}" opacity="0.62"/>`,
          )
          measured = Math.max(measured, contrastOf(color, shade) * 0.7)
        }
      }
    }
    checks.contrast.push({ role: b.item.role, ratio: Math.round(measured * 10) / 10, adjusted })
    words.push(blockSvg(b, layout, palette, color))
  }

  const over: { input: Buffer; left: number; top: number }[] = []
  if (halos.length)
    over.push(
      full(
        await sharp(svg(W, H, halos.join('')))
          .blur(Math.min(W, H) * 0.03)
          .png()
          .toBuffer(),
      ),
    )
  if (words.length) over.push(full(svg(W, H, words.join(''))))

  over.push(...(await signature(composition, assets)))
  if (layout.texture === 'grain') over.push(full(await grain(W, H)))

  const flat = await sharp(canvas, { raw: { width: W, height: H, channels: 4 } })
    .composite(over)
    .removeAlpha()
    .png()
    .toBuffer()
  const image = await sharp(flat).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer()
  return { image, thumb: await thumbnail(flat), checks }
}
