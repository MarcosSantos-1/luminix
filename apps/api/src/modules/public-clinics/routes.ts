import { timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import { publicMediaUrl } from '../clinics/media-storage.js'
import { publicClinicResponse } from '../clinics/settings-routes.js'

/** Only what the space picker shows; the address follows the clinic's own publication opt-in. */
function publicClinicSummary(projection: Record<string, unknown>) {
  const clinic = publicClinicResponse(projection) as Record<string, unknown>
  const location = (clinic.location ?? {}) as Record<string, string | null | undefined>
  return {
    slug: clinic.slug,
    code: clinic.code ?? null,
    name: clinic.name,
    // The picker is the client area: its own color (0082) wins over the site theme.
    theme: (clinic.clientApp as { theme?: unknown } | undefined)?.theme || clinic.theme,
    logoUrl: clinic.logoUrl,
    city: location.city ?? null,
    state: location.state ?? null,
    address: [location.line, location.number].filter(Boolean).join(', ') || null,
    district: location.district ?? null,
    // The space's own category (sign-up); the cover image (heroCategory) never defines it.
    category: clinic.spaceCategory ?? clinic.heroCategory ?? null,
  }
}

/**
 * Our own web server renders every visitor's page from a few shared addresses, so it proves who
 * it is (the secret both sides already share) and gets its own, larger budget.
 */
function fromOurWeb(request: FastifyRequest) {
  const secret = process.env.CLINIC_CACHE_SECRET
  const sent = request.headers['x-luminix-web-key']
  if (!secret || typeof sent !== 'string') return false
  const received = Buffer.from(sent)
  const expected = Buffer.from(secret)
  return received.length === expected.length && timingSafeEqual(received, expected)
}

export async function publicClinicRoutes(app: FastifyInstance, database: SqlConnection) {
  const attempts = new Map<string, { count: number; until: number }>()
  // The name search enumerates published clinics, so it gets its own, tighter budget per IP.
  // Half the page budget: the web proxy answers repeated terms from its one-minute cache.
  const searches = new Map<string, { count: number; until: number }>()
  const limited = (bucket: typeof attempts, ip: string, max: number) => {
    const now = Date.now()
    for (const [key, value] of bucket) if (value.until <= now) bucket.delete(key)
    const current = bucket.get(ip)
    if ((current?.count ?? 0) >= max || (!current && bucket.size >= 10_000)) return true
    bucket.set(ip, { count: (current?.count ?? 0) + 1, until: current?.until ?? now + 60_000 })
    return false
  }
  const overBudget = (request: FastifyRequest, bucket: typeof attempts, max: number) =>
    fromOurWeb(request) ? limited(bucket, 'web', max * 25) : limited(bucket, request.ip, max)
  app.get<{ Querystring: { q: string } }>(
    '/public/clinic-search',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['q'],
          properties: { q: { type: 'string', minLength: 3, maxLength: 120 } },
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store')
      if (overBudget(request, searches, 60))
        return reply.code(429).header('Retry-After', '60').send({ error: 'Too many requests' })
      try {
        const result = await database.query(
          `SELECT luminix.read_public_clinic(found.slug) AS clinic
           FROM luminix.search_public_clinics($1::text) WITH ORDINALITY AS found(slug, position)
           ORDER BY found.position`,
          [request.query.q],
        )
        return {
          clinics: result.rows
            .map((row) => row.clinic as Record<string, unknown> | null)
            .filter((clinic) => clinic !== null)
            .map(publicClinicSummary),
        }
      } catch {
        request.log.warn({ event: 'public_clinic_search_unavailable' })
        return reply.code(503).send({ error: 'Search unavailable' })
      }
    },
  )
  app.get('/public/searchable-clinics', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (overBudget(request, searches, 60))
      return reply.code(429).header('Retry-After', '60').send({ error: 'Too many requests' })
    try {
      const result = await database.query('SELECT luminix.searchable_clinic_slugs() AS slug')
      return { slugs: result.rows.map((row) => String(row.slug)) }
    } catch {
      request.log.warn({ event: 'public_search_listing_unavailable' })
      return reply.code(503).send({ error: 'Listing unavailable' })
    }
  })
  app.get<{ Params: { slug: string } }>(
    '/public/clinics/:slug',
    {
      schema: {
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['slug'],
          properties: {
            slug: {
              type: 'string',
              minLength: 1,
              maxLength: 80,
              pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
            },
          },
        },
      },
    },
    async (request, reply) => {
      // No cache of withdrawn publications. Client identity/headers never influence the projection.
      reply.header('Cache-Control', 'no-store')
      if (overBudget(request, attempts, 120))
        return reply.code(429).header('Retry-After', '60').send({ error: 'Too many requests' })
      try {
        const result = await database.query(
          'SELECT luminix.read_public_clinic($1::text) AS clinic',
          [request.params.slug],
        )
        const clinic = result.rows[0]?.clinic as Record<string, unknown> | null
        if (!clinic) {
          // Replaced addresses of published clinics keep working through a redirect.
          const moved = await database.query(
            'SELECT luminix.resolve_public_slug($1::text) AS slug',
            [request.params.slug],
          )
          const redirectTo = moved.rows[0]?.slug
          if (typeof redirectTo === 'string' && redirectTo !== request.params.slug)
            return { redirectTo }
          return reply.code(404).send({ error: 'Clinic not found' })
        }
        // A banner problem never takes the public page down.
        const banners = await database
          .query('SELECT * FROM luminix.public_app_banners($1::text)', [request.params.slug])
          .then((found) =>
            found.rows.map((row) => ({
              id: String(row.banner_id),
              title: String(row.title),
              imageUrl: publicMediaUrl(String(row.image_key)),
              serviceId: row.service_id ? String(row.service_id) : null,
            })),
          )
          .catch(() => {
            request.log.warn({ event: 'public_banners_unavailable' })
            return []
          })
        // Without an answer the page simply stays out of search engines.
        const searchable = await database
          .query('SELECT luminix.searchable_clinic_slugs($1::text) AS slug', [request.params.slug])
          .then((found) => found.rows.length > 0)
          .catch(() => {
            request.log.warn({ event: 'public_search_listing_unavailable' })
            return false
          })
        return { clinic: { ...publicClinicResponse(clinic), banners, searchable } }
      } catch {
        request.log.warn({ event: 'public_clinic_unavailable' })
        return reply.code(503).send({ error: 'Clinic unavailable' })
      }
    },
  )
}
