import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

import {
  createR2ClientFor,
  readPrivateR2Config,
  readR2Config,
} from '../../../shared/integrations/r2/client.js'

/**
 * Arquivos do motor no bucket PRIVADO, separados por espaço:
 * {clinicId}/marketing/{geração}/v{n}-(base|final|thumb). Leitura só por URL assinada.
 */
export type MarketingStorage = {
  ready(): boolean
  put(key: string, body: Buffer, type: string): Promise<void>
  /** Only for what the owner approved to be seen by clients: the public bucket. */
  publish(key: string, body: Buffer, type: string): Promise<void>
  /** `publicBucket` only for the clinic logo, which already lives there. */
  get(key: string, publicBucket?: boolean): Promise<Buffer>
  url(key: string, download?: string): Promise<string>
}

export const marketingKey = (
  clinicId: string,
  generationId: string,
  version: number,
  name: 'base.webp' | 'final.jpg' | 'thumb.webp',
) => `${clinicId}/marketing/${generationId}/v${version}-${name}`

function privateConfig() {
  const config = readPrivateR2Config()
  if (!config) throw Object.assign(new Error('Private storage unavailable'), { statusCode: 503 })
  return config
}

export const r2MarketingStorage: MarketingStorage = {
  ready() {
    try {
      return readPrivateR2Config() !== null
    } catch {
      return false
    }
  },
  async put(key, body, type) {
    const config = privateConfig()
    await createR2ClientFor(config).send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: body,
        ContentType: type,
        CacheControl: 'private, max-age=900',
      }),
    )
  },
  async publish(key, body, type) {
    const config = readR2Config()
    await createR2ClientFor(config).send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: body,
        ContentType: type,
        CacheControl: 'public, max-age=86400',
      }),
    )
  },
  async get(key, publicBucket = false) {
    const config = publicBucket ? readR2Config() : privateConfig()
    const response = await createR2ClientFor(config).send(
      new GetObjectCommand({ Bucket: config.bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(20_000) },
    )
    if (!response.Body || Number(response.ContentLength ?? 0) > 20_000_000)
      throw new Error('Object unavailable')
    return Buffer.from(await response.Body.transformToByteArray())
  },
  async url(key, download) {
    const config = privateConfig()
    return getSignedUrl(
      createR2ClientFor(config),
      new GetObjectCommand({
        Bucket: config.bucket,
        Key: key,
        ...(download ? { ResponseContentDisposition: `attachment; filename="${download}"` } : {}),
      }),
      { expiresIn: 900 },
    )
  },
}
