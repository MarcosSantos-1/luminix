import type { FastifyBaseLogger } from 'fastify'
import sharp from 'sharp'
import { readImage } from '../../clinics/media-storage.js'

import type { SqlConnection } from '../../../shared/database/migrations.js'
import type { TenantPool } from '../../../shared/tenant/clinic-transaction.js'
import { comparisonImage } from './comparison.js'
import { comparisonPrompt, photoWindows, placePhotos, windowTemplate } from './comparison-art.js'
import type { Brief } from './brief.js'
import { compose, type Composition } from './compose.js'
import type { MarketingConfig } from './config.js'
import { compositionOf, pieceTexts } from './content.js'
import { directionRequest, readDirection, truthProblems } from './direction.js'
import { AiError, type AiClient, type AiResult, type ImageRequest } from './openai.js'
import { paletteOf } from './identity.js'
import type { Usage } from './pricing.js'
import { imagePrompt } from './production.js'
import { judge, readReview, reviewRequest, type QualityResult, type Review } from './quality.js'
import { referenceById, shortlistReferences } from './references.js'
import { marketingKey, type MarketingStorage } from './storage.js'
import { formats, type Direction, type Format, type Piece } from './types.js'

export type EngineDeps = {
  pool: TenantPool
  ai: AiClient
  storage: MarketingStorage
  config: MarketingConfig
  log: Pick<FastifyBaseLogger, 'info' | 'warn'>
  /** Keeps the machine awake while a piece is being made (Fly stops idle machines). */
  keepAlive?: () => void
}

/** A job whose process died is taken again after this long; a live one keeps renewing it. */
const leaseSeconds = 90

type Job = {
  clinicId: string
  id: string
  campaignId: string
  format: Format
  mode: 'auto' | 'integral' | 'hybrid'
  direction: Direction | null
  baseKey: string | null
  version: number
  retries: number
  brief: Brief
  concept: Direction | null
  pending: Format[]
  sibling: string | null
}

/** A short transaction scoped to one clinic: AI calls never hold a database connection. */
/** Stored uploads may be WebP, PNG or JPEG: the model is told which. */
function photoInput(name: string, bytes: Buffer) {
  const type = readImage(bytes)?.type ?? 'image/webp'
  return { name: `${name}.${type.slice(6)}`, type, bytes }
}

async function scoped<T>(
  pool: TenantPool,
  clinicId: string,
  work: (connection: SqlConnection) => Promise<T>,
) {
  const connection = await pool.connect()
  let discard = false
  try {
    await connection.query('BEGIN')
    await connection.query("SELECT set_config('luminix.clinic_id', $1, true)", [clinicId])
    const value = await work(connection)
    await connection.query('COMMIT')
    return value
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => (discard = true))
    throw error
  } finally {
    connection.release(discard)
  }
}

async function claim(pool: TenantPool) {
  const connection = await pool.connect()
  try {
    const { rows } = await connection.query(
      'SELECT * FROM luminix.claim_marketing_generation($1)',
      [leaseSeconds],
    )
    return rows[0]
      ? { clinicId: String(rows[0].clinic_id), id: String(rows[0].generation_id) }
      : null
  } finally {
    connection.release()
  }
}

async function load(pool: TenantPool, clinicId: string, id: string): Promise<Job> {
  return scoped(pool, clinicId, async (connection) => {
    const row = (
      await connection.query(
        `SELECT g.campaign_id, g.format, g.mode, g.direction, g.base_key, g.version, g.retries,
                c.brief, c.concept
           FROM luminix.marketing_generations g
           JOIN luminix.marketing_campaigns c
             ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
          WHERE g.clinic_id = $1 AND g.id = $2`,
        [clinicId, id],
      )
    ).rows[0]
    if (!row) throw new Error('Generation not found')
    const siblings = (
      await connection.query(
        `SELECT format, base_key, status FROM luminix.marketing_generations
          WHERE clinic_id = $1 AND campaign_id = $2 AND id <> $3 ORDER BY created_at, id`,
        [clinicId, row.campaign_id, id],
      )
    ).rows
    return {
      clinicId,
      id,
      campaignId: String(row.campaign_id),
      format: row.format as Format,
      mode: row.mode as Job['mode'],
      direction: row.direction as Direction | null,
      baseKey: row.base_key ? String(row.base_key) : null,
      version: Number(row.version),
      retries: Number(row.retries),
      brief: row.brief as Brief,
      concept: row.concept as Direction | null,
      pending: siblings
        .filter((item) => item.status === 'queued')
        .map((item) => item.format as Format),
      sibling: String(siblings.find((item) => item.base_key)?.base_key ?? '') || null,
    }
  })
}

