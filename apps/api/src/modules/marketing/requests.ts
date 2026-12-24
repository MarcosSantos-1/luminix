import { randomUUID } from 'node:crypto'
import { messageKind } from './engine/message.js'
import { treatmentName } from './engine/treatment.js'

import type { SqlConnection } from '../../shared/database/migrations.js'
import { isoDate } from '../../shared/tenant/route-helpers.js'
import { buildBrief, type PieceRequest } from './context.js'
import type { MarketingConfig } from './engine/config.js'
import type { Format } from './engine/types.js'

// Creating pieces (ADR-048), shared by the panel routes and the WhatsApp conversation (ADR-052).
// Callers run inside a tenant transaction already authorized for marketing:manage.

const reserve = { low: 0.05, medium: 0.12, high: 0.35 }

export const fail = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode })

export const limitsOf = (config: MarketingConfig) => ({
  globalDayUsd: config.globalDailyUsd,
  globalMonthUsd: config.globalMonthlyUsd,
  clinicMonthUsd: config.clinicMonthlyUsd,
  clinicMonthImages: config.clinicMonthlyImages,
})

/** "Depilação a laser: axilas" → "Depilação a laser": a machine banner is about the treatment. */
export { treatmentName }

// The main piece goes first: the others reuse its image to keep the campaign together.
const priority: Format[] = ['portrait', 'square', 'story', 'banner']
export const items = (list: Format[], mode: string, config: MarketingConfig) =>
  [...list]
    .sort((a, b) => priority.indexOf(a) - priority.indexOf(b))
    .map((format) => ({
      id: randomUUID(),
      format,
      mode,
      reserveUsd: reserve[config.imageQuality],
    }))

export async function createPiece(
  connection: SqlConnection,
  clinicId: string,
  requestKey: string,
  request: PieceRequest,
  config: MarketingConfig,
) {
  const body: PieceRequest = {
    ...request,
    family: request.family ?? 'auto',
    mode: request.mode ?? 'auto',
  }
  if (
    !body.serviceId &&
    !body.promotionId &&
    !body.packageId &&
    !body.instructions?.trim() &&
    !body.occasion?.trim()
  )
    throw fail(400, 'Say what to promote')
  const message =
    body.beforePhotoId || body.promotionId || body.packageId
      ? undefined
      : messageKind(`${body.instructions ?? ''} ${body.occasion ?? ''}`)
  if (message) body.serviceId = null
  const brief = await buildBrief(connection, clinicId, body)
  if (message) {
    brief.request.message = message
    brief.facts = {}
    brief.media.photoKey = null
    brief.request.showQr = false
  }
  const title = (
    body.occasion?.trim() ||
    brief.promotionName ||
    brief.service?.name ||
    body.instructions!.trim()
  ).slice(0, 120)
  const list = items(body.formats, body.mode, config)
  const { rows } = await connection.query(
    `SELECT luminix.create_marketing_campaign($1::uuid, $2::uuid, $3::uuid, $4::jsonb,
              $5::jsonb, $6::jsonb) AS id`,
    [
      clinicId,
      randomUUID(),
      requestKey,
      JSON.stringify({ title, kind: body.formats.length > 1 ? 'campaign' : 'single', brief }),
      JSON.stringify(list),
      JSON.stringify(limitsOf(config)),
    ],
  )
  return { campaignId: String(rows[0]!.id), generationId: list[0]!.id }
}

