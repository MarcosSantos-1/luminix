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
  isoDate,
  rolePermissions,
  uuidSchema,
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

const reserve = { low: 0.05, medium: 0.12, high: 0.35 }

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

const limitsOf = (config: MarketingConfig) => ({
  globalDayUsd: config.globalDailyUsd,
  globalMonthUsd: config.globalMonthlyUsd,
  clinicMonthUsd: config.clinicMonthlyUsd,
  clinicMonthImages: config.clinicMonthlyImages,
})

/** "Depilação a laser: axilas" → "Depilação a laser": a machine banner is about the treatment. */
export const treatmentName = (value: string) =>
  value.split(/\s*[:(|–—]\s*|\s+-\s+/)[0]!.trim() || value.trim()

const fail = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode })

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

  // The main piece goes first: the others reuse its image to keep the campaign together.
  const priority: Format[] = ['portrait', 'square', 'story', 'banner']
  const items = (list: Format[], mode: string) =>
    [...list]
      .sort((a, b) => priority.indexOf(a) - priority.indexOf(b))
      .map((format) => ({
        id: randomUUID(),
        format,
        mode,
        reserveUsd: reserve[config.imageQuality],
      }))

  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/marketing/ai',
    { schema: { params: clinicRefParams } },
    async (request, reply) =>
      authorized(request, reply, 'client:read', async (connection, tenant) => {
        const context = await businessContext(connection, tenant.clinicId)
        const [permissions, services, promotions, usage, photos, pairs] = await Promise.all([
          rolePermissions(connection, tenant),
          connection.query(
            `SELECT id, name, price_cents, price_type FROM luminix.services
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
        const body: PieceRequest & { requestKey: string } = {
          ...request.body,
          family: request.body.family ?? 'auto',
          mode: request.body.mode ?? 'auto',
        }
        if (!body.serviceId && !body.instructions?.trim() && !body.occasion?.trim())
          throw fail(400, 'Say what to promote')
        const brief = await buildBrief(connection, tenant.clinicId, body)
        const title = (
          body.occasion?.trim() ||
          brief.service?.name ||
          body.instructions!.trim()
        ).slice(0, 120)
        const { rows } = await connection.query(
          `SELECT luminix.create_marketing_campaign($1::uuid, $2::uuid, $3::uuid, $4::jsonb,
                    $5::jsonb, $6::jsonb) AS id`,
          [
            tenant.clinicId,
            randomUUID(),
            body.requestKey,
            JSON.stringify({
              title,
              kind: body.formats.length > 1 ? 'campaign' : 'single',
              brief,
            }),
            JSON.stringify(items(body.formats, body.mode)),
            JSON.stringify(limitsOf(config)),
          ],
        )
        return { id: String(rows[0]!.id) }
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
              JSON.stringify(items(wanted, 'auto')),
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
            `SELECT id, title, kind, concept, brief->'facts' AS facts, created_at
               FROM luminix.marketing_campaigns WHERE clinic_id = $1
              ORDER BY created_at DESC LIMIT 30`,
            [tenant.clinicId],
          ),
          connection.query(
            `SELECT g.id, g.campaign_id, g.format, g.mode, g.status, g.family, g.composition,
                    g.quality, g.cost_usd, g.final_key, g.thumb_key, g.version, g.error_code,
                    g.creative_id, m.status AS approval, m.caption, f.rating,
                    b.status AS app_banner
               FROM luminix.marketing_generations g
               LEFT JOIN luminix.marketing_creatives m
                 ON m.clinic_id = g.clinic_id AND m.id = g.creative_id
               LEFT JOIN luminix.marketing_app_banners b
                 ON b.clinic_id = g.clinic_id AND b.generation_id = g.id
               LEFT JOIN luminix.marketing_feedback f ON f.clinic_id = g.clinic_id
                 AND f.generation_id = g.id AND f.membership_id = $2
              WHERE g.clinic_id = $1 AND g.campaign_id IN (
                SELECT id FROM luminix.marketing_campaigns WHERE clinic_id = $1
                 ORDER BY created_at DESC LIMIT 30)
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
          campaigns: campaigns.rows.map((row) => {
            const concept = row.concept as {
              concept?: { idea?: string }
              copy?: { caption?: string; whatsappMessage?: string; hashtags?: string[] }
            } | null
            return {
              id: String(row.id),
              title: String(row.title),
              kind: String(row.kind),
              createdAt: new Date(String(row.created_at)).toISOString(),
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
        // One banner at a time per rental, even with two quick taps on different screens.
        await connection.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `${tenant.clinicId}:banner:${rentalId}`,
        ])
        const rental = (
          await connection.query(
            `SELECT r.starts_on, r.ends_on, e.name, e.id AS equipment_id
               FROM luminix.resource_rentals r
               JOIN luminix.resources e ON e.clinic_id = r.clinic_id AND e.id = r.resource_id
              WHERE r.clinic_id = $1 AND r.id = $2 AND r.available
                AND r.ends_on >= luminix.clinic_today()`,
            [tenant.clinicId, rentalId],
          )
        ).rows[0]
        if (!rental) throw fail(400, 'Rental not released')
        const existing = await connection.query(
          `SELECT 1 FROM luminix.marketing_app_banners b
             JOIN luminix.marketing_generations g
               ON g.clinic_id = b.clinic_id AND g.id = b.generation_id
            WHERE b.clinic_id = $1 AND b.rental_id = $2 AND b.status <> 'removed'
              AND g.status <> 'failed'`,
          [tenant.clinicId, rentalId],
        )
        if (existing.rows.length) return { created: false }
        const service = (
          await connection.query(
            `SELECT s.id, s.name FROM luminix.service_resources sr
               JOIN luminix.services s ON s.clinic_id = sr.clinic_id AND s.id = sr.service_id
              WHERE sr.clinic_id = $1 AND sr.resource_id = $2 AND s.status = 'active'
              ORDER BY s.name LIMIT 1`,
            [tenant.clinicId, rental.equipment_id],
          )
        ).rows[0]
        const startsOn = String(isoDate(rental.starts_on))
        const endsOn = String(isoDate(rental.ends_on))
        const day = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`
        const name = String(rental.name)
        const treatment = treatmentName(service ? String(service.name) : name)
        // The machine serves every area: the banner names the treatment only ("Depilação a
        // laser", never "Depilação a laser: axilas"), with the dates and one call to book.
        const brief = await buildBrief(connection, tenant.clinicId, {
          objective: 'booking',
          formats: ['banner'],
          family: 'auto',
          mode: 'integral',
          serviceId: null,
          eventDate: startsOn,
          instructions: `Banner limpo do app: o tratamento ${treatment} estará no espaço ${
            startsOn === endsOn ? `no dia ${day(startsOn)}` : `de ${day(startsOn)} a ${day(endsOn)}`
          }. Uma foto do tratamento e só o título, a data e a chamada. Sem selos nem etiquetas.`,
        })
        if (startsOn !== endsOn) brief.facts.date = `${day(startsOn)} a ${day(endsOn)}`
        brief.request.minimal = { headline: treatment, cta: 'Agende sua sessão' }
        brief.media.logoKey = null
        const list = items(['banner'], 'integral')
        const { rows } = await connection.query(
          `SELECT luminix.create_marketing_campaign($1::uuid, $2::uuid, $3::uuid, $4::jsonb,
                    $5::jsonb, $6::jsonb) AS id`,
          [
            tenant.clinicId,
            randomUUID(),
            requestKey,
            JSON.stringify({ title: `Banner · ${name}`.slice(0, 120), kind: 'single', brief }),
            JSON.stringify(list),
            JSON.stringify(limitsOf(config)),
          ],
        )
        // A repeated request key returns the earlier campaign, whose banner is already linked.
        const made = await connection.query(
          `SELECT id FROM luminix.marketing_generations
            WHERE clinic_id = $1 AND campaign_id = $2 AND id = $3`,
          [tenant.clinicId, rows[0]!.id, list[0]!.id],
        )
        if (!made.rows.length) return { created: false }
        await connection.query(
          'SELECT luminix.link_marketing_app_banner($1::uuid, $2::uuid, $3::uuid)',
          [tenant.clinicId, list[0]!.id, rentalId],
        )
        return { created: true }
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
              `SELECT g.final_key FROM luminix.marketing_app_banners b
                 JOIN luminix.marketing_generations g
                   ON g.clinic_id = b.clinic_id AND g.id = b.generation_id
                WHERE b.clinic_id = $1 AND b.generation_id = $2`,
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
            `SELECT g.format, c.title, c.brief, b.rental_id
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
        const list = items([String(row.format) as Format], 'integral')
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