async function save(deps: EngineDeps, job: Job, patch: Record<string, unknown>) {
  await scoped(deps.pool, job.clinicId, (connection) =>
    connection.query('SELECT luminix.marketing_engine_save($1::uuid, $2::uuid, $3::jsonb)', [
      job.clinicId,
      job.id,
      JSON.stringify({ releaseSeconds: leaseSeconds, ...patch }),
    ]),
  )
}

async function record(
  deps: EngineDeps,
  job: { clinicId: string; id: string | null },
  purpose: string,
  result: { model: string; usage: Usage; costUsd: number },
) {
  await scoped(deps.pool, job.clinicId, (connection) =>
    connection.query('SELECT luminix.record_marketing_usage($1::uuid, $2::uuid, $3::jsonb)', [
      job.clinicId,
      job.id,
      JSON.stringify({ purpose, model: result.model, costUsd: result.costUsd, ...result.usage }),
    ]),
  )
}

/** Runs one paid call and records its cost, including calls that were charged and then failed. */
export async function paid<T>(
  deps: EngineDeps,
  job: { clinicId: string; id: string | null },
  purpose: string,
  call: () => Promise<AiResult<T>>,
) {
  try {
    const result = await call()
    await record(deps, job, purpose, result)
    return result
  } catch (error) {
    if (error instanceof AiError && error.spent) await record(deps, job, purpose, error.spent)
    throw error
  }
}

async function direct(deps: EngineDeps, job: Job): Promise<Direction> {
  await save(deps, job, { status: 'directing' })
  const wanted = job.concept ? [job.format] : [...new Set([job.format, ...job.pending])]
  const done = job.concept?.pieces.find((piece) => piece.format === job.format)
  if (job.concept && done) return { ...job.concept, pieces: [done] }
  const references = job.concept
    ? job.concept.referenceIds.flatMap((id) => referenceById(id) ?? [])
    : shortlistReferences({
        objective: job.brief.request.objective,
        family: job.brief.request.family,
        formats: wanted,
        identity: job.brief.identity,
        recent: job.brief.recentReferences,
        seed: job.campaignId,
      })
  const request = directionRequest({
    model: deps.config.directionModel,
    brief: job.brief,
    formats: wanted,
    references,
    keep: job.concept ?? undefined,
  })
  if (job.brief.request.beforeAfter && job.brief.request.exactHeadline) {
    for (const key of [job.brief.media.beforeKey, job.brief.media.afterKey]) {
      if (!key) throw new Error('Missing comparison photo')
      const preview = await sharp(await deps.storage.get(key))
        .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
        .jpeg()
        .toBuffer()
      request.content.push({
        type: 'input_image',
        image_url: 'data:image/jpeg;base64,' + preview.toString('base64'),
      })
    }
  }
  let direction: Direction | null = null
  let problems: string[] = []
  // One correction round at most: invented facts are never accepted.
  for (let attempt = 0; attempt < 2 && !direction; attempt += 1) {
    const result = await paid(deps, job, 'direction', () =>
      deps.ai.structured(
        problems.length
          ? {
              ...request,
              content: [
                ...request.content,
                { type: 'input_text', text: `Corrija e refaça: ${problems.join('; ')}` },
              ],
            }
          : request,
      ),
    )
    try {
      const candidate = readDirection(request.schema as never, result.data, job.brief, wanted)
      if (job.concept) {
        candidate.concept = job.concept.concept
        candidate.copy = job.concept.copy
        candidate.family = job.concept.family
        candidate.mode = job.concept.mode
        candidate.referenceIds = job.concept.referenceIds
      }
      problems = truthProblems(candidate.copy, job.brief)
      if (!problems.length) direction = candidate
    } catch (error) {
      problems = [(error as Error).message]
    }
  }
  if (!direction) throw new AiError('invalid', problems.join('; ').slice(0, 200))
  return direction
}

