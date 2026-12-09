import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import {
  clinicRefParams,
  createAuthorizedRoute,
  type Authenticate,
} from '../../shared/tenant/authorized-route.js'
import type { TenantPool } from '../../shared/tenant/clinic-transaction.js'
import {
  clinicItemParams,
  dateSchema,
  isoDate,
  rolePermissions,
  uuidSchema,
} from '../../shared/tenant/route-helpers.js'
import {
  marketingLogoDataUrl,
  privateMediaUrl,
  privateStorageReady,
} from '../clinics/media-storage.js'
import { r2MarketingStorage, type MarketingStorage } from './engine/storage.js'

const postBody = {
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
    caption: { type: 'string', maxLength: 2200 },
    scheduledOn: { anyOf: [dateSchema, { type: 'null' }] },
    scheduledTime: {
      anyOf: [{ type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' }, { type: 'null' }],
    },
    channels: {
      type: 'array',
      maxItems: 5,
      uniqueItems: true,
      items: { type: 'string', enum: ['instagram', 'facebook', 'whatsapp', 'tiktok', 'google'] },
    },
    format: { type: 'string', enum: ['post', 'carousel', 'reels', 'stories', 'status'] },
    status: { type: 'string', enum: ['idea', 'planned', 'published'] },
    mediaItemId: { anyOf: [uuidSchema, { type: 'null' }] },
    /** An art of "Suas artes" (AI) that goes with this post. */
    creativeId: uuidSchema,
    notes: { type: 'string', maxLength: 1000 },
    /** Photos, ready videos and AI arts, in the order they go out. */
    attachments: {
      type: 'array',
      maxItems: 10,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'id'],
        properties: { kind: { type: 'string', enum: ['photo', 'art', 'video'] }, id: uuidSchema },
      },
    },
  },
} as const

type Attachment = { kind: 'photo' | 'art' | 'video'; id: string }
const videoMimes = ['video/mp4', 'video/quicktime', 'video/webm']
/** Small enough for the admin proxy (the host refuses bodies over 4.5 MB). */
export const videoPartSize = 3_500_000
export const videoMaxBytes = 100_000_000
const videoKey = (clinicId: string, id: string) => `${clinicId}/marketing-videos/${id}/video`
const videoPartKey = (clinicId: string, id: string, part: number) =>
  `${clinicId}/marketing-videos/${id}/part-${part}`
const attachmentsOf = (value: unknown) => (Array.isArray(value) ? (value as Attachment[]) : [])

const shortList = (maxItems: number, maxLength: number) =>
  ({
    type: 'array',
    maxItems,
    items: { type: 'string', maxLength },
  }) as const

const variablesSchema = {
  type: 'object',
  maxProperties: 40,
  propertyNames: { minLength: 1, maxLength: 40 },
  additionalProperties: { type: 'string', maxLength: 500 },
} as const

const brandBody = {
  type: 'object',
  additionalProperties: false,
  properties: {
    voice: { type: 'string', maxLength: 500 },
    audience: { type: 'string', maxLength: 500 },
    wordsUse: shortList(30, 60),
    wordsAvoid: shortList(30, 60),
    hashtags: shortList(30, 60),
    highlights: shortList(12, 120),
    rules: { type: 'string', maxLength: 1000 },
    variables: variablesSchema,
  },
} as const

const creativeBody = {
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
    kind: { type: 'string', enum: ['image', 'carousel', 'video', 'story', 'text'] },
    source: { type: 'string', enum: ['manual', 'ai'] },
    status: { type: 'string', enum: ['draft', 'approved', 'published', 'archived'] },
    caption: { type: 'string', maxLength: 2200 },
    hashtags: shortList(30, 60),
    prompt: { type: 'string', maxLength: 4000 },
    notes: { type: 'string', maxLength: 1000 },
    variables: variablesSchema,
    mediaItemId: { anyOf: [uuidSchema, { type: 'null' }] },
    postId: { anyOf: [uuidSchema, { type: 'null' }] },
  },
} as const

const textList = (value: unknown) => (Array.isArray(value) ? value.map(String) : [])
const textMap = (value: unknown): Record<string, string> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, String(item)]))
    : {}
const isoTime = (value: unknown) => (value ? new Date(String(value)).toISOString() : null)

