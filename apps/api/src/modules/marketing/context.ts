import type { SqlConnection } from '../../shared/database/migrations.js'
import { isoDate } from '../../shared/tenant/route-helpers.js'
import { money, phone, type Brief } from './engine/brief.js'
import { resolveIdentity, type SavedVisual } from './engine/identity.js'

/**
 * Monta, dentro da transação do espaço, o que o motor pode usar. Consulta apenas cadastro do
 * negócio, serviços, promoções, marca, avaliações dos criativos e mídias autorizadas: nunca
 * clientes, agenda, prontuários ou anamnese.
 */
const textList = (value: unknown) => (Array.isArray(value) ? value.map(String) : [])

/** Folders whose photos may be used in advertising. Clients and before/after are never here. */
const allowedFolders = ['marketing', 'space']

export async function businessContext(connection: SqlConnection, clinicId: string) {
  const row = (
    await connection.query(
      `SELECT c.name, c.space_kind, s.theme, p.whatsapp_phone, p.instagram,
              p.public_showcase->>'title' AS showcase_title,
              p.public_showcase->>'theme' AS showcase_theme,
              logo.large_object_key AS logo_key,
              b.voice, b.audience, b.words_use, b.words_avoid, b.hashtags, b.rules,
              b.variables, b.visual
         FROM luminix.clinics c
         LEFT JOIN luminix.clinic_settings s ON s.clinic_id = c.id
         LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
         LEFT JOIN luminix.media_assets logo ON logo.clinic_id = c.id
           AND logo.id = p.logo_asset_id AND logo.status = 'ready'
         LEFT JOIN luminix.marketing_brand b ON b.clinic_id = c.id
        WHERE c.id = $1`,
      [clinicId],
    )
  ).rows[0]
  if (!row) throw Object.assign(new Error('Not found'), { statusCode: 404 })
  const categories = (
    await connection.query(
      `SELECT DISTINCT category FROM luminix.services
        WHERE clinic_id = $1 AND status = 'active' AND category IS NOT NULL ORDER BY 1 LIMIT 12`,
      [clinicId],
    )
  ).rows.map((item) => String(item.category))
  const variables = (row.variables ?? {}) as Record<string, string>
  let logoKey = row.logo_key ? String(row.logo_key) : null
  let logoPrivate = false
  const ownLogo = variables['marca.logo']
  if (ownLogo && /^[0-9a-f-]{36}$/i.test(ownLogo)) {
    const found = (
      await connection.query(
        `SELECT a.large_object_key AS key FROM luminix.media_items i
           JOIN luminix.media_folders f ON f.clinic_id = i.clinic_id AND f.id = i.folder_id
           JOIN luminix.media_assets a ON a.clinic_id = i.clinic_id AND a.id = i.asset_id
          WHERE i.clinic_id = $1 AND i.id = $2::uuid AND i.status = 'active'
            AND f.system_key = 'marketing' AND a.status = 'ready'`,
        [clinicId, ownLogo],
      )
    ).rows[0]
    if (found?.key) {
      logoKey = String(found.key)
      logoPrivate = true
    }
  }
  const name = variables['marca.nome'] || String(row.showcase_title || row.name)
  const kind = variables['marca.tipo'] || String(row.space_kind ?? 'espaco')
  const saved = (row.visual ?? {}) as SavedVisual
  // The space theme is the base of the creatives; the site may have its own color.
  const spaceTheme = String(row.theme || 'rosa')
  return {
    business: {
      name,
      kind,
      categories,
      whatsapp: row.whatsapp_phone ? String(row.whatsapp_phone) : null,
      instagram: row.instagram ? String(row.instagram) : null,
    },
    identity: resolveIdentity({
      name,
      kind,
      theme: spaceTheme,
      brandColor: variables['marca.cor'],
      categories,
      voice: String(row.voice ?? ''),
      saved,
    }),
    saved,
    spaceTheme,
    voice: {
      audience: String(row.audience ?? ''),
      wordsUse: textList(row.words_use),
      wordsAvoid: textList(row.words_avoid),
      hashtags: textList(row.hashtags),
      rules: String(row.rules ?? ''),
    },
    logoKey,
    logoPrivate,
  }
}

export async function authorizedPhotos(connection: SqlConnection, clinicId: string, id?: string) {
  return (
    await connection.query(
      `SELECT i.id, i.title, a.small_object_key, a.large_object_key
         FROM luminix.media_items i
         JOIN luminix.media_folders f ON f.clinic_id = i.clinic_id AND f.id = i.folder_id
         JOIN luminix.media_assets a ON a.clinic_id = i.clinic_id AND a.id = i.asset_id
        WHERE i.clinic_id = $1 AND i.status = 'active' AND i.client_id IS NULL
          AND a.status = 'ready' AND a.kind = 'library_photo' AND f.system_key = ANY($2::text[])
          AND ($3::uuid IS NULL OR i.id = $3::uuid)
        ORDER BY i.created_at DESC LIMIT 60`,
      [clinicId, allowedFolders, id ?? null],
    )
  ).rows
}