/** The model draws the whole design; the client's two photos go into it untouched. */
async function beforeAfter(
  deps: EngineDeps,
  job: Job,
  direction: Direction,
  piece: Piece,
  fix?: string,
): Promise<{ bytes: Buffer; prompt: string }> {
  const { beforeKey, afterKey, logoKey, logoPrivate } = job.brief.media
  if (!beforeKey || !afterKey) throw new Error('Missing comparison photo')
  const photos = [await deps.storage.get(beforeKey), await deps.storage.get(afterKey)]
  const style = direction.comparison
  const logo =
    style?.showBrand && logoKey
      ? await deps.storage.get(logoKey, !logoPrivate).catch(() => null)
      : null
  const [width, height] = formats[job.format].generate.split('x').map(Number) as [number, number]
  const titleBelow = style?.titlePosition === 'bottom'
  const { stacked, windows } = await photoWindows(photos, width, height, style?.layout, titleBelow)
  const inputs: NonNullable<ImageRequest['inputs']> = [
    { name: 'layout.png', type: 'image/png', bytes: await windowTemplate(width, height, windows) },
  ]
  if (logo) inputs.push(photoInput('logo', logo))
  const palette = paletteOf(job.brief.identity)
  let prompt = ''
  // A drawing that covered or lost a window is asked again once.
  for (const again of [false, true]) {
    prompt = comparisonPrompt({
      brief: piece.imageBrief,
      texts: pieceTexts(job.brief, direction),
      stacked,
      business: job.brief.business.name,
      colors: `main ${palette.primary}, secondary ${palette.secondary}, accent ${palette.accent}`,
      hasLogo: Boolean(logo),
      signed: Boolean(style?.showBrand),
      titleBelow,
      smallTitle: style?.smallTitle,
      fix: again
        ? 'the two windows must stay whole, flat green, exactly where the layout guide has them.'
        : fix,
    })
    const art = await paid(deps, job, 'image', () =>
      deps.ai.image({
        model: deps.config.imageModel,
        prompt,
        size: formats[job.format].generate,
        quality: deps.config.imageQuality,
        inputs,
      }),
    )
    const bytes = await placePhotos(art.data, photos)
    if (bytes) return { bytes, prompt }
    deps.log.warn(
      { event: 'marketing_windows_redrawn', generationId: job.id },
      'The drawing lost a photo window',
    )
  }
  deps.log.warn({ event: 'marketing_windows_lost', generationId: job.id }, 'Composed by code')
  // Last resort, so the owner still gets the piece: the code composes it on a plain background.
  const plain = await sharp({
    create: { width, height, channels: 3, background: palette.primary },
  })
    .png()
    .toBuffer()
  return {
    bytes: await comparisonImage(
      photos[0]!,
      photos[1]!,
      job.brief.request.exactHeadline!,
      style,
      plain,
      {
        logo: null,
        name: job.brief.business.name,
        cta: direction.copy.cta || 'Saiba mais',
        primary: job.brief.identity.primary,
      },
    ),
    prompt,
  }
}