/**
 * Marketing: calendário de postagens, memória da marca (o que a IA e a equipe usam para criar no
 * estilo do espaço) e biblioteca de criativos. Reading follows the Marketing page (client:read);
 * writing needs marketing:manage, re-checked by the SQL functions.
 */
export async function marketingRoutes(
  app: FastifyInstance,
  authenticate: Authenticate,
  pool: TenantPool | undefined,
  storage: MarketingStorage = r2MarketingStorage,
) {
  const authorized = createAuthorizedRoute(authenticate, pool)

  /** Signed URLs of what is attached to the posts; what was deleted since simply drops out. */
  async function resolveFiles(connection: SqlConnection, clinicId: string, files: Attachment[]) {
    const ids = (kind: Attachment['kind']) =>
      files.filter((file) => file.kind === kind).map((file) => file.id)
    const found = new Map<string, { thumbUrl: string | null; url: string }>()
    const photos = ids('photo')
    if (photos.length && privateStorageReady()) {
      const { rows } = await connection.query(
        `SELECT i.id, a.small_object_key, a.large_object_key FROM luminix.media_items i
           JOIN luminix.media_assets a ON a.clinic_id = i.clinic_id AND a.id = i.asset_id
          WHERE i.clinic_id = $1 AND i.id = ANY($2::uuid[]) AND i.status = 'active'`,
        [clinicId, photos],
      )
      for (const row of rows)
        found.set(`photo:${row.id}`, {
          thumbUrl: await privateMediaUrl(String(row.small_object_key)),
          url: await privateMediaUrl(String(row.large_object_key)),
        })
    }
    if (!storage.ready()) return found
    const arts = ids('art')
    if (arts.length) {
      const { rows } = await connection.query(
        `SELECT id, thumb_key, final_key FROM luminix.marketing_generations
          WHERE clinic_id = $1 AND id = ANY($2::uuid[]) AND hidden_at IS NULL
            AND final_key IS NOT NULL`,
        [clinicId, arts],
      )
      for (const row of rows)
        found.set(`art:${row.id}`, {
          thumbUrl: await storage.url(String(row.thumb_key ?? row.final_key)),
          url: await storage.url(String(row.final_key)),
        })
    }
    const videos = ids('video')
    if (videos.length) {
      const { rows } = await connection.query(
        `SELECT id FROM luminix.marketing_videos
          WHERE clinic_id = $1 AND id = ANY($2::uuid[]) AND status = 'ready'`,
        [clinicId, videos],
      )
      for (const row of rows)
        found.set(`video:${row.id}`, {
          thumbUrl: null,
          url: await storage.url(videoKey(clinicId, String(row.id))),
        })
    }
    return found
  }

  /** Deletes the videos that stopped being used by any post, and their files. */
  async function dropVideos(connection: SqlConnection, clinicId: string, ids: string[]) {
    const keys: string[] = []
    for (const id of ids) {
      const { rows } = await connection.query(
        'SELECT luminix.drop_marketing_video($1::uuid, $2::uuid) AS dropped',
        [clinicId, id],
      )
      if (rows[0]?.dropped === true) keys.push(videoKey(clinicId, id))
    }
    if (keys.length && storage.ready()) await storage.remove(keys).catch(() => null)
  }

  const videosOf = async (connection: SqlConnection, clinicId: string, postId: string) => {
    const { rows } = await connection.query(
      'SELECT attachments FROM luminix.marketing_posts WHERE clinic_id = $1 AND id = $2',
      [clinicId, postId],
    )
    return attachmentsOf(rows[0]?.attachments)
      .filter((file) => file.kind === 'video')
      .map((file) => file.id)
  }

  app.post<{ Params: { clinicId: string }; Body: { mime: string; bytes: number } }>(
    '/clinics/:clinicId/marketing/videos',
    {
      schema: {
        params: clinicRefParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['mime', 'bytes'],
          properties: {
            mime: { type: 'string', enum: videoMimes },
            bytes: { type: 'integer', minimum: 1, maximum: videoMaxBytes },
          },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        if (!storage.ready()) return reply.code(409).send({ error: 'Video storage not configured' })
        const id = randomUUID()
        await connection.query('SELECT luminix.start_marketing_video($1::uuid, $2::uuid, $3, $4)', [
          tenant.clinicId,
          id,
          request.body.mime,
          request.body.bytes,
        ])
        return { id, partSize: videoPartSize }
      }),
  )

  const videoParams = {
    type: 'object',
    additionalProperties: false,
    required: ['clinicId', 'videoId'],
    properties: { ...clinicRefParams.properties, videoId: uuidSchema },
  } as const
  const findUpload = async (connection: SqlConnection, clinicId: string, id: string) =>
    (
      await connection.query(
        `SELECT mime, bytes FROM luminix.marketing_videos
          WHERE clinic_id = $1 AND id = $2 AND status = 'uploading'`,
        [clinicId, id],
      )
    ).rows[0]

  app.put<{ Params: { clinicId: string; videoId: string; part: string }; Body: Buffer }>(
    '/clinics/:clinicId/marketing/videos/:videoId/parts/:part',
    {
      bodyLimit: videoPartSize,
      schema: {
        params: {
          ...videoParams,
          required: [...videoParams.required, 'part'],
          properties: {
            ...videoParams.properties,
            part: { type: 'string', pattern: '^[0-9]{1,2}$' },
          },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        const { videoId } = request.params
        const part = Number(request.params.part)
        const upload = await findUpload(connection, tenant.clinicId, videoId)
        if (!upload) return reply.code(404).send({ error: 'Not found' })
        const body = request.body
        if (
          !Buffer.isBuffer(body) ||
          !body.length ||
          part >= Math.ceil(Number(upload.bytes) / videoPartSize)
        )
          return reply.code(400).send({ error: 'Invalid video part' })
        await storage.put(
          videoPartKey(tenant.clinicId, videoId, part),
          body,
          'application/octet-stream',
        )
        return { received: part }
      }),
  )

  app.post<{ Params: { clinicId: string; videoId: string } }>(
    '/clinics/:clinicId/marketing/videos/:videoId/finish',
    { schema: { params: videoParams } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        const { videoId } = request.params
        const upload = await findUpload(connection, tenant.clinicId, videoId)
        if (!upload) return reply.code(404).send({ error: 'Not found' })
        const parts = Array.from(
          { length: Math.ceil(Number(upload.bytes) / videoPartSize) },
          (_, part) => videoPartKey(tenant.clinicId, videoId, part),
        )
        try {
          await storage.assemble(
            videoKey(tenant.clinicId, videoId),
            parts,
            String(upload.mime),
            Number(upload.bytes),
          )
        } catch (error) {
          request.log.warn({ event: 'marketing_video_failed', error: String(error) })
          return reply.code(409).send({ error: 'Incomplete video upload' })
        }
        await connection.query('SELECT luminix.finish_marketing_video($1::uuid, $2::uuid)', [
          tenant.clinicId,
          videoId,
        ])
        await storage.remove(parts).catch(() => null)
        return { id: videoId, url: await storage.url(videoKey(tenant.clinicId, videoId)) }
      }),
  )

  app.post<{
    Params: { clinicId: string }
    Body: {
      pieces: { id: string; creative: Record<string, unknown>; post?: Record<string, unknown> }[]
    }
  }>(
    '/clinics/:clinicId/marketing/plan',
    {
      bodyLimit: 131072,
      schema: {
        params: clinicRefParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['pieces'],
          properties: {
            pieces: {
              type: 'array',
              minItems: 1,
              maxItems: 14,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'creative'],
                properties: { id: uuidSchema, creative: creativeBody, post: postBody },
              },
            },
          },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        const pieces = [...request.body.pieces].sort((a, b) => a.id.localeCompare(b.id))
        if (new Set(pieces.map((piece) => piece.id)).size !== pieces.length)
          throw Object.assign(new Error('Duplicate pieces'), { statusCode: 400 })
        for (const { id, creative, post } of pieces) {
          await connection.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
            `${tenant.clinicId}:marketing:${id}`,
          ])
          const existing = await connection.query(
            'SELECT id FROM luminix.marketing_creatives WHERE clinic_id = $1 AND id = $2',
            [tenant.clinicId, id],
          )
          if (existing.rows.length) continue
          const mediaItemId = creative.mediaItemId ?? null
          if (post) {
            await connection.query(
              'SELECT luminix.save_marketing_post($1::uuid, $2::uuid, $3::jsonb, false)',
              [tenant.clinicId, id, JSON.stringify({ ...post, mediaItemId, status: 'planned' })],
            )
          }
          await connection.query(
            'SELECT luminix.save_marketing_creative($1::uuid, $2::uuid, $3::jsonb, false)',
            [
              tenant.clinicId,
              id,
              JSON.stringify({
                ...creative,
                source: 'manual',
                status: 'draft',
                postId: post ? id : null,
              }),
            ],
          )
        }
        return { ids: request.body.pieces.map((piece) => piece.id) }
      }),
  )

  app.get<{ Params: { clinicId: string }; Querystring: { from?: string; to?: string } }>(
    '/clinics/:clinicId/marketing/posts',
    {
      schema: {
        params: clinicRefParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { from: dateSchema, to: dateSchema },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'client:read', async (connection, tenant) => {
        const [posts, permissions] = await Promise.all([
          connection.query(
            `SELECT p.id, p.title, p.caption, p.scheduled_on, p.scheduled_time, p.channels,
                    p.format, p.status, p.media_item_id, a.large_object_key AS media_key,
                    p.notes, p.attachments,
                    creative.variables, creative.id AS creative_id, creative.art_key
               FROM luminix.marketing_posts p
               LEFT JOIN LATERAL (
                 SELECT c.id, c.variables,
                        (SELECT coalesce(g.thumb_key, g.final_key) FROM luminix.marketing_generations g
                          WHERE g.clinic_id = c.clinic_id AND g.creative_id = c.id
                          ORDER BY g.created_at DESC LIMIT 1) AS art_key
                   FROM luminix.marketing_creatives c
                  WHERE c.clinic_id = p.clinic_id AND c.post_id = p.id
                  ORDER BY (c.id = p.id) DESC, c.updated_at DESC LIMIT 1
               ) creative ON true
               LEFT JOIN luminix.media_items i ON i.clinic_id = p.clinic_id
                 AND i.id = p.media_item_id AND i.status = 'active'
               LEFT JOIN luminix.media_assets a ON a.clinic_id = i.clinic_id AND a.id = i.asset_id
              WHERE p.clinic_id = $1
                AND (p.scheduled_on IS NULL
                  OR (($2::date IS NULL OR p.scheduled_on >= $2::date)
                    AND ($3::date IS NULL OR p.scheduled_on <= $3::date)))
              ORDER BY p.scheduled_on NULLS FIRST, p.scheduled_time NULLS FIRST, p.created_at
              LIMIT 400`,
            [tenant.clinicId, request.query.from ?? null, request.query.to ?? null],
          ),
          rolePermissions(connection, tenant),
        ])
        const ready = privateStorageReady()
        const files = await resolveFiles(
          connection,
          tenant.clinicId,
          posts.rows.flatMap((row) => attachmentsOf(row.attachments)),
        )
        const filesOf = (row: Record<string, unknown>) =>
          attachmentsOf(row.attachments).flatMap((file) => {
            const urls = files.get(`${file.kind}:${file.id}`)
            return urls ? [{ kind: file.kind, id: file.id, ...urls }] : []
          })
        return {
          canManage: permissions.has('marketing:manage'),
          posts: await Promise.all(
            posts.rows.map(async (row) => ({
              id: String(row.id),
              notes: String(row.notes ?? ''),
              attachments: filesOf(row),
              title: String(row.title),
              caption: String(row.caption ?? ''),
              scheduledOn: row.scheduled_on ? isoDate(row.scheduled_on) : null,
              scheduledTime: row.scheduled_time ? String(row.scheduled_time) : null,
              channels: (row.channels ?? []) as string[],
              format: String(row.format),
              status: String(row.status),
              mediaItemId: row.media_item_id ? String(row.media_item_id) : null,
              variables: textMap(row.variables),
              creativeId: row.creative_id ? String(row.creative_id) : null,
              mediaUrl:
                ready && row.media_key
                  ? await privateMediaUrl(String(row.media_key), 900, true)
                  : (filesOf(row).find((file) => file.thumbUrl)?.thumbUrl ??
                    (row.art_key && storage.ready()
                      ? await storage.url(String(row.art_key))
                      : null)),
            })),
          ),
        }
      }),
  )

  app.put<{ Params: { clinicId: string; postId: string }; Body: Record<string, unknown> }>(
    '/clinics/:clinicId/marketing/posts/:postId',
    { bodyLimit: 16384, schema: { params: clinicItemParams('postId'), body: postBody } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        const { creativeId, ...body } = request.body
        const before = body.attachments
          ? await videosOf(connection, tenant.clinicId, request.params.postId)
          : []
        await connection.query(
          'SELECT luminix.save_marketing_post($1::uuid, $2::uuid, $3::jsonb, false)',
          [tenant.clinicId, request.params.postId, JSON.stringify(body)],
        )
        const kept = attachmentsOf(body.attachments).map((file) => file.id)
        await dropVideos(
          connection,
          tenant.clinicId,
          before.filter((id) => !kept.includes(id)),
        )
        // The chosen art goes with the post (and shows on its day in the calendar).
        if (typeof creativeId === 'string') {
          const found = (
            await connection.query(
              `SELECT title, kind, source, status, caption, hashtags, prompt, notes, variables,
                      media_item_id FROM luminix.marketing_creatives
                WHERE clinic_id = $1 AND id = $2`,
              [tenant.clinicId, creativeId],
            )
          ).rows[0]
          if (!found) return reply.code(400).send({ error: 'Invalid creative' })
          await connection.query(
            'SELECT luminix.save_marketing_creative($1::uuid, $2::uuid, $3::jsonb, false)',
            [
              tenant.clinicId,
              creativeId,
              JSON.stringify({
                title: found.title,
                kind: found.kind,
                source: found.source,
                status: found.status,
                caption: found.caption ?? '',
                hashtags: found.hashtags ?? [],
                prompt: found.prompt ?? '',
                notes: found.notes ?? '',
                variables: found.variables ?? {},
                mediaItemId: found.media_item_id,
                postId: request.params.postId,
              }),
            ],
          )
        }
        return { id: request.params.postId }
      }),
  )

  app.post<{ Params: { clinicId: string; postId: string } }>(
    '/clinics/:clinicId/marketing/posts/:postId/remove',
    { schema: { params: clinicItemParams('postId') } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        const videos = await videosOf(connection, tenant.clinicId, request.params.postId)
        await connection.query(
          "SELECT luminix.save_marketing_post($1::uuid, $2::uuid, '{}'::jsonb, true)",
          [tenant.clinicId, request.params.postId],
        )
        await dropVideos(connection, tenant.clinicId, videos)
        return { removed: true }
      }),
  )

  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/marketing/brand',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'client:read', async (connection, tenant) => {
        const [brand, permissions, defaults] = await Promise.all([
          connection.query(
            `SELECT voice, audience, words_use, words_avoid, hashtags, highlights, rules,
                    variables, updated_at
               FROM luminix.marketing_brand WHERE clinic_id = $1`,
            [tenant.clinicId],
          ),
          rolePermissions(connection, tenant),
          connection.query(
            `SELECT c.name, c.space_kind, s.theme, logo.small_object_key AS logo_key
               FROM luminix.clinics c
               LEFT JOIN luminix.clinic_settings s ON s.clinic_id = c.id
               LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
               LEFT JOIN luminix.media_assets logo ON logo.clinic_id = c.id
                 AND logo.id = p.logo_asset_id AND logo.status = 'ready'
              WHERE c.id = $1`,
            [tenant.clinicId],
          ),
        ])
        const row = brand.rows[0]
        const base = defaults.rows[0]
        const variables = textMap(row?.variables)
        const logoId = variables['marca.logo']
        let logoKey = base?.logo_key ? String(base.logo_key) : null
        let logoIsPrivate = false
        if (privateStorageReady() && logoId && /^[0-9a-f-]{36}$/i.test(logoId)) {
          const { rows } = await connection.query(
            `SELECT a.small_object_key FROM luminix.media_items i
               JOIN luminix.media_folders f ON f.clinic_id = i.clinic_id AND f.id = i.folder_id
               JOIN luminix.media_assets a ON a.clinic_id = i.clinic_id AND a.id = i.asset_id
              WHERE i.clinic_id = $1 AND i.id::text = $2 AND i.status = 'active'
                AND f.system_key = 'marketing' AND a.status = 'ready'`,
            [tenant.clinicId, logoId],
          )
          if (rows[0]?.small_object_key) {
            logoKey = String(rows[0].small_object_key)
            logoIsPrivate = true
          }
        }
        const logoUrl = logoKey ? await marketingLogoDataUrl(logoKey, logoIsPrivate) : null
        return {
          canManage: permissions.has('marketing:manage'),
          identity: {
            name: String(base?.name ?? ''),
            kind: String(base?.space_kind ?? ''),
            theme: String(base?.theme ?? ''),
            logoUrl,
          },
          brand: {
            voice: String(row?.voice ?? ''),
            audience: String(row?.audience ?? ''),
            wordsUse: textList(row?.words_use),
            wordsAvoid: textList(row?.words_avoid),
            hashtags: textList(row?.hashtags),
            highlights: textList(row?.highlights),
            rules: String(row?.rules ?? ''),
            variables,
            updatedAt: isoTime(row?.updated_at),
          },
        }
      }),
  )

  app.put<{ Params: { clinicId: string }; Body: Record<string, unknown> }>(
    '/clinics/:clinicId/marketing/brand',
    { bodyLimit: 65536, schema: { params: clinicRefParams, body: brandBody } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query('SELECT luminix.save_marketing_brand($1::uuid, $2::jsonb)', [
          tenant.clinicId,
          JSON.stringify(request.body),
        ])
        return { saved: true }
      }),
  )

  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/marketing/creatives',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'client:read', async (connection, tenant) => {
        const [creatives, permissions] = await Promise.all([
          connection.query(
            `SELECT c.id, c.title, c.kind, c.source, c.status, c.caption, c.hashtags, c.prompt,
                    c.notes, c.variables, c.media_item_id, c.post_id, c.created_at, c.updated_at,
                    coalesce(a.small_object_key, g.thumb_key) AS media_key,
                    coalesce(a.large_object_key, g.final_key) AS download_key
               FROM luminix.marketing_creatives c
               LEFT JOIN luminix.marketing_generations g
                 ON g.clinic_id = c.clinic_id AND g.creative_id = c.id
               LEFT JOIN luminix.media_items i ON i.clinic_id = c.clinic_id
                 AND i.id = c.media_item_id AND i.status = 'active'
               LEFT JOIN luminix.media_assets a ON a.clinic_id = i.clinic_id AND a.id = i.asset_id
              WHERE c.clinic_id = $1
              ORDER BY c.updated_at DESC
              LIMIT 300`,
            [tenant.clinicId],
          ),
          rolePermissions(connection, tenant),
        ])
        const ready = storage.ready()
        return {
          canManage: permissions.has('marketing:manage'),
          creatives: await Promise.all(
            creatives.rows.map(async (row) => ({
              id: String(row.id),
              title: String(row.title),
              kind: String(row.kind),
              source: String(row.source),
              status: String(row.status),
              caption: String(row.caption ?? ''),
              hashtags: textList(row.hashtags),
              prompt: String(row.prompt ?? ''),
              notes: String(row.notes ?? ''),
              variables: textMap(row.variables),
              mediaItemId: row.media_item_id ? String(row.media_item_id) : null,
              postId: row.post_id ? String(row.post_id) : null,
              createdAt: isoTime(row.created_at),
              updatedAt: isoTime(row.updated_at),
              mediaUrl: ready && row.media_key ? await storage.url(String(row.media_key)) : null,
              downloadUrl:
                ready && row.download_key
                  ? await storage.url(
                      String(row.download_key),
                      String(row.download_key).endsWith('.jpg') ? 'criativo.jpg' : 'criativo.webp',
                    )
                  : null,
            })),
          ),
        }
      }),
  )

  app.put<{ Params: { clinicId: string; creativeId: string }; Body: Record<string, unknown> }>(
    '/clinics/:clinicId/marketing/creatives/:creativeId',
    { bodyLimit: 65536, schema: { params: clinicItemParams('creativeId'), body: creativeBody } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query(
          'SELECT luminix.save_marketing_creative($1::uuid, $2::uuid, $3::jsonb, false)',
          [tenant.clinicId, request.params.creativeId, JSON.stringify(request.body)],
        )
        return { id: request.params.creativeId }
      }),
  )

  app.post<{ Params: { clinicId: string; creativeId: string } }>(
    '/clinics/:clinicId/marketing/creatives/:creativeId/remove',
    { schema: { params: clinicItemParams('creativeId') } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query(
          "SELECT luminix.save_marketing_creative($1::uuid, $2::uuid, '{}'::jsonb, true)",
          [tenant.clinicId, request.params.creativeId],
        )
        return { removed: true }
      }),
  )
}
