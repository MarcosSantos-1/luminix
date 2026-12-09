/** Client side of the onboarding AI: prepares the file and asks the server for a proposal. */
export const importTypes =
  'image/png,image/jpeg,image/webp,application/pdf,text/plain,text/csv,.csv,.txt'

const maxBytes = 3_000_000

export function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Não foi possível abrir o arquivo.'))
    reader.readAsDataURL(blob)
  })
}

/** Phone photos are large: shrink to what the model needs, keeping small print readable. */
async function shrinkImage(file: File, side: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('Não foi possível abrir a imagem. Use PNG, JPG ou WebP.')
  })
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Seu navegador não conseguiu preparar a imagem.')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.86),
  )
  if (!blob) throw new Error('Seu navegador não conseguiu preparar a imagem.')
  return blob
}

export async function aiFile(file: File, side = 2000) {
  const image = file.type.startsWith('image/')
  const mime = image
    ? 'image/jpeg'
    : file.type === 'application/pdf'
      ? 'application/pdf'
      : /\.(txt|csv)$/i.test(file.name) || file.type.startsWith('text/')
        ? 'text/plain'
        : null
  if (!mime) throw new Error('Envie uma foto, um PDF ou um arquivo de texto (TXT ou CSV).')
  const blob = image ? await shrinkImage(file, side) : file
  if (blob.size > maxBytes) throw new Error('O arquivo passa de 3 MB. Envie uma foto da lista.')
  const url = await readDataUrl(blob)
  return { mime, data: url.slice(url.indexOf(',') + 1) }
}

export async function askOnboardingAi<T>(
  clinicId: string,
  token: string,
  path: 'logo-ai' | 'service-import',
  body: object,
): Promise<T> {
  const response = await fetch(`/api/clinics/${clinicId}/onboarding/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(175_000),
  })
  if (!response.ok) {
    throw new Error(
      response.status === 429
        ? 'Muitas tentativas seguidas. Espere um pouco e tente de novo.'
        : response.status === 409
          ? 'O limite de uso da IA deste mês foi atingido.'
          : response.status === 400
            ? 'A IA não aceitou este arquivo. Tente outra foto.'
            : 'A IA não respondeu agora. Tente novamente em instantes.',
    )
  }
  return (await response.json()) as T
}