async function generate(
  deps: EngineDeps,
  job: Job,
  direction: Direction,
  fix?: string,
): Promise<{ bytes: Buffer; prompt: string }> {
  const piece = direction.pieces.find((item) => item.format === job.format)!
  if (job.brief.request.beforeAfter && job.brief.request.exactHeadline)
    return beforeAfter(deps, job, direction, piece, fix)
  const own = job.brief.media.photoKey
  if (own && direction.mode === 'hybrid') {
    // The space's own authorized photo: nothing to pay for.
    return { bytes: await deps.storage.get(own), prompt: 'Foto do acervo' }
  }
  const references = direction.referenceIds.flatMap((id) => referenceById(id) ?? [])
  const inputs: NonNullable<ImageRequest['inputs']> = []
  if (direction.mode === 'integral' && job.brief.media.logoKey && !job.brief.request.minimal) {
    const logo = await deps.storage
      .get(job.brief.media.logoKey, !job.brief.media.logoPrivate)
      .catch(() => null)
    if (logo) inputs.push(photoInput('logo', logo))
  }
  if (own) inputs.push(photoInput('photo', await deps.storage.get(own)))
  const { beforeKey, afterKey } = job.brief.media
  if (beforeKey && afterKey) {
    inputs.push(photoInput('antes', await deps.storage.get(beforeKey)))
    inputs.push(photoInput('depois', await deps.storage.get(afterKey)))
  }
  if (job.sibling) {
    inputs.push({
      name: 'campaign.webp',
      type: 'image/webp',
      bytes: await deps.storage.get(job.sibling),
    })
  }
  // The image model refuses scenes that suggest a bare body. Retry with stricter wardrobe and
  // framing, then with no people, before failing the piece (each refused call is free).
  let prompt = ''
  let result: Awaited<ReturnType<EngineDeps['ai']['image']>> | null = null
  for (const caution of [0, 1, 2] as const) {
    prompt = imagePrompt({
      brief: job.brief,
      direction,
      piece,
      references,
      hasSibling: Boolean(job.sibling),
      fix,
      caution,
    })
    try {
      result = await paid(deps, job, 'image', () =>
        deps.ai.image({
          model: deps.config.imageModel,
          prompt,
          size: formats[job.format].generate,
          quality: deps.config.imageQuality,
          inputs,
        }),
      )
      break
    } catch (error) {
      if (!(error instanceof AiError && error.code === 'moderation' && caution < 2)) throw error
      deps.log.warn(
        { event: 'marketing_image_refused', generationId: job.id, caution },
        'Image refused by safety, retrying with more caution',
      )
    }
  }
  if (!result) throw new AiError('moderation')
  return { bytes: result.data, prompt }
}

async function assetsFor(deps: EngineDeps, brief: Brief, composition: Composition) {
  let logo: Buffer | null = null
  if (brief.media.logoKey && composition.layout.logo.show) {
    logo = await deps.storage.get(brief.media.logoKey, !brief.media.logoPrivate).catch(() => null)
  }
  const digits = brief.business.whatsapp?.replace(/\D/g, '')
  return { logo, qr: brief.request.showQr && digits ? `https://wa.me/${digits}` : null }
}