/**
 * Photos for a before/after piece: any active library photo, client folders included (the team
 * asks the client before uploading). The "Antes e depois" folder comes first.
 */
export async function beforeAfterPhotos(connection: SqlConnection, clinicId: string, id?: string) {
  return (
    await connection.query(
      `SELECT i.id, i.title, a.small_object_key, a.large_object_key,
              (f.system_key = 'before_after' OR EXISTS (
                 SELECT 1 FROM luminix.media_item_links l
                   JOIN luminix.media_folders lf ON lf.clinic_id = l.clinic_id AND lf.id = l.folder_id
                  WHERE l.clinic_id = i.clinic_id AND l.item_id = i.id
                    AND lf.system_key = 'before_after')) AS in_before_after,
              i.client_id, cc.display_name AS client_name, i.created_at
         FROM luminix.media_items i
         JOIN luminix.media_folders f ON f.clinic_id = i.clinic_id AND f.id = i.folder_id
         JOIN luminix.media_assets a ON a.clinic_id = i.clinic_id AND a.id = i.asset_id
         LEFT JOIN luminix.clinic_clients cc ON cc.clinic_id = i.clinic_id AND cc.id = i.client_id
        WHERE i.clinic_id = $1 AND i.status = 'active' AND a.status = 'ready'
          AND a.kind = 'library_photo' AND ($2::uuid IS NULL OR i.id = $2::uuid)
        ORDER BY in_before_after DESC, i.created_at DESC LIMIT 400`,
      [clinicId, id ?? null],
    )
  ).rows
}

export type PieceRequest = {
  objective: Brief['request']['objective']
  formats: Brief['request']['formats']
  family: Brief['request']['family']
  mode: Brief['request']['mode']
  instructions?: string
  exactHeadline?: string
  occasion?: string
  serviceId?: string | null
  promotionId?: string | null
  packageId?: string | null
  photoItemId?: string | null
  beforePhotoId?: string | null
  afterPhotoId?: string | null
  showPrice?: boolean
  showContact?: boolean
  showQr?: boolean
  priceCents?: number | null
  percent?: number | null
  validUntil?: string | null
  eventDate?: string | null
  conditions?: string
}