/** The 2:1 app banner of a released rental; null when it already has one. */
export async function createRentalBanner(
  connection: SqlConnection,
  clinicId: string,
  rentalId: string,
  requestKey: string,
  config: MarketingConfig,
) {
  // One banner at a time per rental, even with two quick taps on different screens.
  await connection.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `${clinicId}:banner:${rentalId}`,
  ])
  const rental = (
    await connection.query(
      `SELECT r.starts_on, r.ends_on, e.name, e.id AS equipment_id
         FROM luminix.resource_rentals r
         JOIN luminix.resources e ON e.clinic_id = r.clinic_id AND e.id = r.resource_id
        WHERE r.clinic_id = $1 AND r.id = $2 AND r.available
          AND r.ends_on >= luminix.clinic_today()`,
      [clinicId, rentalId],
    )
  ).rows[0]
  if (!rental) throw fail(400, 'Rental not released')
  const existing = await connection.query(
    `SELECT 1 FROM luminix.marketing_app_banners b
       JOIN luminix.marketing_generations g
         ON g.clinic_id = b.clinic_id AND g.id = b.generation_id
      WHERE b.clinic_id = $1 AND b.rental_id = $2 AND b.status <> 'removed'
        AND g.status <> 'failed'`,
    [clinicId, rentalId],
  )
  if (existing.rows.length) return null
  const service = (
    await connection.query(
      `SELECT s.id, s.name FROM luminix.service_resources sr
         JOIN luminix.services s ON s.clinic_id = sr.clinic_id AND s.id = sr.service_id
        WHERE sr.clinic_id = $1 AND sr.resource_id = $2 AND s.status = 'active'
        ORDER BY s.name LIMIT 1`,
      [clinicId, rental.equipment_id],
    )
  ).rows[0]
  const startsOn = String(isoDate(rental.starts_on))
  const endsOn = String(isoDate(rental.ends_on))
  const day = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`
  const name = String(rental.name)
  const treatment = treatmentName(service ? String(service.name) : name)
  // The machine serves every area: the banner names the treatment only ("Depilação a
  // laser", never "Depilação a laser: axilas"), with the dates and one call to book.
  const brief = await buildBrief(connection, clinicId, {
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
  const list = items(['banner'], 'integral', config)
  const { rows } = await connection.query(
    `SELECT luminix.create_marketing_campaign($1::uuid, $2::uuid, $3::uuid, $4::jsonb,
              $5::jsonb, $6::jsonb) AS id`,
    [
      clinicId,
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
    [clinicId, rows[0]!.id, list[0]!.id],
  )
  if (!made.rows.length) return null
  await connection.query('SELECT luminix.link_marketing_app_banner($1::uuid, $2::uuid, $3::uuid)', [
    clinicId,
    list[0]!.id,
    rentalId,
  ])
  return { campaignId: String(rows[0]!.id), generationId: list[0]!.id }
}

/**
 * Draws the latest art asked by WhatsApp again, with one more change: same subject, same photos.
 * Null when there is no recent art to change (app banners have their own flow).
 */
export async function remakeWhatsappArt(
  connection: SqlConnection,
  clinicId: string,
  change: string,
  title: string,
  config: MarketingConfig,
) {
  const last = (
    await connection.query(
      `SELECT c.id, c.brief, c.title FROM luminix.whatsapp_art_requests w
         JOIN luminix.marketing_generations g
           ON g.clinic_id = w.clinic_id AND g.id = w.generation_id
         JOIN luminix.marketing_campaigns c
           ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
        WHERE w.clinic_id = $1 AND w.created_at > now() - interval '48 hours'
          AND NOT EXISTS (SELECT 1 FROM luminix.marketing_app_banners b
                           WHERE b.clinic_id = g.clinic_id AND b.generation_id = g.id)
        ORDER BY w.created_at DESC LIMIT 1`,
      [clinicId],
    )
  ).rows[0]
  if (!last) return null
  const brief = last.brief as Awaited<ReturnType<typeof buildBrief>>
  const request = brief.request
  // A redraw is a version of the same art, not a new monthly credit (migration 0196).
  Object.assign(brief, {
    revisionRoot: (brief as { revisionRoot?: string }).revisionRoot ?? String(last.id),
  })
  if (request.beforeAfter && request.exactHeadline) {
    let before: string[] = []
    try {
      before = (
        JSON.parse(request.instructions ?? '') as { ajustesEmOrdem?: string[] }
      ).ajustesEmOrdem!.slice(-3)
    } catch {
      before = []
    }
    request.exactHeadline = title || request.exactHeadline
    request.instructions = JSON.stringify({
      titulo: request.exactHeadline,
      ajustesEmOrdem: [...before, change],
    })
  } else
    request.instructions = [
      request.instructions,
      `Ajuste pedido sobre a arte anterior: ${change}`,
      title ? `Título pedido, exatamente: ${title}` : '',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(-1500)
  const list = items(request.formats, request.mode, config)
  await connection.query(
    `SELECT luminix.create_marketing_campaign($1::uuid, $2::uuid, $3::uuid, $4::jsonb,
              $5::jsonb, $6::jsonb) AS id`,
    [
      clinicId,
      randomUUID(),
      randomUUID(),
      JSON.stringify({ title: String(last.title), kind: 'single', brief }),
      JSON.stringify(list),
      JSON.stringify(limitsOf(config)),
    ],
  )
  return { generationId: list[0]!.id }
}
