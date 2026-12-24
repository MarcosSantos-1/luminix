import { channels } from '../whatsapp/provider.js'
import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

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
  rolePermissions,
  uuidSchema,
  isoDate,
} from '../../shared/tenant/route-helpers.js'
import type { TenantContext } from '../../shared/tenant/tenant-context.js'
import {
  authorizedPhotos,
  beforeAfterPhotos,
  buildBrief,
  businessContext,
  type PieceRequest,
} from './context.js'
import type { Brief } from './engine/brief.js'
import {
  createPiece,
  createRentalBanner,
  fail,
  items,
  limitsOf,
  treatmentName,
} from './requests.js'

export { treatmentName }
import { compose, type Composition } from './engine/compose.js'
import { marketingConfig, type MarketingConfig } from './engine/config.js'
import { allowedNumbers, truthProblems } from './engine/direction.js'
import { families, familyIds } from './engine/families.js'
import { paletteOf, themes } from './engine/identity.js'
import { createOpenAi, type AiClient } from './engine/openai.js'
import { object, parse, list, text } from './engine/schemas.js'
import { marketingKey, r2MarketingStorage, type MarketingStorage } from './engine/storage.js'
import { formatIds, objectives, textRoles, type Content, type Format } from './engine/types.js'
import { paid } from './engine/worker.js'

export type MarketingAiDeps = {
  config?: MarketingConfig
  storage?: MarketingStorage
  ai?: AiClient
}

const color = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }
const shortText = (maxLength: number) => ({ type: 'string', maxLength })
const choice = (values: readonly string[]) => ({ type: 'string', enum: [...values] })
const nullableUuid = { anyOf: [uuidSchema, { type: 'null' }] }
const formatList = {
  type: 'array',
  minItems: 1,
  maxItems: 4,
  uniqueItems: true,
  items: choice(formatIds),
}

const identityBody = {
  type: 'object',
  additionalProperties: false,
  properties: {
    primary: color,
    secondary: color,
    accent: color,
    intensity: choice(['soft', 'balanced', 'vivid']),
    typography: choice(['auto', 'serif', 'sans', 'condensed', 'script', 'alternative']),
    sophistication: choice(['casual', 'balanced', 'premium']),
    boldness: choice(['calm', 'balanced', 'bold']),
    textAmount: choice(['little', 'medium']),
    photos: choice(['people', 'details', 'auto', 'none']),
    geometry: choice(['little', 'medium', 'strong']),
    families: { type: 'array', maxItems: 4, uniqueItems: true, items: choice(familyIds) },
    tone: shortText(200),
    avoid: { type: 'array', maxItems: 12, items: shortText(60) },
  },
}

const campaignBody = {
  type: 'object',
  additionalProperties: false,
  required: ['requestKey', 'objective', 'formats'],
  properties: {
    requestKey: uuidSchema,
    objective: choice(objectives),
    formats: formatList,
    family: choice(['auto', ...familyIds]),
    mode: choice(['auto', 'integral', 'hybrid']),
    instructions: shortText(600),
    occasion: shortText(80),
    serviceId: nullableUuid,
    promotionId: nullableUuid,
    packageId: nullableUuid,
    photoItemId: nullableUuid,
    beforePhotoId: nullableUuid,
    afterPhotoId: nullableUuid,
    showPrice: { type: 'boolean' },
    showContact: { type: 'boolean' },
    showQr: { type: 'boolean' },
    priceCents: { anyOf: [{ type: 'integer', minimum: 1, maximum: 100000000 }, { type: 'null' }] },
    percent: { anyOf: [{ type: 'integer', minimum: 1, maximum: 90 }, { type: 'null' }] },
    validUntil: { anyOf: [dateSchema, { type: 'null' }] },
    eventDate: { anyOf: [dateSchema, { type: 'null' }] },
    conditions: shortText(200),
  },
}

