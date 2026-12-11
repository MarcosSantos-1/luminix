import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import {
  createR2ClientFor,
  readPrivateR2Config,
  readR2Config,
  type R2Config,
} from '../../shared/integrations/r2/client.js'

export type MediaKind =
  | 'clinic_logo'
  | 'professional_photo'
  | 'public_photo'
  | 'library_photo'
  | 'client_photo'
  | 'product_photo'

/** Kinds that only the staff may see: private bucket, short-lived signed URLs. */
export const isPrivateKind = (kind: MediaKind) =>
  kind === 'library_photo' || kind === 'client_photo'
export type MediaVariant = 'small' | 'large'

const dimensions: Record<MediaVariant, number> = { small: 128, large: 512 }
// Library photos are kept for records (before/after, marketing), so they are larger.
const libraryDimensions: Record<MediaVariant, number> = { small: 480, large: 1600 }

function sizeFor(kind: MediaKind, variant: MediaVariant) {
  return (kind === 'library_photo' ? libraryDimensions : dimensions)[variant]
}

/** Public kinds use the public bucket; private kinds only the private one (never a fallback). */
function storageFor(kind: MediaKind): R2Config {
  if (!isPrivateKind(kind)) return readR2Config()
  const config = readPrivateR2Config()
  if (!config) throw Object.assign(new Error('Private storage unavailable'), { statusCode: 503 })
  return config
}

export function privateStorageReady() {
  try {
    return readPrivateR2Config() !== null
  } catch {
    return false
  }
}

/** Signed, expiring read URL for a private library object. */
export async function privateMediaUrl(key: string, seconds = 900, download = false) {
  const config = storageFor('library_photo')
  return getSignedUrl(
    createR2ClientFor(config),
    new GetObjectCommand({
      Bucket: config.bucket,
      Key: key,
      ...(download ? { ResponseContentDisposition: 'attachment; filename="criativo.webp"' } : {}),
    }),
    { expiresIn: seconds },
  )
}

/** Removes private library files for good (after the database no longer lists them). */
export async function deletePrivateMedia(keys: (string | null)[]) {
  const config = storageFor('library_photo')
  const client = createR2ClientFor(config)
  await Promise.all(
    keys
      .filter((key): key is string => Boolean(key))
      .map((key) => client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }))),
  )
}

/** Embed a small, authorized logo in a canvas without depending on bucket CORS. */
export async function marketingLogoDataUrl(key: string, isPrivate: boolean) {
  try {
    const config = storageFor(isPrivate ? 'library_photo' : 'clinic_logo')
    const response = await createR2ClientFor(config).send(
      new GetObjectCommand({ Bucket: config.bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(2_000) },
    )
    if (!response.Body || !response.ContentLength || response.ContentLength > 600_000) {
      await response.Body?.transformToWebStream().cancel()
      return null
    }
    const bytes = await response.Body.transformToByteArray()
    const image = readImage(Buffer.from(bytes))
    if (!image) return null
    return `data:${image.type};base64,${Buffer.from(bytes).toString('base64')}`
  } catch {
    return null
  }
}

export function mediaObjectKey(
  clinicId: string,
  assetId: string,
  kind: MediaKind,
  subjectRef: string | null,
  variant: MediaVariant,
) {
  if (kind === 'library_photo')
    return `${clinicId}/library/${assetId}/${variant}-${sizeFor(kind, variant)}.webp`
  const module =
    kind === 'clinic_logo'
      ? 'branding/logo'
      : kind === 'public_photo'
        ? 'showcase'
        : kind === 'client_photo'
          ? `clients/${subjectRef}`
          : kind === 'product_photo'
            ? `inventory/${subjectRef}`
            : `team/${subjectRef}`
  return `${clinicId}/${module}/${assetId}/${variant}-${dimensions[variant]}.webp`
}

export function readWebpDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (
    buffer.length < 30 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WEBP'
  )
    return null
  const chunk = buffer.toString('ascii', 12, 16)
  if (chunk === 'VP8X') {
    return {
      width: 1 + buffer.readUIntLE(24, 3),
      height: 1 + buffer.readUIntLE(27, 3),
    }
  }
  if (chunk === 'VP8L' && buffer[20] === 0x2f) {
    return {
      width: 1 + (buffer[21] | ((buffer[22] & 0x3f) << 8)),
      height: 1 + ((buffer[22] >> 6) | (buffer[23] << 2) | ((buffer[24] & 0x0f) << 10)),
    }
  }
  if (chunk === 'VP8 ' && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
    return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff }
  }
  return null
}