export async function runGeneration(deps: EngineDeps, clinicId: string, id: string) {
  const job = await load(deps.pool, clinicId, id)
  let direction: Direction
  if (job.direction) direction = job.direction
  else {
    const full = await direct(deps, job)
    const own = full.pieces.find((item) => item.format === job.format)!
    direction = { ...full, pieces: [own] }
    await save(deps, job, {
      concept: full,
      direction,
      family: direction.family,
      mode: direction.mode,
      references: direction.referenceIds,
      models: { direction: deps.config.directionModel },
    })
  }
  const piece = direction.pieces[0]!
  const composition = compositionOf(job.brief, direction, piece)
  const assets = await assetsFor(deps, job.brief, composition)

  let retries = job.retries
  let baseKey = job.baseKey
  let base: Buffer | null = baseKey ? await deps.storage.get(baseKey) : null
  let fix: string | undefined
  let result: QualityResult
  let image: Buffer
  let thumb: Buffer
  for (;;) {
    if (!base) {
      await save(deps, job, { status: 'generating' })
      const generated = await generate(deps, job, direction, fix)
      const { format } = await sharp(generated.bytes).metadata()
      base =
        format === 'webp'
          ? generated.bytes
          : await sharp(generated.bytes).webp({ quality: 93 }).toBuffer()
      baseKey = marketingKey(clinicId, id, retries + 1, 'base.webp')
      await deps.storage.put(baseKey, base, 'image/webp')
      // Saved before anything else: a crash from here on never pays for this image again.
      await save(deps, job, {
        baseKey,
        prompt: generated.prompt,
        models: {
          image:
            job.brief.media.photoKey && direction.mode === 'hybrid'
              ? 'acervo'
              : deps.config.imageModel,
        },
      })
    }
    await save(deps, job, { status: 'composing' })
    const composed = await compose(composition, { photo: base, ...assets })
    image = composed.image
    thumb = composed.thumb

    await save(deps, job, { status: 'reviewing' })
    let review: Review | null = null
    try {
      const small = await sharp(image).resize(1024, 1024, { fit: 'inside' }).webp().toBuffer()
      const answer = await paid(deps, job, 'review', () =>
        deps.ai.structured(
          reviewRequest({
            model: deps.config.reviewModel,
            brief: job.brief,
            direction,
            format: job.format,
            content: composition.content,
            image: small,
          }),
        ),
      )
      review = readReview(answer.data)
    } catch (error) {
      deps.log.warn(
        { event: 'marketing_review_failed', code: (error as AiError).code },
        'Review failed',
      )
    }
    result = judge(composed.checks, review, direction.mode === 'integral')
    const reused = job.brief.media.photoKey && direction.mode === 'hybrid'
    if (!result.retry || retries >= deps.config.maxAutoRetries || reused) break
    retries += 1
    deps.log.info(
      { event: 'marketing_review_redraw', generationId: job.id, issues: result.issues },
      'Drawn again after the review',
    )
    fix = review?.fix
    base = null
    await save(deps, job, { baseKey: null, retries })
  }

  const finalKey = marketingKey(clinicId, id, job.version, 'final.jpg')
  const thumbKey = marketingKey(clinicId, id, job.version, 'thumb.webp')
  await deps.storage.put(finalKey, image, 'image/jpeg')
  await deps.storage.put(thumbKey, thumb, 'image/webp')
  await scoped(deps.pool, clinicId, (connection) =>
    connection.query('SELECT luminix.marketing_engine_publish($1::uuid, $2::uuid, $3::jsonb)', [
      clinicId,
      id,
      JSON.stringify({
        title: `${direction.concept.name} · ${formats[job.format].label}`,
        caption: [direction.copy.caption, direction.copy.hashtags.join(' ')]
          .filter(Boolean)
          .join('\n\n'),
        hashtags: direction.copy.hashtags,
      }),
    ]),
  )
  await save(deps, job, {
    status: result.status,
    composition,
    quality: result,
    finalKey,
    thumbKey,
    errorCode: null,
    models: { review: deps.config.reviewModel },
  })
}

/** Takes one pending generation, if any. Returns whether there was work. */
export async function processNext(deps: EngineDeps) {
  const next = await claim(deps.pool)
  if (!next) return false
  const job = { clinicId: next.clinicId, id: next.id } as Job
  const beat = setInterval(() => {
    deps.keepAlive?.()
    void save(deps, job, {}).catch(() => undefined)
  }, 20_000)
  try {
    await runGeneration(deps, next.clinicId, next.id)
    deps.log.info({ event: 'marketing_generation_done', generationId: next.id }, 'Piece done')
  } catch (error) {
    clearInterval(beat)
    const code = error instanceof AiError ? error.code : 'internal'
    deps.log.warn(
      {
        event: 'marketing_generation_failed',
        generationId: next.id,
        code,
        detail: error instanceof AiError ? error.detail : (error as Error).message.slice(0, 200),
      },
      'Piece failed',
    )
    const temporary = code === 'rate_limit' || code === 'unavailable' || code === 'internal'
    // Temporary problems wait and try again (three claims at most); the rest fail at once.
    await save(
      deps,
      job,
      temporary ? { releaseSeconds: 60, errorCode: code } : { status: 'failed', errorCode: code },
    )
  } finally {
    clearInterval(beat)
  }
  return true
}

/**
 * Processes the queue inside the API, one piece at a time (256 MB machine). The panel polls while
 * a piece is being made, which keeps the machine awake.
 */
export function startMarketingWorker(deps: EngineDeps, everyMs = 4000) {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      while (await processNext(deps)) {
        // Next one right away.
      }
    } catch (error) {
      deps.log.warn(
        { event: 'marketing_worker_failed', error: (error as Error).message },
        'Marketing worker failed',
      )
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void tick(), everyMs)
  timer.unref()
  return () => clearInterval(timer)
}
