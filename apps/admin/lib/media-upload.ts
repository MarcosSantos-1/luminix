type ImageKind =
  | 'clinic_logo'
  | 'professional_photo'
  | 'public_photo'
  | 'library_photo'
  | 'client_photo'
  | 'product_photo'

// Must match the API (media-storage.ts): the library keeps larger copies for records.
const sizes: Record<ImageKind, { small: number; large: number }> = {
  clinic_logo: { small: 128, large: 512 },
  professional_photo: { small: 128, large: 512 },
  public_photo: { small: 128, large: 512 },
  library_photo: { small: 480, large: 1600 },
  client_photo: { small: 128, large: 512 },
  product_photo: { small: 128, large: 512 },
}

const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])

async function canvasBlob(bitmap: ImageBitmap, size: number, kind: ImageKind): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Seu navegador não conseguiu preparar a imagem.')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  const scale =
    kind !== 'professional_photo' && kind !== 'client_photo' && kind !== 'product_photo'
      ? Math.min(size / bitmap.width, size / bitmap.height)
      : Math.max(size / bitmap.width, size / bitmap.height)
  const width = bitmap.width * scale
  const height = bitmap.height * scale
  if (kind === 'public_photo' || kind === 'library_photo') {
    canvas.width = Math.max(1, Math.round(width))
    canvas.height = Math.max(1, Math.round(height))
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  } else {
    context.drawImage(bitmap, (size - width) / 2, (size - height) / 2, width, height)
  }
  const toBlob = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
  // iPhone's browser cannot encode WebP and hands back a PNG without a word. Then the logo stays
  // PNG (it may be transparent) and photos go as JPEG, which is small enough for the API limit.
  const encode = async (quality: number) => {
    const blob = await toBlob('image/webp', quality)
    if (!blob || blob.type === 'image/webp' || kind === 'clinic_logo') return blob
    context.globalCompositeOperation = 'destination-over'
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    return toBlob('image/jpeg', quality)
  }
  // Client records (before/after) need detail: higher quality, within the API's 2.5 MB limit.
  let blob = await encode(kind === 'library_photo' ? 0.92 : 0.84)
  if (blob && kind === 'library_photo' && blob.size > 2_300_000) blob = await encode(0.84)
  if (!blob) throw new Error('Seu navegador não conseguiu converter a imagem.')
  return blob
}

async function prepareVariants(file: File, kind: ImageKind) {
  if (!allowedTypes.has(file.type)) throw new Error('Use uma imagem PNG, JPG ou WebP.')
  if (file.size > 8_000_000) throw new Error('A imagem deve ter no máximo 8 MB.')
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width > 12_000 || bitmap.height > 12_000)
      throw new Error('A imagem possui dimensões inválidas ou muito grandes.')
    return {
      small: await canvasBlob(bitmap, sizes[kind].small, kind),
      large: await canvasBlob(bitmap, sizes[kind].large, kind),
    }
  } finally {
    bitmap.close()
  }
}

export async function uploadClinicMedia(options: {
  clinicId: string
  token: string
  kind: ImageKind
  subjectRef?: string
  file: File
}) {
  const variants = await prepareVariants(options.file, options.kind)
  const headers = { authorization: `Bearer ${options.token}` }
  const created = await fetch(`/api/clinics/${options.clinicId}/media`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: options.kind, subjectRef: options.subjectRef }),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  if (!created.ok) throw new Error('Não foi possível iniciar o envio da imagem.')
  const createdBody: { asset: { id: string } } = await created.json()
  for (const variant of ['small', 'large'] as const) {
    const response = await fetch(
      `/api/clinics/${options.clinicId}/media/${createdBody.asset.id}/${variant}`,
      {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': variants[variant].type },
        body: variants[variant],
        cache: 'no-store',
        signal: AbortSignal.timeout(30_000),
      },
    )
    if (!response.ok) throw new Error('Não foi possível enviar a imagem.')
  }
  const finalized = await fetch(
    `/api/clinics/${options.clinicId}/media/${createdBody.asset.id}/finalize`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    },
  )
  if (!finalized.ok) throw new Error('A imagem foi enviada, mas não pôde ser finalizada.')
  return (await finalized.json()) as {
    asset: { id: string; status: 'ready'; smallUrl: string; largeUrl: string }
  }
}