const bad = (message: string) => Object.assign(new Error(message), { statusCode: 400 })
const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`
const weekday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' })

/** What a package sells: the services in it, its price and what they would cost one by one. */
async function packageOffer(connection: SqlConnection, clinicId: string, packageId: string) {
  const pack = (
    await connection.query(
      `SELECT id, name, kind, sessions, price_cents, validity_days, service_id
         FROM luminix.service_packages WHERE clinic_id = $1 AND id = $2::uuid AND status = 'active'`,
      [clinicId, packageId],
    )
  ).rows[0]
  if (!pack) throw bad('Package not available')
  const rows = (
    await connection.query(
      `SELECT s.name, coalesce(s.category, '') AS category, s.price_cents, s.duration_minutes,
              i.sessions
         FROM (SELECT service_id, sessions FROM luminix.service_package_items
                WHERE clinic_id = $1 AND package_id = $2::uuid
               UNION ALL
               SELECT $3::uuid, $4::smallint WHERE NOT EXISTS (
                 SELECT 1 FROM luminix.service_package_items
                  WHERE clinic_id = $1 AND package_id = $2::uuid)) i
         JOIN luminix.services s ON s.clinic_id = $1 AND s.id = i.service_id`,
      [clinicId, packageId, pack.service_id, pack.sessions],
    )
  ).rows
  const visits = Number(pack.sessions)
  const combo = pack.kind === 'combo' || rows.length > 1
  const names = rows.map((row) => String(row.name)).join(' + ')
  const composition = (
    combo
      ? `Combo: ${names}${visits > 1 ? ` · ${visits} sessões` : ''}`
      : `${visits} sessões de ${names}`
  ).slice(0, 200)
  const validity = pack.validity_days ? `Válido por ${Number(pack.validity_days)} dias.` : ''
  return {
    priceCents: Number(pack.price_cents),
    // A combo visit does every service once.
    fullCents: rows.reduce(
      (sum, row) => sum + Number(row.price_cents) * (combo ? visits : Number(row.sessions)),
      0,
    ),
    composition,
    service: {
      id: String(pack.id),
      name: String(pack.name),
      category: String(rows[0]?.category ?? ''),
      description: `Pacote. ${composition}. ${validity}`.slice(0, 400),
      durationMinutes: Number(rows[0]?.duration_minutes ?? 0),
    },
  }
}

export async function buildBrief(
  connection: SqlConnection,
  clinicId: string,
  request: PieceRequest,
): Promise<Brief> {
  const context = await businessContext(connection, clinicId)
  const facts: Brief['facts'] = {}
  let service: Brief['service'] = null
  let priceCents = 0
  let priceType = 'fixed'
  if (request.serviceId) {
    const row = (
      await connection.query(
        `SELECT id, name, coalesce(category, '') AS category, coalesce(description, '') AS description,
                price_cents, price_type, duration_minutes
           FROM luminix.services WHERE clinic_id = $1 AND id = $2::uuid AND status = 'active'`,
        [clinicId, request.serviceId],
      )
    ).rows[0]
    if (!row) throw bad('Unknown service')
    service = {
      id: String(row.id),
      name: String(row.name),
      category: String(row.category),
      description: String(row.description).slice(0, 400),
      durationMinutes: Number(row.duration_minutes),
    }
    priceCents = Number(row.price_cents)
    priceType = String(row.price_type)
  }
  if (request.packageId) {
    const sold = await packageOffer(connection, clinicId, request.packageId)
    service = sold.service
    facts.price = money(sold.priceCents)
    if (sold.fullCents > sold.priceCents) facts.oldPrice = `de ${money(sold.fullCents)}`
    facts.conditions = sold.composition
  }
  const priced = priceType !== 'quote' && priceCents > 0
  const from = priceType === 'from' ? 'a partir de ' : ''

  let offers: Brief['offers']
  let promotionName: string | undefined
  let expiresOn: string | undefined = request.validUntil ?? undefined
  if (request.promotionId && !service) {
    // Flyer: the whole promotion, one line per service with old and new price.
    const rows = (
      await connection.query(
        `SELECT p.name AS promotion, p.percent, p.ends_on, ps.price_cents AS promo_cents,
                s.name, s.price_cents, s.price_type, s.duration_minutes
           FROM luminix.promotions p
           JOIN luminix.promotion_services ps
             ON ps.clinic_id = p.clinic_id AND ps.promotion_id = p.id
           JOIN luminix.services s ON s.clinic_id = ps.clinic_id AND s.id = ps.service_id
          WHERE p.clinic_id = $1 AND p.id = $2::uuid AND p.status = 'active'
            AND (p.ends_on IS NULL OR p.ends_on >= luminix.clinic_today())
            AND s.status = 'active' AND s.price_type <> 'quote' AND s.price_cents > 0
          ORDER BY s.name`,
        [clinicId, request.promotionId],
      )
    ).rows
    if (!rows.length) throw bad('Promotion not available')
    const first = rows[0]!
    promotionName = String(first.promotion)
    // Eight lines still read well on a phone; the rest is announced in one line.
    offers = rows.slice(0, 8).map((row) => {
      const full = Number(row.price_cents)
      const final =
        row.promo_cents == null
          ? Math.round((full * (100 - Number(row.percent))) / 100)
          : Number(row.promo_cents)
      const minutes = Number(row.duration_minutes)
      return {
        name: String(row.name),
        price: (row.price_type === 'from' ? 'a partir de ' : '') + money(final),
        ...(final < full ? { oldPrice: `de ${money(full)}` } : {}),
        ...(minutes ? { detail: `${minutes} min` } : {}),
      }
    })
    if (rows.every((row) => row.promo_cents == null))
      facts.discount = `${Number(first.percent)}% off`
    if (first.ends_on) {
      expiresOn = String(isoDate(first.ends_on))
      facts.date = `até ${shortDate(expiresOn)}`
    }
    if (rows.length > 8) facts.conditions = `e mais ${rows.length - 8} serviços em promoção`
  } else if (request.promotionId) {
    if (!service) throw bad('A promotion needs one of its services')
    const row = (
      await connection.query(
        `SELECT p.percent, p.ends_on, ps.price_cents FROM luminix.promotions p
           JOIN luminix.promotion_services ps
             ON ps.clinic_id = p.clinic_id AND ps.promotion_id = p.id
          WHERE p.clinic_id = $1 AND p.id = $2::uuid AND ps.service_id = $3::uuid
            AND p.status = 'active' AND (p.ends_on IS NULL OR p.ends_on >= luminix.clinic_today())`,
        [clinicId, request.promotionId, service.id],
      )
    ).rows[0]
    if (!row || !priced) throw bad('Promotion not available for this service')
    const final =
      row.price_cents == null
        ? Math.round((priceCents * (100 - Number(row.percent))) / 100)
        : Number(row.price_cents)
    facts.price = from + money(final)
    if (final < priceCents) facts.oldPrice = `de ${money(priceCents)}`
    if (row.price_cents == null) facts.discount = `${Number(row.percent)}% off`
    if (row.ends_on) {
      expiresOn = String(isoDate(row.ends_on))
      facts.date = `até ${shortDate(expiresOn)}`
    }
  } else if (request.priceCents) {
    facts.price = money(request.priceCents)
    if (priced && request.priceCents < priceCents) facts.oldPrice = `de ${money(priceCents)}`
  } else if (request.percent) {
    facts.discount = `${request.percent}% off`
    if (priced) {
      facts.price = from + money(Math.round((priceCents * (100 - request.percent)) / 100))
      facts.oldPrice = `de ${money(priceCents)}`
    }
  } else if (request.showPrice && priced) facts.price = from + money(priceCents)
  if (request.eventDate)
    facts.date = `${weekday(request.eventDate)} · ${shortDate(request.eventDate)}`
  else if (request.validUntil) facts.date = `até ${shortDate(request.validUntil)}`
  if (request.conditions?.trim()) facts.conditions = request.conditions.trim()
  const { whatsapp, instagram } = context.business
  if (request.showContact) {
    const contact = whatsapp ? phone(whatsapp) : instagram ? `@${instagram.replace(/^@/, '')}` : ''
    if (contact) facts.contact = contact
  }

  let photoKey: string | null = null
  if (request.photoItemId) {
    const photo = (await authorizedPhotos(connection, clinicId, request.photoItemId))[0]
    if (!photo) throw bad('Photo not authorized for marketing')
    photoKey = String(photo.large_object_key)
  }
  let beforeKey: string | null = null
  let afterKey: string | null = null
  if (request.beforePhotoId || request.afterPhotoId) {
    if (
      !request.beforePhotoId ||
      !request.afterPhotoId ||
      request.beforePhotoId === request.afterPhotoId
    )
      throw bad('Choose before and after photos')
    const [before] = await beforeAfterPhotos(connection, clinicId, request.beforePhotoId)
    const [after] = await beforeAfterPhotos(connection, clinicId, request.afterPhotoId)
    if (!before || !after) throw bad('Photo not found')
    beforeKey = String(before.large_object_key)
    afterKey = String(after.large_object_key)
  }

  const feedback = (
    await connection.query(
      `SELECT f.rating, f.tags, f.comment, g.family, c.title
         FROM luminix.marketing_feedback f
         JOIN luminix.marketing_generations g
           ON g.clinic_id = f.clinic_id AND g.id = f.generation_id
         JOIN luminix.marketing_campaigns c ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
        WHERE f.clinic_id = $1 ORDER BY f.updated_at DESC LIMIT 12`,
      [clinicId],
    )
  ).rows
  const summary = (rating: number) =>
    feedback
      .filter((item) => Number(item.rating) === rating)
      .map((item) =>
        [item.family, ...textList(item.tags), item.comment]
          .filter(Boolean)
          .join(', ')
          .slice(0, 200),
      )
      .slice(0, 6)
  const recent = (
    await connection.query(
      `SELECT reference_ids FROM luminix.marketing_generations
        WHERE clinic_id = $1 ORDER BY created_at DESC LIMIT 8`,
      [clinicId],
    )
  ).rows.flatMap((item) => textList(item.reference_ids))

  return {
    business: context.business,
    request: {
      objective: request.objective,
      instructions: request.instructions?.trim() ?? '',
      occasion: request.occasion?.trim() ?? '',
      family: request.family,
      mode: request.mode,
      formats: request.formats,
      showContact: request.showContact === true,
      showQr: request.showQr === true,
      ...(beforeKey ? { beforeAfter: true, exactHeadline: request.exactHeadline } : {}),
      ...(request.promotionId ? { promotionId: request.promotionId } : {}),
      ...(request.packageId ? { packageId: request.packageId } : {}),
    },
    service,
    facts,
    ...(offers ? { offers, promotionName } : {}),
    ...(expiresOn ? { expiresOn } : {}),
    identity: context.identity,
    voice: context.voice,
    feedback: { liked: summary(1), disliked: summary(-1) },
    recentReferences: [...new Set(recent)],
    media: {
      logoKey: context.logoKey,
      logoPrivate: context.logoPrivate,
      photoKey: beforeKey ? null : photoKey,
      beforeKey,
      afterKey,
    },
  }
}
