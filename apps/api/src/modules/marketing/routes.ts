import type { FastifyInstance } from 'fastify'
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
import { privateMediaUrl, privateStorageReady } from '../clinics/media-storage.js'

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
  },
} as const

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
) {
  const authorized = createAuthorizedRoute(authenticate, pool)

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
                    p.format, p.status, p.media_item_id, a.small_object_key AS media_key
               FROM luminix.marketing_posts p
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
        return {
          canManage: permissions.has('marketing:manage'),
          posts: await Promise.all(
            posts.rows.map(async (row) => ({
              id: String(row.id),
              title: String(row.title),
              caption: String(row.caption ?? ''),
              scheduledOn: row.scheduled_on ? isoDate(row.scheduled_on) : null,
              scheduledTime: row.scheduled_time ? String(row.scheduled_time) : null,
              channels: (row.channels ?? []) as string[],
              format: String(row.format),
              status: String(row.status),
              mediaItemId: row.media_item_id ? String(row.media_item_id) : null,
              mediaUrl:
                ready && row.media_key ? await privateMediaUrl(String(row.media_key)) : null,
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
        await connection.query(
          'SELECT luminix.save_marketing_post($1::uuid, $2::uuid, $3::jsonb, false)',
          [tenant.clinicId, request.params.postId, JSON.stringify(request.body)],
        )
        return { id: request.params.postId }
      }),
  )

  app.post<{ Params: { clinicId: string; postId: string } }>(
    '/clinics/:clinicId/marketing/posts/:postId/remove',
    { schema: { params: clinicItemParams('postId') } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query(
          "SELECT luminix.save_marketing_post($1::uuid, $2::uuid, '{}'::jsonb, true)",
          [tenant.clinicId, request.params.postId],
        )
        return { removed: true }
      }),
  )

  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/marketing/brand',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'client:read', async (connection, tenant) => {
        const [brand, permissions] = await Promise.all([
          connection.query(
            `SELECT voice, audience, words_use, words_avoid, hashtags, highlights, rules,
                    variables, updated_at
               FROM luminix.marketing_brand WHERE clinic_id = $1`,
            [tenant.clinicId],
          ),
          rolePermissions(connection, tenant),
        ])
        const row = brand.rows[0]
        return {
          canManage: permissions.has('marketing:manage'),
          brand: {
            voice: String(row?.voice ?? ''),
            audience: String(row?.audience ?? ''),
            wordsUse: textList(row?.words_use),
            wordsAvoid: textList(row?.words_avoid),
            hashtags: textList(row?.hashtags),
            highlights: textList(row?.highlights),
            rules: String(row?.rules ?? ''),
            variables: textMap(row?.variables),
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
                    a.small_object_key AS media_key
               FROM luminix.marketing_creatives c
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
        const ready = privateStorageReady()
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
              mediaUrl:
                ready && row.media_key ? await privateMediaUrl(String(row.media_key)) : null,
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