export const imageContentTypes = ['image/webp', 'image/png', 'image/jpeg']

/**
 * Type and size read from the bytes, never from what the browser declares. PNG and JPEG exist for
 * iPhone, whose browser cannot encode WebP. A JPEG needs its header up to the frame marker.
 */
export function readImage(buffer: Buffer): { type: string; width: number; height: number } | null {
  const webp = readWebpDimensions(buffer)
  if (webp) return { type: 'image/webp', ...webp }
  if (buffer.length >= 24 && buffer.toString('hex', 0, 8) === '89504e470d0a1a0a')
    return buffer.toString('ascii', 12, 16) === 'IHDR'
      ? { type: 'image/png', width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
      : null
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null
  for (let at = 2; at + 9 <= buffer.length;) {
    if (buffer[at] !== 0xff) return null
    const marker = buffer[at + 1]!
    if (marker === 0xff) {
      at += 1
      continue
    }
    // Start of frame (C0–CF), except the tables that share the range.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return {
        type: 'image/jpeg',
        height: buffer.readUInt16BE(at + 5),
        width: buffer.readUInt16BE(at + 7),
      }
    at += 2 + buffer.readUInt16BE(at + 2)
  }
  return null
}

function validVariant(size: { width: number; height: number }, expected: number, kind: MediaKind) {
  if (kind === 'public_photo' || kind === 'library_photo')
    return Math.min(size.width, size.height) > 0 && Math.max(size.width, size.height) === expected
  return size.width === expected && size.height === expected
}

export async function uploadMediaVariant(options: {
  clinicId: string
  assetId: string
  kind: MediaKind
  subjectRef: string | null
  variant: MediaVariant
  body: Buffer
}) {
  const expected = sizeFor(options.kind, options.variant)
  const detected = readImage(options.body)
  if (!detected || !validVariant(detected, expected, options.kind))
    throw Object.assign(new Error('Invalid image variant'), { statusCode: 400 })
  const config = storageFor(options.kind)
  const key = mediaObjectKey(
    options.clinicId,
    options.assetId,
    options.kind,
    options.subjectRef,
    options.variant,
  )
  await createR2ClientFor(config).send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: options.body,
      ContentType: detected.type,
      CacheControl: isPrivateKind(options.kind)
        ? 'private, max-age=900'
        : 'public, max-age=31536000, immutable',
      Metadata: { asset: options.assetId, variant: options.variant },
    }),
  )
  return { key, bytes: options.body.byteLength, width: detected.width, height: detected.height }
}

export async function verifyMediaVariants(options: {
  clinicId: string
  assetId: string
  kind: MediaKind
  subjectRef: string | null
}) {
  const config = storageFor(options.kind)
  const client = createR2ClientFor(config)
  const result = {} as Record<MediaVariant, { key: string; bytes: number }>
  for (const variant of ['small', 'large'] as const) {
    const key = mediaObjectKey(
      options.clinicId,
      options.assetId,
      options.kind,
      options.subjectRef,
      variant,
    )
    const head = await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }))
    if (!imageContentTypes.includes(head.ContentType ?? '') || !head.ContentLength)
      throw Object.assign(new Error('Incomplete media upload'), { statusCode: 409 })
    const object = await client.send(
      new GetObjectCommand({ Bucket: config.bucket, Key: key, Range: 'bytes=0-262143' }),
    )
    const bytes = Buffer.from(await object.Body!.transformToByteArray())
    const detected = readImage(bytes)
    if (
      !detected ||
      detected.type !== head.ContentType ||
      !validVariant(detected, sizeFor(options.kind, variant), options.kind)
    )
      throw Object.assign(new Error('Invalid media upload'), { statusCode: 400 })
    result[variant] = { key, bytes: Number(head.ContentLength) }
  }
  return result
}

export function publicMediaUrl(key: string) {
  const value = process.env.R2_PUBLIC_BASE_URL
  if (!value) throw new Error('R2_PUBLIC_BASE_URL is required')
  const base = new URL(value)
  if (base.protocol !== 'https:' || base.search || base.hash)
    throw new Error('R2_PUBLIC_BASE_URL must be an HTTPS origin')
  return `${base.toString().replace(/\/$/, '')}/${key}`
}

/**
 * Signed URL of a client photo, or null without one (or without private storage configured):
 * a missing photo must never break the list that carries it.
 */
export async function clientPhotoUrl(key: unknown) {
  if (!key) return null
  try {
    return await privateMediaUrl(String(key))
  } catch {
    return null
  }
}