/** Motor de direção criativa (ADR-048). The OpenAI key never leaves the server. */
export async function marketingAiRoutes(
  app: FastifyInstance,
  authenticate: Authenticate,
  pool: TenantPool | undefined,
  deps: MarketingAiDeps = {},
) {
  const authorized = createAuthorizedRoute(authenticate, pool)
  const config = deps.config ?? marketingConfig()
  const storage = deps.storage ?? r2MarketingStorage
  const ai = deps.ai ?? createOpenAi(config.apiKey)
  const enabled = () => Boolean(deps.ai || config.apiKey) && storage.ready()

  /** Runs one authorized transaction and hands its value back, so slow work can happen after. */
  async function inTenant<T>(
    request: FastifyRequest<{ Params: { clinicId: string } }>,
    reply: FastifyReply,
    permission: string,
    work: (connection: SqlConnection, tenant: TenantContext) => Promise<T>,
  ): Promise<{ value: T; tenant: TenantContext } | null> {
    let done: { value: T; tenant: TenantContext } | null = null
    await authorized(request, reply, permission, async (connection, tenant) => {
      done = { value: await work(connection, tenant), tenant }
    })
    return reply.sent ? null : done
  }

  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/marketing/ai',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'client:read', async (connection, tenant) => {
        const context = await businessContext(connection, tenant.clinicId)
        const [permissions, services, promotions, usage, photos, pairs] = await Promise.all([
          rolePermissions(connection, tenant),
          connection.query(
            `SELECT id, name, category, price_cents, price_type FROM luminix.services
              WHERE clinic_id = $1 AND status = 'active' ORDER BY name LIMIT 200`,
            [tenant.clinicId],
          ),
          connection.query(
            `SELECT p.id, p.name, p.percent,
                    array_agg(ps.service_id) AS service_ids
               FROM luminix.promotions p
               JOIN luminix.promotion_services ps
                 ON ps.clinic_id = p.clinic_id AND ps.promotion_id = p.id
              WHERE p.clinic_id = $1 AND p.status = 'active'
                AND (p.ends_on IS NULL OR p.ends_on >= luminix.clinic_today())
              GROUP BY p.id ORDER BY p.created_at DESC LIMIT 30`,
            [tenant.clinicId],
          ),
          connection.query('SELECT luminix.marketing_clinic_usage($1::uuid) AS usage', [
            tenant.clinicId,
          ]),
          authorizedPhotos(connection, tenant.clinicId),
          beforeAfterPhotos(connection, tenant.clinicId),
        ])
        const ready = storage.ready()
        return {
          enabled: enabled(),
          whatsappEnabled: channels().some((c) => c.clinicId === tenant.clinicId),
          canManage: permissions.has('marketing:manage'),
          business: context.business,
          identity: context.identity,
          palette: paletteOf(context.identity),
          savedIdentity: context.saved,
          spaceTheme: context.spaceTheme,
          themes: Object.entries(themes).map(([id, [primary, secondary, accent]]) => ({
            id,
            primary,
            secondary,
            accent,
          })),
          hasLogo: Boolean(context.logoKey),
          families: Object.values(families).map(({ id, label, use }) => ({ id, label, use })),
          services: services.rows.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            category: String(row.category ?? ''),
            priceCents: Number(row.price_cents),
            priceType: String(row.price_type),
          })),
          promotions: promotions.rows.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            percent: Number(row.percent),
            serviceIds: (row.service_ids as unknown[]).map(String),
          })),
          photos: ready
            ? await Promise.all(
                photos.map(async (row) => ({
                  id: String(row.id),
                  title: String(row.title ?? ''),
                  url: await storage.url(String(row.small_object_key)),
                })),
              )
            : [],
          beforeAfterPhotos: ready
            ? await Promise.all(
                pairs.map(async (row) => ({
                  id: String(row.id),
                  title: String(row.title ?? ''),
                  url: await storage.url(String(row.small_object_key)),
                  folder: row.in_before_after ? 'before_after' : 'other',
                  clientId: row.client_id ? String(row.client_id) : null,
                  clientName: row.client_name ? String(row.client_name) : null,
                  createdAt: new Date(String(row.created_at)).toISOString(),
                })),
              )
            : [],
          usage: {
            images: Number((usage.rows[0]?.usage as { images?: number })?.images ?? 0),
            imageLimit: config.clinicMonthlyImages,
          },
        }
      }),
  )

  app.put<{ Params: { clinicId: string }; Body: Record<string, unknown> }>(
    '/clinics/:clinicId/marketing/ai/identity',
    { bodyLimit: 8192, schema: { params: clinicRefParams, body: identityBody } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query('SELECT luminix.save_marketing_visual($1::uuid, $2::jsonb)', [
          tenant.clinicId,
          JSON.stringify(request.body),
        ])
        return { saved: true }
      }),
  )

  app.post<{ Params: { clinicId: string }; Body: PieceRequest & { requestKey: string } }>(
    '/clinics/:clinicId/marketing/ai/campaigns',
    { bodyLimit: 8192, schema: { params: clinicRefParams, body: campaignBody } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        if (!enabled()) throw fail(409, 'Marketing AI not configured')
        const { requestKey, ...body } = request.body
        const made = await createPiece(connection, tenant.clinicId, requestKey, body, config)
        return { id: made.campaignId }
      }),
  )

  app.post<{
    Params: { clinicId: string; campaignId: string }
    Body: { formats: Format[] }
  }>(
    '/clinics/:clinicId/marketing/ai/campaigns/:campaignId/materials',
    {
      schema: {
        params: clinicItemParams('campaignId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['formats'],
          properties: { formats: formatList },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        if (!enabled()) throw fail(409, 'Marketing AI not configured')
        // A repeated tap while the same format is still being made adds nothing.
        const pending = (
          await connection.query(
            `SELECT format FROM luminix.marketing_generations
              WHERE clinic_id = $1 AND campaign_id = $2
                AND status NOT IN ('ready', 'attention', 'failed')`,
            [tenant.clinicId, request.params.campaignId],
          )
        ).rows.map((row) => String(row.format))
        const wanted = request.body.formats.filter((format) => !pending.includes(format))
        if (wanted.length)
          await connection.query(
            'SELECT luminix.add_marketing_materials($1::uuid, $2::uuid, $3::jsonb, $4::jsonb)',
            [
              tenant.clinicId,
              request.params.campaignId,
              JSON.stringify(items(wanted, 'auto', config)),
              JSON.stringify(limitsOf(config)),
            ],
          )
        return { added: wanted.length }
      }),
  )

  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/marketing/ai/campaigns',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'client:read', async (connection, tenant) => {
        const [campaigns, generations, permissions] = await Promise.all([
          connection.query(
            // The latest ones, plus every promotion flyer (the promotion card shows them).
            `SELECT id, title, kind, concept, brief->'facts' AS facts, created_at,
                    brief #>> '{request,packageId}' AS package_id,
                    -- Flyers made before the id was kept are found by the promotion's name.
                    coalesce(brief #>> '{request,promotionId}',
                      (SELECT p.id::text FROM luminix.promotions p
                        WHERE p.clinic_id = $1 AND p.name = brief->>'promotionName' LIMIT 1)
                    ) AS promotion_id
               FROM luminix.marketing_campaigns WHERE clinic_id = $1 AND id IN (
                 (SELECT id FROM luminix.marketing_campaigns WHERE clinic_id = $1
                   ORDER BY created_at DESC LIMIT 60)
                 UNION
                 (SELECT id FROM luminix.marketing_campaigns WHERE clinic_id = $1
                     AND (brief #>> '{request,promotionId}' IS NOT NULL
                    OR brief ? 'promotionName' OR brief #>> '{request,packageId}' IS NOT NULL)
                   ORDER BY created_at DESC LIMIT 60))
              ORDER BY created_at DESC`,
            [tenant.clinicId],
          ),
          connection.query(
            `SELECT g.id, g.campaign_id, g.format, g.mode, g.status, g.family, g.composition,
                    g.quality, g.cost_usd, g.final_key, g.thumb_key, g.version, g.error_code,
                    g.creative_id, m.status AS approval, m.caption, f.rating,
                    b.status AS app_banner,
                    -- Last day on the app: the rental day, or the end of the promotion.
                    coalesce(b.expires_on, r.ends_on) AS banner_until,
                    CASE WHEN b.status = 'approved'
                      THEN greatest(0, luminix.clinic_today() - b.decided_at::date) END AS active_days,
                    b.rental_id IS NOT NULL AS rental_banner,
                    b.archived_at IS NOT NULL AS archived_by_hand,
                    b.archived_at IS NOT NULL OR coalesce(
                      b.expires_on < luminix.clinic_today()
                      OR (b.rental_id IS NOT NULL AND coalesce(r.ends_on < luminix.clinic_today(), true)),
                      false) AS archived
               FROM luminix.marketing_generations g
               LEFT JOIN luminix.marketing_creatives m
                 ON m.clinic_id = g.clinic_id AND m.id = g.creative_id
               LEFT JOIN luminix.marketing_app_banners b
                 ON b.clinic_id = g.clinic_id AND b.generation_id = g.id
               LEFT JOIN luminix.resource_rentals r
                 ON r.clinic_id = b.clinic_id AND r.id = b.rental_id
               LEFT JOIN luminix.marketing_feedback f ON f.clinic_id = g.clinic_id
                 AND f.generation_id = g.id AND f.membership_id = $2
              WHERE g.clinic_id = $1 AND g.hidden_at IS NULL AND g.campaign_id IN (
                (SELECT id FROM luminix.marketing_campaigns WHERE clinic_id = $1
                  ORDER BY created_at DESC LIMIT 60)
                UNION
                (SELECT id FROM luminix.marketing_campaigns WHERE clinic_id = $1
                    AND (brief #>> '{request,promotionId}' IS NOT NULL
                    OR brief ? 'promotionName' OR brief #>> '{request,packageId}' IS NOT NULL)
                  ORDER BY created_at DESC LIMIT 60))
              ORDER BY g.created_at, g.id`,
            [tenant.clinicId, tenant.membershipId],
          ),
          rolePermissions(connection, tenant),
        ])
        const ready = storage.ready()
        const pieces = await Promise.all(
          generations.rows.map(async (row) => {
            const composition = row.composition as Composition | null
            const quality = row.quality as { issues?: string[] } | null
            return {
              campaignId: String(row.campaign_id),
              id: String(row.id),
              format: String(row.format),
              mode: String(row.mode),
              status: String(row.status),
              family: String(row.family),
              version: Number(row.version),
              costUsd: Number(row.cost_usd),
              errorCode: row.error_code ? String(row.error_code) : null,
              issues: quality?.issues ?? [],
              creativeId: row.creative_id ? String(row.creative_id) : null,
              approval: row.approval ? String(row.approval) : null,
              caption: String(row.caption ?? ''),
              rating: row.rating == null ? null : Number(row.rating),
              appBanner: row.app_banner ? String(row.app_banner) : null,
              archived: row.archived === true,
              archivedByHand: row.archived_by_hand === true,
              bannerUntil: row.banner_until ? isoDate(row.banner_until) : null,
              activeDays: row.active_days == null ? null : Number(row.active_days),
              rentalBanner: row.rental_banner === true,
              editable: Boolean(composition?.typeset),
              content: composition?.content ?? null,
              palette: composition?.palette ?? null,
              thumbUrl: ready && row.thumb_key ? await storage.url(String(row.thumb_key)) : null,
              imageUrl: ready && row.final_key ? await storage.url(String(row.final_key)) : null,
              downloadUrl:
                ready && row.final_key
                  ? await storage.url(String(row.final_key), `luminix-${row.format}.jpg`)
                  : null,
            }
          }),
        )
        return {
          canManage: permissions.has('marketing:manage'),
          campaigns: campaigns.rows
            .filter((row) => pieces.some((piece) => piece.campaignId === String(row.id)))
            .map((row) => {
              const concept = row.concept as {
                concept?: { idea?: string }
                copy?: { caption?: string; whatsappMessage?: string; hashtags?: string[] }
              } | null
              return {
                id: String(row.id),
                title: String(row.title),
                kind: String(row.kind),
                createdAt: new Date(String(row.created_at)).toISOString(),
                promotionId: row.promotion_id ? String(row.promotion_id) : null,
                packageId: row.package_id ? String(row.package_id) : null,
                idea: concept?.concept?.idea ?? '',
                caption: [concept?.copy?.caption, concept?.copy?.hashtags?.join(' ')]
                  .filter(Boolean)
                  .join('\n\n'),
                whatsapp: concept?.copy?.whatsappMessage ?? '',
                pieces: pieces.filter((piece) => piece.campaignId === String(row.id)),
              }
            }),
        }
      }),
  )

  // Texts and colors change without paying for a new image.
  app.put<{
    Params: { clinicId: string; generationId: string }
    Body: {
      version: number
      content?: Record<string, string>
      palette?: Record<string, string>
    }
  }>(
    '/clinics/:clinicId/marketing/ai/generations/:generationId',
    {
      bodyLimit: 8192,
      schema: {
        params: clinicItemParams('generationId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['version'],
          properties: {
            version: { type: 'integer', minimum: 1 },
            content: {
              type: 'object',
              additionalProperties: false,
              properties: Object.fromEntries(textRoles.map((role) => [role, shortText(120)])),
            },
            palette: {
              type: 'object',
              additionalProperties: false,
              properties: {
                primary: color,
                secondary: color,
                accent: color,
                dark: color,
                light: color,
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { generationId } = request.params
      const loaded = await inTenant(
        request,
        reply,
        'marketing:manage',
        async (connection, tenant) => {
          const row = (
            await connection.query(
              `SELECT g.composition, g.base_key, g.version, g.status, c.brief
                 FROM luminix.marketing_generations g
                 JOIN luminix.marketing_campaigns c
                   ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
                WHERE g.clinic_id = $1 AND g.id = $2`,
              [tenant.clinicId, generationId],
            )
          ).rows[0]
          if (!row) throw Object.assign(new Error('Not found'), { code: 'P0002' })
          const composition = row.composition as Composition | null
          if (!composition?.typeset || !row.base_key) throw fail(400, 'This piece cannot be edited')
          if (Number(row.version) !== request.body.version) throw fail(409, 'Piece changed; reload')
          return { composition, baseKey: String(row.base_key), brief: row.brief as Brief }
        },
      )
      if (!loaded) return reply
      const { composition, baseKey, brief } = loaded.value
      const content = { ...composition.content, ...request.body.content } as Content
      for (const role of textRoles) if (!content[role]) delete content[role]
      const next: Composition = {
        ...composition,
        content,
        palette: { ...composition.palette, ...request.body.palette },
      }
      let key: { final: string; thumb: string }
      try {
        const logo =
          brief.media.logoKey && next.layout.logo.show
            ? await storage.get(brief.media.logoKey, !brief.media.logoPrivate).catch(() => null)
            : null
        const digits = brief.business.whatsapp?.replace(/\D/g, '')
        const result = await compose(next, {
          photo: await storage.get(baseKey),
          logo,
          qr: brief.request.showQr && digits ? `https://wa.me/${digits}` : null,
        })
        const version = request.body.version + 1
        const clinicId = loaded.tenant.clinicId
        key = {
          // A random suffix: two edits racing never overwrite each other's file.
          final: marketingKey(clinicId, generationId, version, 'final.jpg').replace(
            '.jpg',
            `-${randomUUID().slice(0, 6)}.jpg`,
          ),
          thumb: marketingKey(clinicId, generationId, version, 'thumb.webp').replace(
            '.webp',
            `-${randomUUID().slice(0, 6)}.webp`,
          ),
        }
        await storage.put(key.final, result.image, 'image/jpeg')
        await storage.put(key.thumb, result.thumb, 'image/webp')
      } catch (error) {
        request.log.warn({ event: 'marketing_recompose_failed', error: (error as Error).message })
        return reply.code(503).send({ error: 'Clinic unavailable' })
      }
      return authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query(
          'SELECT luminix.save_marketing_composition($1::uuid, $2::uuid, $3::integer, $4::jsonb)',
          [
            tenant.clinicId,
            generationId,
            request.body.version,
            JSON.stringify({ composition: next, finalKey: key.final, thumbKey: key.thumb }),
          ],
        )
        return { saved: true }
      })
    },
  )

  app.post<{
    Params: { clinicId: string; generationId: string }
    Body: { rating: number; tags?: string[]; comment?: string }
  }>(
    '/clinics/:clinicId/marketing/ai/generations/:generationId/feedback',
    {
      schema: {
        params: clinicItemParams('generationId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['rating'],
          properties: {
            rating: { type: 'integer', enum: [-1, 1] },
            tags: { type: 'array', maxItems: 8, items: shortText(40) },
            comment: shortText(300),
          },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query(
          'SELECT luminix.save_marketing_feedback($1::uuid, $2::uuid, $3::jsonb)',
          [tenant.clinicId, request.params.generationId, JSON.stringify(request.body)],
        )
        return { saved: true }
      }),
  )

  // The caption written (or rewritten) by hand or by the AI, kept with the art.
  app.put<{ Params: { clinicId: string; generationId: string }; Body: { caption: string } }>(
    '/clinics/:clinicId/marketing/ai/generations/:generationId/caption',
    {
      bodyLimit: 8192,
      schema: {
        params: clinicItemParams('generationId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['caption'],
          properties: { caption: shortText(2200) },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        const row = (
          await connection.query(
            `SELECT m.id, m.title, m.kind, m.source, m.status, m.hashtags, m.prompt, m.notes,
                    m.variables, m.media_item_id, m.post_id
               FROM luminix.marketing_generations g
               JOIN luminix.marketing_creatives m
                 ON m.clinic_id = g.clinic_id AND m.id = g.creative_id
              WHERE g.clinic_id = $1 AND g.id = $2 AND g.hidden_at IS NULL`,
            [tenant.clinicId, request.params.generationId],
          )
        ).rows[0]
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P0002' })
        await connection.query(
          'SELECT luminix.save_marketing_creative($1::uuid, $2::uuid, $3::jsonb, false)',
          [
            tenant.clinicId,
            row.id,
            JSON.stringify({
              title: row.title,
              kind: row.kind,
              source: row.source,
              status: row.status,
              caption: request.body.caption.trim(),
              hashtags: row.hashtags ?? [],
              prompt: row.prompt ?? '',
              notes: row.notes ?? '',
              variables: row.variables ?? {},
              mediaItemId: row.media_item_id,
              postId: row.post_id,
            }),
          ],
        )
        return { saved: true }
      }),
  )

  // Releasing a rental makes its 2:1 app banner. It waits for approval before clients see it.
  app.post<{ Params: { clinicId: string }; Body: { rentalId: string; requestKey: string } }>(
    '/clinics/:clinicId/marketing/ai/app-banners',
    {
      schema: {
        params: clinicRefParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['rentalId', 'requestKey'],
          properties: { rentalId: uuidSchema, requestKey: uuidSchema },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        if (!enabled()) throw fail(409, 'Marketing AI not configured')
        const { rentalId, requestKey } = request.body
        const made = await createRentalBanner(
          connection,
          tenant.clinicId,
          rentalId,
          requestKey,
          config,
        )
        return { created: Boolean(made) }
      }),
  )

  app.post<{
    Params: { clinicId: string; generationId: string }
    Body: { approved: boolean }
  }>(
    '/clinics/:clinicId/marketing/ai/app-banners/:generationId',
    {
      schema: {
        params: clinicItemParams('generationId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['approved'],
          properties: { approved: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) => {
      const { generationId } = request.params
      const { approved } = request.body
      const loaded = await inTenant(
        request,
        reply,
        'marketing:manage',
        async (connection, tenant) => {
          const row = (
            await connection.query(
              `SELECT final_key FROM luminix.marketing_generations
                WHERE clinic_id = $1 AND id = $2 AND format = 'banner' AND hidden_at IS NULL`,
              [tenant.clinicId, generationId],
            )
          ).rows[0]
          if (!row) throw Object.assign(new Error('Not found'), { code: 'P0002' })
          if (approved && !row.final_key) throw fail(409, 'Banner not ready')
          return row.final_key ? String(row.final_key) : null
        },
      )
      if (!loaded) return reply
      let key: string | null = null
      if (approved) {
        key = `${loaded.tenant.clinicId}/marketing-banners/${generationId}-${randomUUID().slice(0, 8)}.jpg`
        try {
          await storage.publish(key, await storage.get(loaded.value!), 'image/jpeg')
        } catch (error) {
          request.log.warn({ event: 'marketing_banner_publish_failed', error: String(error) })
          return reply.code(503).send({ error: 'Clinic unavailable' })
        }
      }
      return authorized(
        request,
        reply,
        'marketing:manage',
        async (connection, tenant) => {
          await connection.query(
            'SELECT luminix.decide_marketing_app_banner($1::uuid, $2::uuid, $3, $4)',
            [tenant.clinicId, generationId, approved ? 'approved' : 'removed', key],
          )
          return { saved: true }
        },
        undefined,
        true,
      )
    },
  )

  // "Arquivar" (and rejecting one that waits for approval); "Restaurar" brings it back.
  app.post<{
    Params: { clinicId: string; generationId: string }
    Body: { archived: boolean }
  }>(
    '/clinics/:clinicId/marketing/ai/app-banners/:generationId/archive',
    {
      schema: {
        params: clinicItemParams('generationId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['archived'],
          properties: { archived: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) =>
      authorized(
        request,
        reply,
        'marketing:manage',
        async (connection, tenant) => {
          await connection.query(
            'SELECT luminix.archive_marketing_app_banner($1::uuid, $2::uuid, $3)',
            [tenant.clinicId, request.params.generationId, request.body.archived],
          )
          return { saved: true }
        },
        undefined,
        true,
      ),
  )

  // Removes an art from the screens (and from the app, when it is a banner).
  app.delete<{ Params: { clinicId: string; generationId: string } }>(
    '/clinics/:clinicId/marketing/ai/generations/:generationId',
    { schema: { params: clinicItemParams('generationId') } },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        await connection.query('SELECT luminix.hide_marketing_generation($1::uuid, $2::uuid)', [
          tenant.clinicId,
          request.params.generationId,
        ])
        return { deleted: true }
      }),
  )

  // Every app banner of the space, for the control on the home page.
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/marketing/ai/app-banners',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'client:read', async (connection, tenant) => {
        const [banners, permissions] = await Promise.all([
          connection.query(
            `SELECT g.id, c.title, g.thumb_key, b.status, e.name AS equipment,
                    coalesce(b.expires_on, r.ends_on) AS ends_on
               FROM luminix.marketing_generations g
               JOIN luminix.marketing_campaigns c
                 ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
               LEFT JOIN luminix.marketing_app_banners b
                 ON b.clinic_id = g.clinic_id AND b.generation_id = g.id
               LEFT JOIN luminix.resource_rentals r
                 ON r.clinic_id = b.clinic_id AND r.id = b.rental_id
               LEFT JOIN luminix.resources e ON e.clinic_id = r.clinic_id AND e.id = r.resource_id
              WHERE g.clinic_id = $1 AND g.format = 'banner' AND g.hidden_at IS NULL
                AND g.final_key IS NOT NULL
                AND b.archived_at IS NULL
                AND NOT coalesce(
                  b.expires_on < luminix.clinic_today()
                  OR (b.rental_id IS NOT NULL
                      AND coalesce(r.ends_on < luminix.clinic_today(), true)), false)
              ORDER BY (b.status = 'approved') DESC NULLS LAST, g.created_at DESC LIMIT 24`,
            [tenant.clinicId],
          ),
          rolePermissions(connection, tenant),
        ])
        const ready = storage.ready()
        return {
          canManage: permissions.has('marketing:manage'),
          banners: await Promise.all(
            banners.rows.map(async (row) => ({
              id: String(row.id),
              title: String(row.equipment ?? row.title),
              status: row.status ? String(row.status) : 'pending',
              endsOn: isoDate(row.ends_on),
              thumbUrl: ready && row.thumb_key ? await storage.url(String(row.thumb_key)) : null,
            })),
          ),
        }
      }),
  )

  // "Refazer": a new piece from the same request plus the owner's note. The old one stays.
  app.post<{
    Params: { clinicId: string; generationId: string }
    Body: { note: string; requestKey: string }
  }>(
    '/clinics/:clinicId/marketing/ai/generations/:generationId/redo',
    {
      schema: {
        params: clinicItemParams('generationId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['note', 'requestKey'],
          properties: {
            note: { type: 'string', minLength: 1, maxLength: 500 },
            requestKey: uuidSchema,
          },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, 'marketing:manage', async (connection, tenant) => {
        if (!enabled()) throw fail(409, 'Marketing AI not configured')
        const row = (
          await connection.query(
            `SELECT g.format, c.id AS campaign_id, c.title, c.brief, b.rental_id
               FROM luminix.marketing_generations g
               JOIN luminix.marketing_campaigns c
                 ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
               LEFT JOIN luminix.marketing_app_banners b
                 ON b.clinic_id = g.clinic_id AND b.generation_id = g.id
              WHERE g.clinic_id = $1 AND g.id = $2`,
            [tenant.clinicId, request.params.generationId],
          )
        ).rows[0]
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P0002' })
        const brief = row.brief as Brief
        brief.revisionRoot ??= String(row.campaign_id)
        const note = request.body.note.trim()
        brief.request.instructions = [
          brief.request.instructions,
          `Refaça a peça levando em conta este pedido da dona: ${note}`,
        ]
          .filter(Boolean)
          .join('\n')
          .slice(0, 1200)
        brief.request.formats = [String(row.format) as Format]
        if (row.rental_id && !brief.request.minimal) {
          // Banners made before the clean layout also come back clean.
          brief.request.minimal = {
            headline: treatmentName(
              brief.service?.name ?? String(row.title).replace(/^Banner · /, ''),
            ),
            cta: 'Agende sua sessão',
          }
          brief.service = null
          brief.media.logoKey = null
          brief.request.instructions = `Banner limpo do app: só o título, a data e a chamada. Sem selos nem etiquetas.\nRefaça a peça levando em conta este pedido da dona: ${note}`
        }
        const list = items([String(row.format) as Format], 'integral', config)
        const { rows } = await connection.query(
          `SELECT luminix.create_marketing_campaign($1::uuid, $2::uuid, $3::uuid, $4::jsonb,
                    $5::jsonb, $6::jsonb) AS id`,
          [
            tenant.clinicId,
            randomUUID(),
            request.body.requestKey,
            JSON.stringify({ title: String(row.title).slice(0, 120), kind: 'single', brief }),
            JSON.stringify(list),
            JSON.stringify(limitsOf(config)),
          ],
        )
        const made = await connection.query(
          `SELECT id FROM luminix.marketing_generations
            WHERE clinic_id = $1 AND campaign_id = $2 AND id = $3`,
          [tenant.clinicId, rows[0]!.id, list[0]!.id],
        )
        if (made.rows.length && row.rental_id)
          await connection.query(
            'SELECT luminix.link_marketing_app_banner($1::uuid, $2::uuid, $3::uuid)',
            [tenant.clinicId, list[0]!.id, String(row.rental_id)],
          )
        return { id: String(rows[0]!.id) }
      }),
  )

  const captionSchema = object({
    captions: list(text(), 'Três legendas diferentes'),
    whatsapp: text(),
    hashtags: list(text()),
  })

  app.post<{ Params: { clinicId: string }; Body: PieceRequest }>(
    '/clinics/:clinicId/marketing/ai/captions',
    {
      bodyLimit: 8192,
      schema: {
        params: clinicRefParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['objective'],
          properties: {
            objective: choice(objectives),
            instructions: shortText(600),
            occasion: shortText(80),
            serviceId: nullableUuid,
            showPrice: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const loaded = await inTenant(
        request,
        reply,
        'marketing:manage',
        async (connection, tenant) => {
          if (!enabled()) throw fail(409, 'Marketing AI not configured')
          await connection.query(
            'SELECT luminix.marketing_check_budget($1::uuid, $2::numeric, $3::jsonb)',
            [tenant.clinicId, 0.01, JSON.stringify(limitsOf(config))],
          )
          return buildBrief(connection, tenant.clinicId, {
            ...request.body,
            formats: ['portrait'],
            family: 'auto',
            mode: 'auto',
          })
        },
      )
      if (!loaded) return reply
      const brief = loaded.value
      try {
        const result = await paid(
          { pool: pool!, ai, storage, config, log: request.log },
          { clinicId: loaded.tenant.clinicId, id: null },
          'captions',
          () =>
            ai.structured({
              model: config.textModel,
              instructions:
                'Escreva legendas em português do Brasil para um espaço de beleza ou estúdio. Use somente os fatos informados; escreva sempre a mensagem de WhatsApp, enviada pelo espaço para a cliente, sem telefone; nunca invente preço, desconto, prazo, resultado, depoimento ou garantia.',
              content: [
                {
                  type: 'input_text',
                  text: JSON.stringify({
                    // No phone numbers: the writer never needs them and must not repeat them.
                    negocio: {
                      nome: brief.business.name,
                      tipo: brief.business.kind,
                      categorias: brief.business.categories,
                    },
                    servico: brief.service,
                    fatos: brief.facts,
                    pedido: brief.request,
                    marca: brief.voice,
                    tom: brief.identity.tone,
                  }),
                },
              ],
              schemaName: 'captions',
              schema: captionSchema,
              maxOutputTokens: 2500,
              effort: 'low',
            }),
        )
        const answer = parse<{ captions: string[]; whatsapp: string; hashtags: string[] }>(
          captionSchema,
          result.data,
        )
        // Anything with an invented number or promise is dropped.
        const clean = (value: string) =>
          truthProblems(
            {
              kicker: '',
              headline: [],
              accent: '',
              subtitle: '',
              cta: '',
              caption: value,
              whatsappMessage: '',
              hashtags: [],
            },
            brief,
          ).length === 0
        return {
          captions: answer.captions.filter(clean).slice(0, 3),
          whatsapp: clean(answer.whatsapp) ? answer.whatsapp : '',
          hashtags: answer.hashtags
            .filter((tag) => (tag.match(/\d+/g) ?? []).every((n) => allowedNumbers(brief).has(n)))
            .slice(0, 12),
        }
      } catch (error) {
        request.log.warn({ event: 'marketing_captions_failed', code: (error as Error).message })
        return reply.code(503).send({ error: 'Clinic unavailable' })
      }
    },
  )
}
