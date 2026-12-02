export const marketingTypes = ['Studio', 'Espaço', 'Salão', 'Clínica', 'SPA']
export const marketingColor = '#943963'

export function safeMarketingColor(value?: string) {
  return /^#[0-9a-f]{6}$/i.test(value ?? '') ? value! : marketingColor
}

export type MarketingArt = {
  title: string
  subtitle: string
  name: string
  color: string
  vertical: boolean
}

export function readMarketingArt(variables: Record<string, string>): MarketingArt | null {
  if (variables['arte.modelo'] !== '1') return null
  return {
    title: variables['arte.titulo'] ?? '',
    subtitle: variables['arte.subtitulo'] ?? '',
    name: variables['arte.marca'] ?? '',
    color: safeMarketingColor(variables['arte.cor']),
    vertical: variables['arte.vertical'] === 'sim',
  }
}

export function writeMarketingArt(art: MarketingArt) {
  return {
    'arte.modelo': '1',
    'arte.titulo': art.title,
    'arte.subtitulo': art.subtitle,
    'arte.marca': art.name,
    'arte.cor': art.color,
    'arte.vertical': art.vertical ? 'sim' : 'não',
  }
}

function writeLines(
  context: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  width: number,
  lineHeight: number,
  limit: number,
) {
  const lines: string[] = []
  let line = ''
  for (const word of value.split(/\s+/)) {
    if (line && context.measureText(line + ' ' + word).width > width) {
      lines.push(line)
      line = word
    } else {
      line = line ? line + ' ' + word : word
    }
  }
  if (line) lines.push(line)
  for (const [index, text] of lines.slice(0, limit).entries()) {
    context.fillText(
      text + (index === limit - 1 && lines.length > limit ? '…' : ''),
      x,
      y + lineHeight * index,
      width,
    )
  }
  return Math.min(lines.length, limit) * lineHeight
}

export function renderMarketingArt(
  art: MarketingArt,
  photos?: readonly [ImageBitmap, ImageBitmap],
  logo?: ImageBitmap,
  fit = true,
) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = art.vertical ? 1920 : 1350
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Este navegador não conseguiu montar a arte.')

  const width = canvas.width
  const height = canvas.height
  const inset = 90
  const top = art.vertical ? 190 : 95
  ctx.fillStyle = '#fff8f3'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = safeMarketingColor(art.color)
  ctx.fillRect(0, 0, width, 24)
  ctx.beginPath()
  ctx.arc(width, height, 360, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#241a22'
  ctx.font = '600 34px system-ui'
  const brandOffset = logo ? 100 : 0
  if (logo) {
    const size = 75 / Math.max(logo.width, logo.height)
    ctx.drawImage(logo, inset, top - 48, logo.width * size, logo.height * size)
  }
  ctx.fillText(art.name, inset + brandOffset, top, width - 2 * inset - brandOffset)

  ctx.font = '700 92px Georgia'
  const titleEnd = writeLines(
    ctx,
    art.title,
    inset,
    top + (photos ? 145 : 315),
    900,
    105,
    photos ? 2 : 4,
  )
  ctx.font = '400 42px system-ui'
  if (!photos) {
    writeLines(ctx, art.subtitle, inset, top + 360 + titleEnd, 830, 64, 4)
    return canvas
  }

  const photoTop = top + 170 + titleEnd
  const photoWidth = 434
  const photoHeight = art.vertical ? 850 : 515
  for (const [index, photo] of photos.entries()) {
    const left = inset + 466 * index
    const imageHeight = photoHeight - 67
    const scale = (fit ? Math.min : Math.max)(photoWidth / photo.width, imageHeight / photo.height)
    const drawnWidth = photo.width * scale
    const drawnHeight = photo.height * scale
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, photoTop, photoWidth, imageHeight)
    ctx.clip()
    ctx.fillStyle = '#ede3e1'
    ctx.fillRect(left, photoTop, photoWidth, imageHeight)
    ctx.drawImage(
      photo,
      left + (photoWidth - drawnWidth) / 2,
      photoTop + (imageHeight - drawnHeight) / 2,
      drawnWidth,
      drawnHeight,
    )
    ctx.restore()
    ctx.fillStyle = '#fff8f3'
    ctx.fillRect(left, photoTop + photoHeight - 67, photoWidth, 67)
    ctx.fillStyle = '#241a22'
    ctx.font = '700 31px system-ui'
    ctx.fillText(index === 0 ? 'ANTES' : 'DEPOIS', left + 24, photoTop + photoHeight - 22)
  }
  return canvas
}

export function downloadMarketingArt(
  art: MarketingArt,
  photos?: readonly [ImageBitmap, ImageBitmap],
  logo?: ImageBitmap,
) {
  const link = document.createElement('a')
  link.download = (art.title || 'criativo') + '.png'
  link.href = renderMarketingArt(art, photos, logo).toDataURL('image/png')
  link.click()
}

export async function readMarketingImage(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8_000_000)
    throw new Error('Use uma foto JPG, PNG ou WebP de até 8 MB.')
  const image = await createImageBitmap(file)
  if (image.width * image.height > 30_000_000) {
    image.close()
    throw new Error('A imagem é muito grande.')
  }
  return image
}

export async function loadMarketingLogo(url?: string | null) {
  if (!url) return undefined
  try {
    const response = await fetch(url)
    if (response.ok) return await createImageBitmap(await response.blob())
  } catch {
    // An unavailable logo leaves the brand name on the layout.
  }
}
