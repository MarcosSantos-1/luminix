import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { normalizePixKey, validPixKey, type PixKeyType } from '../../shared/pix.js'
import { clinicWelcomeEmail } from '../../shared/integrations/email/clinic-emails.js'
import {
  adminUrl,
  loadClinicContact,
  sendLater,
  type ClinicMail,
} from '../notifications/clinic-mail.js'
import { connectSubmitted } from '../payments/connect-status.js'
import { createConnectProvider, type ConnectProvider } from '../payments/stripe-connect.js'
import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import { clinicRefParams, createAuthorizedRoute } from '../../shared/tenant/authorized-route.js'
import { saveOnboardingDraft } from './onboarding-persist.js'
import { clinicSettingsRoutes } from './settings-routes.js'
import { isValidBrazilianTaxId } from './tax-id.js'
import {
  isPrivateKind,
  privateMediaUrl,
  publicMediaUrl,
  uploadMediaVariant,
  imageContentTypes,
  verifyMediaVariants,
  type MediaKind,
  type MediaVariant,
} from './media-storage.js'

// Client area palettes (packages/contracts client-theme.ts; '' = same color as the site).
const clientAppThemes = [
  '',
  'rosa',
  'grafite',
  'violeta',
  'dourado',
  'esmeralda',
  'azul',
  'salmao',
  'coral',
  'blush',
  'pink',
  'lilas',
  'nude',
  'terracota',
  'vinho',
  'turquesa',
  'oliva',
  'fucsia',
  'rubi',
  'tangerina',
  'indigo',
  'oceano',
  'ceu',
  'menta',
  'ameixa',
  'cafe',
  'preto',
]

const onboardingSteps = [
  'contact',
  'clinic',
  'catalog',
  'services',
  'structure',
  'schedule',
  'hours',
  'payments',
  'rules',
  'review',
  'preferences',
] as const

type OnboardingPayload = {
  name: string
  ownerName: string
  email: string
  phone: string
  clinic: {
    theme?: string
    spaceKind?: 'studio' | 'clinica' | 'salao' | 'spa' | 'espaco'
    category?: string
    foundedYear: string
    whatsapp: string
    instagram: string
    facebook: string
    website: string
    taxId: string
    addressLine: string
    addressNumber?: string
    addressDistrict?: string
    addressNote?: string
    taxIdKind?: 'cpf' | 'cnpj'
    defaultAudience?: 'all' | 'women' | 'men'
    homeService?: boolean
    noPhysicalAddress?: boolean
    homeFeeCents?: number
    defaultBreak?: { start: string; end: string }
    city: string
    state: string
    postalCode: string
    logoAssetId?: string
    logoUrl?: string
    holidayHours?: {
      enabled: boolean
      start: string
      end: string
      breaks?: { start: string; end: string }[]
      homeVisit?: boolean
      customBreak?: boolean
    }
  }
  uiFocus?: 'address' | 'hours' | 'payments' | 'rules'
  occupations: string[]
  services: {
    id: string
    category: string
    name: string
    description: string
    priceCents: number
    durationMinutes: number
    priceType: 'fixed' | 'from' | 'quote'
    bookingMode: 'instant' | 'request' | 'manual_release'
    audience: 'all' | 'women' | 'men'
    sensitive?: boolean
    evaluation?: boolean
    resourceName: string
    depositRequired?: boolean
    cancellationHours: number | null
    lateChangeRetentionPercent?: number | null
    noShowRetentionPercent?: number | null
  }[]
  teamMode: 'solo' | 'team'
  professionals: {
    id: string
    name: string
    role: string
    gender: 'female' | 'male'
    commissionBps?: number | null
    audience: 'all' | 'women' | 'men'
    serviceNames: string[]
    serviceIds: string[]
    serviceAudiences?: Record<string, 'all' | 'women' | 'men'>
    photoAssetId?: string
    photoUrl?: string
    homeVisit?: boolean
  }[]
  businessHours: {
    weekday: number
    enabled: boolean
    start: string
    end: string
    breaks?: { start: string; end: string }[]
    homeVisit?: boolean
    customBreak?: boolean
  }[]
  professionalSchedules: {
    professionalId: string
    name: string
    days: {
      weekday: number
      enabled: boolean
      start: string
      end: string
      breaks?: { start: string; end: string }[]
      homeVisit?: boolean
      customBreak?: boolean
    }[]
    holidayHours?: {
      enabled: boolean
      start: string
      end: string
      breaks?: { start: string; end: string }[]
      homeVisit?: boolean
      customBreak?: boolean
    }
  }[]
  preferences: {
    depositScope?: 'none' | 'all' | 'threshold' | 'special' | 'selected'
    depositPercent?: number
    depositThresholdCents?: number
    specialTreatmentsDismissed?: boolean
    bookingNoticeHours?: number
    bookingWindowDays?: number
    reschedulingHours?: number | null
    clientInstructions?: string
    lateChangeRetentionPercent?: number
    noShowRetentionPercent?: number
    cancellationHours: number
    specialCancellationHours: number
    acceptInApp: boolean
    packagePaymentMode: 'clinic_only' | 'in_app' | 'both'
    /** Sinal por Pix do espaço (ADR-037), used when payments are not taken in the app. */
    pix?: { keyType: PixKeyType | null; key: string; holderName: string; holdMinutes: number }
  }
}

/** Same mapping as begin/complete_media_upload in SQL. */
function mediaPermission(kind: MediaKind) {
  return kind === 'professional_photo'
    ? 'professional:manage'
    : kind === 'library_photo'
      ? 'media:manage'
      : kind === 'client_photo'
        ? 'client:manage'
        : kind === 'product_photo'
          ? 'inventory:manage'
          : 'settings:manage'
}

function validPayload(payload: OnboardingPayload): boolean {
  const unique = (names: string[]) =>
    new Set(names.map((name) => name.trim().toLocaleLowerCase('pt-BR'))).size === names.length
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  const clock = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/
  const validDay = (day: OnboardingPayload['businessHours'][number]) => {
    const breaks = day.breaks ?? []
    if (
      day.weekday < 0 ||
      day.weekday > 6 ||
      !clock.test(day.start) ||
      !clock.test(day.end) ||
      (day.enabled && day.start >= day.end) ||
      breaks.length > 4
    )
      return false
    let cursor = day.start
    return [...breaks]
      .sort((left, right) => left.start.localeCompare(right.start))
      .every((item) => {
        const fits =
          clock.test(item.start) &&
          clock.test(item.end) &&
          item.start < item.end &&
          item.start >= cursor
        cursor = item.end
        return fits
      })
  }
  const email = payload.email.trim()
  const phone = payload.phone.trim()
  const foundedYear = payload.clinic.foundedYear.trim()
  const whatsapp = payload.clinic.whatsapp.trim()
  const taxKind = payload.clinic.taxIdKind === 'cpf' ? 'cpf' : 'cnpj'
  const serviceIds = new Set(payload.services.map((service) => service.id))
  const professionalIds = new Set(payload.professionals.map((professional) => professional.id))
  return Boolean(
    payload.name.length <= 160 &&
    payload.ownerName.length <= 120 &&
    email.length <= 254 &&
    (!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) &&
    (!phone || /^\+[1-9][0-9]{7,14}$/.test(phone)) &&
    (!whatsapp || /^\+[1-9][0-9]{7,14}$/.test(whatsapp)) &&
    (!foundedYear ||
      (/^[0-9]{4}$/.test(foundedYear) &&
        Number(foundedYear) >= 1890 &&
        Number(foundedYear) <= new Date().getFullYear())) &&
    (!payload.clinic.taxId || isValidBrazilianTaxId(taxKind, payload.clinic.taxId)) &&
    (!payload.clinic.state || /^[A-Z]{2}$/.test(payload.clinic.state)) &&
    (!payload.clinic.postalCode.trim() ||
      payload.clinic.postalCode.replace(/\D/g, '').length === 8) &&
    unique(payload.occupations) &&
    unique(payload.services.map((service) => service.name)) &&
    serviceIds.size === payload.services.length &&
    payload.occupations.every((name) => name.trim()) &&
    payload.professionals.every(
      (professional) =>
        professional.name.trim() &&
        uuid.test(professional.id) &&
        (professional.gender === 'female' || professional.gender === 'male') &&
        new Set(professional.serviceIds).size === professional.serviceIds.length &&
        professional.serviceIds.every((id) => serviceIds.has(id)) &&
        Object.keys(professional.serviceAudiences ?? {}).every((id) =>
          professional.serviceIds.includes(id),
        ) &&
        Object.values(professional.serviceAudiences ?? {}).every(
          (audience) => audience === 'all' || audience === 'women' || audience === 'men',
        ),
    ) &&
    (!payload.clinic.defaultAudience ||
      payload.clinic.defaultAudience === 'all' ||
      payload.clinic.defaultAudience === 'women' ||
      payload.clinic.defaultAudience === 'men') &&
    payload.services.every((service) => uuid.test(service.id) && service.name.trim()) &&
    payload.businessHours.length === 7 &&
    unique(payload.businessHours.map((day) => String(day.weekday))) &&
    payload.businessHours.every((day) => validDay(day)) &&
    professionalIds.size === payload.professionals.length &&
    (!payload.preferences.acceptInApp
      ? payload.preferences.packagePaymentMode === 'clinic_only'
      : true) &&
    // An empty Pix key is fine while filling in; a typed one must match its type.
    (!payload.preferences.pix?.key.trim() ||
      (payload.preferences.pix.keyType !== null &&
        validPixKey(payload.preferences.pix.keyType, payload.preferences.pix.key))) &&
    unique((payload.professionalSchedules ?? []).map((entry) => entry.professionalId)) &&
    (professionalIds.size === 0 ||
      (payload.professionalSchedules ?? []).every(
        (entry) =>
          uuid.test(entry.professionalId) &&
          professionalIds.has(entry.professionalId) &&
          entry.name.trim() &&
          entry.days.length === 7 &&
          unique(entry.days.map((day) => String(day.weekday))) &&
          entry.days.every((day) => validDay(day)),
      )),
  )
}

function emptyPayload(clinicName: string): OnboardingPayload {
  return {
    name: clinicName,
    ownerName: '',
    email: '',
    phone: '',
    clinic: {
      foundedYear: '',
      whatsapp: '',
      instagram: '',
      facebook: '',
      website: '',
      taxId: '',
      taxIdKind: 'cnpj',
      defaultAudience: 'all',
      addressLine: '',
      addressNumber: '',
      addressDistrict: '',
      addressNote: '',
      city: '',
      state: '',
      postalCode: '',
    },
    occupations: [],
    services: [],
    teamMode: 'solo',
    professionals: [],
    businessHours: [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({
      weekday,
      enabled: weekday >= 1 && weekday <= 5,
      start: '09:00',
      end: weekday === 6 ? '13:00' : '18:00',
      breaks: [],
    })),
    professionalSchedules: [],
    preferences: {
      cancellationHours: 4,
      specialCancellationHours: 24,
      lateChangeRetentionPercent: 0,
      noShowRetentionPercent: 100,
      acceptInApp: false,
      packagePaymentMode: 'clinic_only',
    },
  }
}

export async function clinicRoutes(
  app: FastifyInstance,
  authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>,
  pool: TenantPool | undefined,
  suppliedConnectProvider?: ConnectProvider,
  mail?: ClinicMail,
) {
  let connectProvider = suppliedConnectProvider
  const params = clinicRefParams
  const authorized = createAuthorizedRoute(authenticate, pool)
  // Authenticate and read tenant-bound state before Stripe; the final write reauthorizes
  // and checks the draft version. No transaction is held open over network calls.
  /**
   * Whether the space chose payments in the app but Stripe has not received its sign-up yet
   * (still filling, not started, or Stripe unreachable). Never blocks the setup (ADR-056): the
   * space starts without payments in the app and turns them on in Recebimentos afterwards.
   */
  async function stripeStillPending(
    identityId: string,
    clinicRef: string,
    expectedVersion: number,
  ) {
    if (!pool) return true
    const transaction = <T>(work: Parameters<typeof withClinicTransaction<T>>[4]) =>
      withClinicTransaction(pool, identityId, clinicRef, 'onboarding:manage', work)
    const needsStripe = await transaction(async (connection, tenant) => {
      const row = (
        await connection.query(
          'SELECT c.status, d.payload, d.version FROM luminix.clinics c LEFT JOIN luminix.onboarding_drafts d ON d.clinic_id = c.id WHERE c.id = $1',
          [tenant.clinicId],
        )
      ).rows[0]
      // Completed requests remain replayable even if Stripe later changes state.
      if (row?.status === 'active') return false
      if (Number(row?.version) !== expectedVersion)
        throw Object.assign(new Error('Onboarding changed; reload before retrying'), {
          statusCode: 409,
        })
      return (row?.payload as OnboardingPayload | undefined)?.preferences?.acceptInApp === true
    })
    if (!needsStripe) return false
    try {
      connectProvider ??= createConnectProvider()
      const context = await connectProvider.context()
      const accountId = await transaction(async (connection, tenant) => {
        const row = (
          await connection.query(
            'SELECT account_id FROM luminix.stripe_connect_accounts WHERE clinic_id = $1 AND platform_account_id = $2 AND livemode = $3',
            [tenant.clinicId, context.platformAccountId, context.livemode],
          )
        ).rows[0]
        return row?.account_id ? String(row.account_id) : null
      })
      const status = accountId ? await connectProvider.status(accountId) : null
      // Sent to Stripe with nothing left to fill keeps payments in the app on (ADR-041): clients
      // only see Pix/card once Stripe approves the account.
      return !status || !connectSubmitted(status)
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 403) throw error
      return true
    }
  }
  clinicSettingsRoutes(app, authorized, params)
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/publication',
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, 'settings:manage', async (connection, tenant) => {
        const row = (
          await connection.query(
            `SELECT c.slug, c.status,
        coalesce(p.public_enabled, false) AS enabled, coalesce(p.public_address, false) AS address,
        coalesce(p.public_contacts, false) AS contacts,
        coalesce(p.search_listed, true) AS search FROM luminix.clinics c
        LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.id WHERE c.id = $1`,
            [tenant.clinicId],
          )
        ).rows[0]
        return { publication: row }
      }),
  )
  app.put<{
    Params: { clinicId: string }
    Body: { enabled: boolean; address: boolean; contacts: boolean; search?: boolean }
  }>(
    '/clinics/:clinicId/publication',
    {
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enabled', 'address', 'contacts'],
          properties: {
            enabled: { type: 'boolean' },
            address: { type: 'boolean' },
            contacts: { type: 'boolean' },
            // Optional: screens that do not show the choice leave it as it is.
            search: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) =>
      authorized(
        request,
        reply,
        'settings:manage',
        async (connection, tenant) => {
          const { enabled, address, contacts, search } = request.body
          await connection.query(
            'SELECT luminix.set_clinic_publication($1::uuid, $2::boolean, $3::boolean, $4::boolean)',
            [tenant.clinicId, enabled, address, contacts],
          )
          if (search !== undefined)
            await connection.query(
              'SELECT luminix.set_clinic_search_listing($1::uuid, $2::boolean)',
              [tenant.clinicId, search],
            )
          return { saved: true }
        },
        undefined,
        true,
      ),
  )
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/showcase',
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, 'settings:manage', async (connection, tenant) => {
        const [profile, services, photos] = await Promise.all([
          connection.query(
            'SELECT public_showcase AS showcase, initial_public_hero AS "initialHero" FROM luminix.clinic_profiles WHERE clinic_id = $1',
            [tenant.clinicId],
          ),
          connection.query(
            "SELECT id, name, category FROM luminix.services WHERE clinic_id = $1 AND status = 'active' ORDER BY category, name, id",
            [tenant.clinicId],
          ),
          connection.query(
            `SELECT m.id, m.large_object_key AS key
            FROM luminix.media_assets m JOIN luminix.clinic_profiles p ON p.clinic_id = m.clinic_id
            WHERE m.clinic_id = $1 AND m.kind = 'public_photo' AND m.status = 'ready'
              AND (p.public_showcase->'gallery' ? m.id::text
                OR p.public_showcase->>'linksBg' = m.id::text
                OR p.public_showcase->>'linksAvatar' = m.id::text OR EXISTS (
                SELECT 1 FROM jsonb_array_elements(
                  coalesce(p.public_showcase->'featured', '[]'::jsonb)
                  || coalesce(p.public_showcase->'servicePhotos', '[]'::jsonb)) f
                WHERE f->>'assetId' = m.id::text))`,
            [tenant.clinicId],
          ),
        ])
        return {
          showcase: profile.rows[0]?.showcase ?? {},
          initialHero: profile.rows[0]?.initialHero ?? null,
          services: services.rows,
          photos: photos.rows.map(({ id, key }) => ({ id, url: publicMediaUrl(String(key)) })),
        }
      }),
  )
  app.put<{ Params: { clinicId: string }; Body: Record<string, unknown> }>(
    '/clinics/:clinicId/showcase',
    {
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['style', 'subtitle', 'featured', 'gallery'],
          properties: {
            style: { type: 'string', enum: ['classic', 'hair-salon', 'standard', 'links'] },
            title: { type: 'string', maxLength: 100 },
            theme: {
              type: 'string',
              enum: ['', 'rosa', 'grafite', 'violeta', 'dourado', 'esmeralda', 'azul'],
            },
            heroCategory: {
              type: 'string',
              enum: [
                '',
                'cabelo',
                'barbearia',
                'estetica-avancada',
                'estetica-facial',
                'estetica-corporal',
                'depilacao',
                'massoterapia',
                'quiropraxia',
                'sobrancelhas',
                'cilios',
                'unhas',
                'tatuagem',
                'piercing',
              ],
            },
            // "links" page (0084): buttons in the visitor's order; urls only for custom links.
            links: {
              type: 'array',
              maxItems: 12,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['kind', 'label'],
                properties: {
                  kind: {
                    type: 'string',
                    enum: [
                      'booking',
                      'services',
                      'gallery',
                      'whatsapp',
                      'instagram',
                      'facebook',
                      'website',
                      'location',
                      'client',
                      'custom',
                    ],
                  },
                  label: { type: 'string', minLength: 1, maxLength: 60 },
                  url: { type: 'string', maxLength: 300, pattern: '^https?://[^\\s]+$' },
                  color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
                  compact: { type: 'boolean' },
                  effect: {
                    type: 'string',
                    enum: ['solid', 'gradient', 'neon', 'glass', 'outline'],
                  },
                },
              },
            },
            linksBg: { type: 'string', pattern: '^$|^[0-9a-fA-F-]{36}$' },
            // Round photo on top of the "links" page (0130); '' = the space's logo.
            linksAvatar: { type: 'string', pattern: '^$|^[0-9a-fA-F-]{36}$' },
            // Fixed site artwork (packages/contracts hero-art, 0083); '' = automatic by category.
            hero: {
              type: 'object',
              additionalProperties: false,
              properties: {
                bg: {
                  type: 'string',
                  enum: [
                    '',
                    'clinica-espelho',
                    'facial-elegante',
                    'salao-flores',
                    'unhas-acolhedor',
                    'unhas-bancada',
                    'tatuagem-luz-baixa',
                    'tatuagem-sofisticado',
                  ],
                },
                art: {
                  type: 'string',
                  enum: [
                    '',
                    'cabelo-ondulado',
                    'barba',
                    'tatuada',
                    'piercing',
                    'maca-relax',
                    'maca-estetica',
                    'depilacao',
                    'maos-unhas',
                  ],
                },
              },
            },
            subtitle: { type: 'string', maxLength: 120 },
            hidden: {
              type: 'array',
              maxItems: 8,
              uniqueItems: true,
              items: {
                type: 'string',
                enum: ['hours', 'foundedYear', 'app', 'socials', 'map', 'code'],
              },
            },
            // Look of the page (0085): closed values, unknown ones are ignored by the site.
            layout: {
              type: 'object',
              additionalProperties: false,
              properties: {
                surface: { type: 'string', enum: ['light', 'dark'] },
                packages: { type: 'string', enum: ['below', 'above', 'hidden'] },
                services: { type: 'string', enum: ['list', 'grid', 'bento', 'carousel'] },
                font: { type: 'string', enum: ['modern', 'elegant', 'bold'] },
                radius: { type: 'string', enum: ['soft', 'round', 'square'] },
                buttons: { type: 'string', enum: ['glass', 'solid', 'outline'] },
                bgFit: { type: 'string', enum: ['cover', 'split', 'blur'] },
                bgFocus: { type: 'string', enum: ['top', 'center', 'bottom'] },
                linksFeatured: { type: 'boolean' },
                linksGallery: { type: 'boolean' },
                linksMain: { type: 'string', enum: ['stack', 'row'] },
                iconSize: { type: 'string', enum: ['large', 'small'] },
                iconStyle: { type: 'string', enum: ['color', 'glass', 'outline', 'plain'] },
              },
            },
            gallery: { type: 'array', maxItems: 24, items: { type: 'string', format: 'uuid' } },
            servicePhotos: {
              type: 'array',
              maxItems: 80,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['serviceId', 'assetId'],
                properties: {
                  serviceId: { type: 'string', format: 'uuid' },
                  assetId: { type: 'string', format: 'uuid' },
                },
              },
            },
            featured: {
              type: 'array',
              maxItems: 6,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['serviceId'],
                properties: {
                  serviceId: { type: 'string', format: 'uuid' },
                  assetId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) =>
      authorized(
        request,
        reply,
        'settings:manage',
        async (connection, tenant) => {
          await connection.query('SELECT luminix.set_public_showcase($1::uuid, $2::jsonb)', [
            tenant.clinicId,
            JSON.stringify(request.body),
          ])
          return { saved: true }
        },
        undefined,
        true,
      ),
  )
  // Client area (portal /cliente) look: its own color and the services shown first (0082).
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/client-app',
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, 'settings:manage', async (connection, tenant) => {
        const [profile, services] = await Promise.all([
          connection.query(
            `SELECT p.public_showcase->'clientApp' AS "clientApp",
                    coalesce(nullif(p.public_showcase->>'theme', ''), s.theme) AS "siteTheme"
               FROM luminix.clinic_profiles p
               JOIN luminix.clinic_settings s ON s.clinic_id = p.clinic_id
              WHERE p.clinic_id = $1`,
            [tenant.clinicId],
          ),
          connection.query(
            "SELECT id, name, coalesce(category, 'Cuidados') AS category FROM luminix.services WHERE clinic_id = $1 AND status = 'active' ORDER BY category, name, id",
            [tenant.clinicId],
          ),
        ])
        const saved = (profile.rows[0]?.clientApp ?? {}) as { theme?: unknown; services?: unknown }
        return {
          clientApp: {
            theme: typeof saved.theme === 'string' ? saved.theme : '',
            services: Array.isArray(saved.services)
              ? saved.services.filter((id): id is string => typeof id === 'string')
              : [],
          },
          siteTheme: String(profile.rows[0]?.siteTheme ?? 'rosa'),
          services: services.rows,
        }
      }),
  )
  app.put<{ Params: { clinicId: string }; Body: { theme: string; services: string[] } }>(
    '/clinics/:clinicId/client-app',
    {
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['theme', 'services'],
          properties: {
            theme: { type: 'string', enum: clientAppThemes },
            services: {
              type: 'array',
              maxItems: 10,
              uniqueItems: true,
              items: { type: 'string', format: 'uuid' },
            },
          },
        },
      },
    },
    async (request, reply) =>
      authorized(
        request,
        reply,
        'settings:manage',
        async (connection, tenant) => {
          await connection.query(
            'SELECT luminix.set_client_app_appearance($1::uuid, $2::text, $3::jsonb)',
            [tenant.clinicId, request.body.theme, JSON.stringify(request.body.services)],
          )
          return { saved: true }
        },
        undefined,
        true,
      ),
  )
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/context',
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, null, async (connection, tenant) => {
        const clinic = (
          await connection.query(
            `SELECT c.id, c.name, c.slug, c.status, c.share_code, c.space_kind, s.theme,
                    CASE WHEN c.status = 'active'
                      THEN coalesce(d.completed_at, c.created_at) + interval '288 hours'
                    END AS trial_ends_at
               FROM luminix.clinics c
               JOIN luminix.clinic_settings s ON s.clinic_id = c.id
               LEFT JOIN luminix.onboarding_drafts d ON d.clinic_id = c.id
              WHERE c.id = $1`,
            [tenant.clinicId],
          )
        ).rows[0]
        const grants = (
          await connection.query(
            'SELECT permission_code FROM luminix.role_permissions WHERE clinic_id = $1 AND role_id = $2 ORDER BY permission_code',
            [tenant.clinicId, tenant.role],
          )
        ).rows
        if (!clinic) throw new Error('Clinic unavailable')
        // Plan state (ADR-039): trial, active, grace or read_only, computed by the database.
        const access = (
          await connection.query('SELECT luminix.clinic_access_state($1::uuid) AS access', [
            tenant.clinicId,
          ])
        ).rows[0]?.access as { trialEndsAt?: string | null } | undefined
        if (access?.trialEndsAt) clinic.trial_ends_at = access.trialEndsAt
        return {
          clinic,
          permissions: grants.map((grant) => String(grant.permission_code)),
          access: access ?? null,
        }
      }),
  )

  app.put<{ Params: { clinicId: string }; Body: { theme: string } }>(
    '/clinics/:clinicId/theme',
    {
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['theme'],
          properties: {
            theme: {
              type: 'string',
              enum: ['rosa', 'grafite', 'violeta', 'dourado', 'esmeralda', 'azul'],
            },
          },
        },
      },
    },
    async (request, reply) =>
      authorized(
        request,
        reply,
        'settings:manage',
        async (connection, tenant) => {
          await connection.query('SELECT luminix.set_clinic_theme($1::uuid, $2::text)', [
            tenant.clinicId,
            request.body.theme,
          ])
          return { theme: request.body.theme }
        },
        undefined,
        true,
      ),
  )

  // Studio, Clínica, Salão, SPA or Espaço: the wording of the panel and the name in front.
  app.put<{ Params: { clinicId: string }; Body: { spaceKind: string } }>(
    '/clinics/:clinicId/space-kind',
    {
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['spaceKind'],
          properties: {
            spaceKind: { type: 'string', enum: ['studio', 'clinica', 'salao', 'spa', 'espaco'] },
          },
        },
      },
    },
    async (request, reply) =>
      authorized(
        request,
        reply,
        'settings:manage',
        async (connection, tenant) => {
          const {
            rows: [row],
          } = await connection.query(
            'SELECT luminix.set_clinic_space_kind($1::uuid, $2::text) AS name',
            [tenant.clinicId, request.body.spaceKind],
          )
          return { spaceKind: request.body.spaceKind, name: String(row.name) }
        },
        undefined,
        true,
      ),
  )

  const mediaParams = {
    type: 'object',
    additionalProperties: false,
    required: ['clinicId', 'assetId', 'action'],
    properties: {
      clinicId: params.properties.clinicId,
      assetId: { type: 'string', format: 'uuid' },
      action: { type: 'string', enum: ['small', 'large', 'finalize'] },
    },
  } as const
  app.post<{
    Params: { clinicId: string }
    Body: { kind: MediaKind; subjectRef?: string }
  }>(
    '/clinics/:clinicId/media',
    {
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['kind'],
          properties: {
            kind: {
              type: 'string',
              enum: [
                'clinic_logo',
                'professional_photo',
                'public_photo',
                'library_photo',
                'client_photo',
                'product_photo',
              ],
            },
            subjectRef: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) =>
      authorized(request, reply, mediaPermission(request.body.kind), async (connection, tenant) => {
        const row = (
          await connection.query(
            'SELECT * FROM luminix.begin_media_upload($1::uuid, $2::text, $3::uuid)',
            [tenant.clinicId, request.body.kind, request.body.subjectRef ?? null],
          )
        ).rows[0]
        return { asset: { id: String(row.asset_id), status: String(row.asset_status) } }
      }),
  )
  app.put<{
    Params: { clinicId: string; assetId: string; action: MediaVariant }
    Body: Buffer
  }>(
    '/clinics/:clinicId/media/:assetId/:action',
    { bodyLimit: 2_500_000, schema: { params: mediaParams } },
    async (request, reply) => {
      if (!['small', 'large'].includes(request.params.action))
        return reply.code(404).send({ error: 'Not found' })
      if (
        !Buffer.isBuffer(request.body) ||
        !imageContentTypes.includes(request.headers['content-type'] ?? '')
      )
        return reply.code(400).send({ error: 'Invalid image' })
      return authorized(request, reply, null, async (connection, tenant) => {
        const asset = (
          await connection.query(
            'SELECT id, kind, subject_ref, status FROM luminix.media_assets WHERE clinic_id = $1 AND id = $2',
            [tenant.clinicId, request.params.assetId],
          )
        ).rows[0]
        if (!asset || asset.status !== 'pending')
          throw Object.assign(new Error('Media upload unavailable'), { statusCode: 409 })
        const permission = mediaPermission(asset.kind as MediaKind)
        await connection.query(
          'SELECT * FROM luminix.authorize_staff_clinic($1::uuid, $2::uuid, $3::text)',
          [tenant.userId, tenant.clinicId, permission],
        )
        const uploaded = await uploadMediaVariant({
          clinicId: tenant.clinicId,
          assetId: request.params.assetId,
          kind: asset.kind as MediaKind,
          subjectRef: asset.subject_ref ? String(asset.subject_ref) : null,
          variant: request.params.action,
          body: request.body,
        })
        return { variant: request.params.action, bytes: uploaded.bytes }
      })
    },
  )
  app.post<{
    Params: { clinicId: string; assetId: string; action: 'finalize' }
    Body: Record<string, never>
  }>(
    '/clinics/:clinicId/media/:assetId/:action',
    {
      schema: {
        params: mediaParams,
        body: { type: 'object', additionalProperties: false },
      },
    },
    async (request, reply) => {
      if (request.params.action !== 'finalize') return reply.code(404).send({ error: 'Not found' })
      return authorized(request, reply, null, async (connection, tenant) => {
        const asset = (
          await connection.query(
            'SELECT id, kind, subject_ref, status FROM luminix.media_assets WHERE clinic_id = $1 AND id = $2',
            [tenant.clinicId, request.params.assetId],
          )
        ).rows[0]
        if (!asset || asset.status !== 'pending')
          throw Object.assign(new Error('Media upload unavailable'), { statusCode: 409 })
        await connection.query(
          'SELECT * FROM luminix.authorize_staff_clinic($1::uuid, $2::uuid, $3::text)',
          [tenant.userId, tenant.clinicId, mediaPermission(asset.kind as MediaKind)],
        )
        const variants = await verifyMediaVariants({
          clinicId: tenant.clinicId,
          assetId: request.params.assetId,
          kind: asset.kind as MediaKind,
          subjectRef: asset.subject_ref ? String(asset.subject_ref) : null,
        })
        const ready = (
          await connection.query(
            'SELECT * FROM luminix.complete_media_upload($1::uuid, $2::uuid, $3::integer, $4::integer)',
            [tenant.clinicId, request.params.assetId, variants.small.bytes, variants.large.bytes],
          )
        ).rows[0]
        return {
          asset: {
            id: String(ready.asset_id),
            status: String(ready.asset_status),
            ...(isPrivateKind(asset.kind as MediaKind)
              ? {
                  smallUrl: await privateMediaUrl(String(ready.small_object_key)),
                  largeUrl: await privateMediaUrl(String(ready.large_object_key)),
                }
              : {
                  smallUrl: publicMediaUrl(String(ready.small_object_key)),
                  largeUrl: publicMediaUrl(String(ready.large_object_key)),
                }),
          },
        }
      })
    },
  )
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/settings',
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, 'settings:manage', async (connection, tenant) => {
        const settings = (
          await connection.query(
            `SELECT s.timezone, s.locale, s.currency,
                    p.owner_name, p.contact_email, p.contact_phone,
                    rules.booking_notice_minutes, rules.booking_window_days,
                    rules.cancellation_notice_minutes, rules.special_cancellation_notice_minutes,
                    rules.rescheduling_notice_minutes, rules.client_instructions,
                    rules.late_change_retention_percent, rules.no_show_retention_percent,
                    rules.deposit_scope, rules.deposit_percent, rules.deposit_threshold_cents,
                    (SELECT coalesce(jsonb_agg(svc.id), '[]'::jsonb)
                       FROM luminix.services svc WHERE svc.clinic_id = s.clinic_id
                         AND svc.deposit_required) AS deposit_service_ids,
                    (SELECT coalesce(jsonb_agg(jsonb_build_object(
                      'serviceId', svc.id, 'name', svc.name,
                      'lateChangeRetentionPercent', svc.late_change_retention_percent,
                      'noShowRetentionPercent', svc.no_show_retention_percent
                    ) ORDER BY svc.name), '[]'::jsonb)
                     FROM luminix.services svc WHERE svc.clinic_id = s.clinic_id
                       AND (svc.late_change_retention_percent IS NOT NULL
                         OR svc.no_show_retention_percent IS NOT NULL)) AS retention_overrides,
                    logo.small_object_key AS logo_key
               FROM luminix.clinic_settings s
               LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = s.clinic_id
               LEFT JOIN luminix.booking_policies rules ON rules.clinic_id = s.clinic_id
               LEFT JOIN luminix.media_assets logo
                 ON logo.clinic_id = p.clinic_id AND logo.id = p.logo_asset_id
              WHERE s.clinic_id = $1`,
            [tenant.clinicId],
          )
        ).rows[0]
        if (!settings) throw new Error('Settings unavailable')
        return {
          settings: {
            timezone: settings.timezone,
            locale: settings.locale,
            currency: settings.currency,
          },
          bookingRules:
            settings.cancellation_notice_minutes == null
              ? null
              : {
                  bookingNoticeHours:
                    settings.booking_notice_minutes == null
                      ? null
                      : Number(settings.booking_notice_minutes) / 60,
                  bookingWindowDays: settings.booking_window_days,
                  cancellationHours: Number(settings.cancellation_notice_minutes) / 60,
                  specialCancellationHours:
                    Number(settings.special_cancellation_notice_minutes) / 60,
                  reschedulingHours:
                    settings.rescheduling_notice_minutes == null
                      ? null
                      : Number(settings.rescheduling_notice_minutes) / 60,
                  clientInstructions: settings.client_instructions,
                  lateChangeRetentionPercent: settings.late_change_retention_percent,
                  noShowRetentionPercent: settings.no_show_retention_percent,
                  serviceRetentionOverrides: settings.retention_overrides,
                  depositScope: settings.deposit_scope,
                  depositPercent: settings.deposit_percent,
                  depositThresholdCents: settings.deposit_threshold_cents,
                  depositServiceIds: settings.deposit_service_ids,
                },
          profile: settings.owner_name
            ? {
                ownerName: settings.owner_name,
                email: settings.contact_email,
                phone: settings.contact_phone,
                logoUrl: settings.logo_key ? publicMediaUrl(String(settings.logo_key)) : null,
              }
            : null,
        }
      }),
  )

  const onboardingPayloadSchema = {
    type: 'object',
    additionalProperties: false,
    required: [
      'name',
      'ownerName',
      'email',
      'phone',
      'clinic',
      'occupations',
      'services',
      'teamMode',
      'professionals',
      'businessHours',
      'professionalSchedules',
      'preferences',
    ],
    properties: {
      name: { type: 'string', minLength: 0, maxLength: 160 },
      ownerName: { type: 'string', minLength: 0, maxLength: 120 },
      email: { type: 'string', minLength: 0, maxLength: 254 },
      phone: { type: 'string', minLength: 0, maxLength: 16, pattern: '^$|^\\+[1-9][0-9]{7,14}$' },
      clinic: {
        type: 'object',
        additionalProperties: false,
        required: [
          'foundedYear',
          'whatsapp',
          'instagram',
          'facebook',
          'website',
          'taxId',
          'addressLine',
          'addressNumber',
          'addressDistrict',
          'addressNote',
          'taxIdKind',
          'defaultAudience',
          'city',
          'state',
          'postalCode',
        ],
        properties: {
          theme: {
            type: 'string',
            enum: ['rosa', 'grafite', 'violeta', 'dourado', 'esmeralda', 'azul'],
          },
          spaceKind: { type: 'string', enum: ['studio', 'clinica', 'salao', 'spa', 'espaco'] },
          category: {
            type: 'string',
            enum: [
              'cabelo',
              'tatuagem',
              'barbearia',
              'unhas',
              'depilacao',
              'massoterapia',
              'quiropraxia',
              'estetica-avancada',
              'estetica-facial',
              'estetica-corporal',
              'sobrancelhas',
              'cilios',
              'piercing',
            ],
          },
          foundedYear: { type: 'string', maxLength: 4, pattern: '^$|^[0-9]{4}$' },
          whatsapp: { type: 'string', maxLength: 16, pattern: '^$|^\\+[1-9][0-9]{7,14}$' },
          instagram: { type: 'string', maxLength: 120 },
          facebook: { type: 'string', maxLength: 300 },
          website: { type: 'string', maxLength: 300 },
          taxId: { type: 'string', maxLength: 18 },
          addressLine: { type: 'string', maxLength: 240 },
          addressNumber: { type: 'string', maxLength: 20 },
          addressDistrict: { type: 'string', maxLength: 120 },
          addressNote: { type: 'string', maxLength: 240 },
          taxIdKind: { type: 'string', enum: ['cpf', 'cnpj'] },
          defaultAudience: { type: 'string', enum: ['all', 'women', 'men'] },
          homeService: { type: 'boolean' },
          noPhysicalAddress: { type: 'boolean' },
          homeFeeCents: { type: 'integer', minimum: 0, maximum: 1000000 },
          defaultBreak: {
            type: 'object',
            additionalProperties: false,
            required: ['start', 'end'],
            properties: {
              start: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
              end: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
            },
          },
          city: { type: 'string', maxLength: 120 },
          state: { type: 'string', maxLength: 2, pattern: '^$|^[A-Z]{2}$' },
          postalCode: { type: 'string', maxLength: 9, pattern: '^$|^[0-9-]{1,9}$' },
          logoAssetId: { type: 'string', format: 'uuid' },
          holidayHours: {
            type: 'object',
            additionalProperties: false,
            required: ['enabled', 'start', 'end'],
            properties: {
              enabled: { type: 'boolean' },
              start: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
              end: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
              homeVisit: { type: 'boolean' },
              customBreak: { type: 'boolean' },
              breaks: {
                type: 'array',
                maxItems: 4,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['start', 'end'],
                  properties: {
                    start: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                    end: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                  },
                },
              },
            },
          },
        },
      },
      occupations: {
        type: 'array',
        maxItems: 20,
        items: { type: 'string', minLength: 1, maxLength: 120 },
      },
      services: {
        type: 'array',
        maxItems: 80,
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'id',
            'category',
            'name',
            'description',
            'priceCents',
            'durationMinutes',
            'priceType',
            'bookingMode',
            'audience',
            'resourceName',
            'cancellationHours',
          ],
          properties: {
            id: { type: 'string', format: 'uuid' },
            category: { type: 'string', minLength: 1, maxLength: 120 },
            name: { type: 'string', minLength: 1, maxLength: 160 },
            description: { type: 'string', maxLength: 1200 },
            priceCents: { type: 'integer', minimum: 0, maximum: 999999999 },
            durationMinutes: { type: 'integer', minimum: 1, maximum: 1440 },
            priceType: { type: 'string', enum: ['fixed', 'from', 'quote'] },
            bookingMode: { type: 'string', enum: ['instant', 'request', 'manual_release'] },
            audience: { type: 'string', enum: ['all', 'women', 'men'] },
            audienceChosen: { type: 'boolean' },
            sensitive: { type: 'boolean' },
            evaluation: { type: 'boolean' },
            depositMode: { type: 'string', enum: ['inherit', 'percent', 'fixed'] },
            depositPercent: {
              anyOf: [{ type: 'integer', minimum: 1, maximum: 100 }, { type: 'null' }],
            },
            depositCents: {
              anyOf: [{ type: 'integer', minimum: 1, maximum: 99999999 }, { type: 'null' }],
            },
            // Also done at the client's home (0098), when the space goes out.
            homeAvailable: { type: 'boolean' },
            resourceName: { type: 'string', maxLength: 160 },
            cancellationHours: {
              anyOf: [{ type: 'integer', minimum: 0, maximum: 168 }, { type: 'null' }],
            },
            depositRequired: { type: 'boolean' },
            lateChangeRetentionPercent: {
              anyOf: [{ type: 'integer', minimum: 0, maximum: 100 }, { type: 'null' }],
            },
            noShowRetentionPercent: {
              anyOf: [{ type: 'integer', minimum: 0, maximum: 100 }, { type: 'null' }],
            },
          },
        },
      },
      teamMode: { type: 'string', enum: ['solo', 'team'] },
      professionals: {
        type: 'array',
        maxItems: 30,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name', 'role', 'gender', 'audience', 'serviceNames', 'serviceIds'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string', minLength: 1, maxLength: 160 },
            role: { type: 'string', minLength: 1, maxLength: 120 },
            gender: { type: 'string', enum: ['female', 'male'] },
            commissionBps: {
              anyOf: [{ type: 'integer', minimum: 0, maximum: 10000 }, { type: 'null' }],
            },
            audience: { type: 'string', enum: ['all', 'women', 'men'] },
            serviceNames: {
              type: 'array',
              maxItems: 80,
              items: { type: 'string', minLength: 1, maxLength: 160 },
            },
            serviceIds: {
              type: 'array',
              maxItems: 80,
              items: { type: 'string', format: 'uuid' },
            },
            serviceAudiences: {
              type: 'object',
              maxProperties: 80,
              additionalProperties: { type: 'string', enum: ['all', 'women', 'men'] },
            },
            photoAssetId: { type: 'string', format: 'uuid' },
            homeVisit: { type: 'boolean' },
          },
        },
      },
      businessHours: {
        type: 'array',
        minItems: 7,
        maxItems: 7,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['weekday', 'enabled', 'start', 'end'],
          properties: {
            weekday: { type: 'integer', minimum: 0, maximum: 6 },
            enabled: { type: 'boolean' },
            start: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
            end: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
            homeVisit: { type: 'boolean' },
            customBreak: { type: 'boolean' },
            breaks: {
              type: 'array',
              maxItems: 4,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['start', 'end'],
                properties: {
                  start: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                  end: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                },
              },
            },
          },
        },
      },
      uiFocus: { type: 'string', enum: ['address', 'hours', 'payments', 'rules'] },
      professionalSchedules: {
        type: 'array',
        maxItems: 30,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['professionalId', 'name', 'days'],
          properties: {
            professionalId: { type: 'string', format: 'uuid' },
            name: { type: 'string', minLength: 1, maxLength: 160 },
            followsClinicHours: { type: 'boolean' },
            holidayHours: {
              type: 'object',
              additionalProperties: false,
              required: ['enabled', 'start', 'end'],
              properties: {
                enabled: { type: 'boolean' },
                start: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                end: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                homeVisit: { type: 'boolean' },
                customBreak: { type: 'boolean' },
                breaks: {
                  type: 'array',
                  maxItems: 4,
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['start', 'end'],
                    properties: {
                      start: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                      end: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                    },
                  },
                },
              },
            },
            days: {
              type: 'array',
              minItems: 7,
              maxItems: 7,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['weekday', 'enabled', 'start', 'end'],
                properties: {
                  weekday: { type: 'integer', minimum: 0, maximum: 6 },
                  enabled: { type: 'boolean' },
                  start: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                  end: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                  breaks: {
                    type: 'array',
                    maxItems: 4,
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      required: ['start', 'end'],
                      properties: {
                        start: {
                          type: 'string',
                          pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$',
                        },
                        end: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
                      },
                    },
                  },
                  homeVisit: { type: 'boolean' },
                  customBreak: { type: 'boolean' },
                },
              },
            },
          },
        },
      },
      preferences: {
        type: 'object',
        additionalProperties: false,
        required: [
          'cancellationHours',
          'specialCancellationHours',
          'acceptInApp',
          'packagePaymentMode',
        ],
        properties: {
          bookingNoticeHours: { type: 'integer', minimum: 0, maximum: 168 },
          bookingWindowDays: { type: 'integer', minimum: 7, maximum: 365 },
          reschedulingHours: {
            anyOf: [{ type: 'integer', minimum: 0, maximum: 336 }, { type: 'null' }],
          },
          clientInstructions: { type: 'string', maxLength: 500 },
          lateChangeRetentionPercent: { type: 'integer', minimum: 0, maximum: 100 },
          noShowRetentionPercent: { type: 'integer', minimum: 0, maximum: 100 },
          depositScope: {
            type: 'string',
            enum: ['none', 'all', 'threshold', 'special', 'selected'],
          },
          depositPercent: { type: 'integer', minimum: 1, maximum: 100 },
          depositThresholdCents: { type: 'integer', minimum: 1, maximum: 100000000 },
          specialTreatmentsDismissed: { type: 'boolean' },
          cancellationHours: { type: 'integer', minimum: 0, maximum: 168 },
          specialCancellationHours: { type: 'integer', minimum: 0, maximum: 336 },
          acceptInApp: { type: 'boolean' },
          packagePaymentMode: { type: 'string', enum: ['clinic_only', 'in_app', 'both'] },
          pix: {
            type: 'object',
            additionalProperties: false,
            required: ['keyType', 'key', 'holderName', 'holdMinutes'],
            properties: {
              keyType: {
                anyOf: [
                  { type: 'string', enum: ['cpf', 'cnpj', 'email', 'phone', 'random'] },
                  { type: 'null' },
                ],
              },
              key: { type: 'string', maxLength: 80 },
              holderName: { type: 'string', maxLength: 60 },
              holdMinutes: { type: 'integer', minimum: 15, maximum: 1440 },
            },
          },
        },
      },
    },
  } as const
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/onboarding',
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, 'onboarding:manage', async (connection, tenant) => {
        const draft = (
          await connection.query(
            'SELECT version, format_version, step, status, payload FROM luminix.onboarding_drafts WHERE clinic_id = $1',
            [tenant.clinicId],
          )
        ).rows[0]
        const clinic = (
          await connection.query('SELECT name, status FROM luminix.clinics WHERE id = $1', [
            tenant.clinicId,
          ])
        ).rows[0]
        if (!clinic) throw new Error('Clinic unavailable')
        const stored =
          draft?.payload && typeof draft.payload === 'object' && !Array.isArray(draft.payload)
            ? (draft.payload as OnboardingPayload)
            : emptyPayload(String(clinic.name))
        const payload = {
          ...emptyPayload(String(clinic.name)),
          ...stored,
          clinic: { ...emptyPayload(String(clinic.name)).clinic, ...stored.clinic },
          professionals: stored.professionals ?? [],
        }
        const assetIds = [
          payload.clinic.logoAssetId,
          ...payload.professionals.map((person) => person.photoAssetId),
        ].filter((id): id is string => Boolean(id))
        if (assetIds.length > 0) {
          const assets = await connection.query(
            `SELECT id::text AS id, large_object_key
               FROM luminix.media_assets
              WHERE clinic_id = $1 AND status = 'ready' AND id = ANY($2::uuid[])`,
            [tenant.clinicId, assetIds],
          )
          const urls = new Map(
            assets.rows.map((row) => [
              String(row.id),
              publicMediaUrl(String(row.large_object_key)),
            ]),
          )
          const logoUrl = payload.clinic.logoAssetId
            ? urls.get(payload.clinic.logoAssetId)
            : undefined
          if (logoUrl) payload.clinic = { ...payload.clinic, logoUrl }
          payload.professionals = payload.professionals.map((person) => {
            const photoUrl = person.photoAssetId ? urls.get(person.photoAssetId) : undefined
            return photoUrl ? { ...person, photoUrl } : person
          })
        }
        return {
          draft: draft
            ? {
                version: Number(draft.version),
                formatVersion: 3,
                step: draft.step,
                status: draft.status,
                payload,
              }
            : {
                version: 0,
                formatVersion: 3,
                step: 'contact',
                status: 'draft',
                payload: emptyPayload(String(clinic.name)),
              },
        }
      }),
  )
  app.put<{
    Params: { clinicId: string }
    Body: { version: number; step: string; payload: OnboardingPayload }
  }>(
    '/clinics/:clinicId/onboarding',
    {
      bodyLimit: 131072,
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['version', 'step', 'payload'],
          properties: {
            version: { type: 'integer', minimum: 0 },
            step: {
              type: 'string',
              enum: [...onboardingSteps],
            },
            payload: onboardingPayloadSchema,
          },
        },
      },
    },
    async (request, reply) => {
      if (!validPayload(request.body.payload))
        return reply.code(400).send({ error: 'Invalid onboarding data' })
      // The draft keeps the key as the Pix directory stores it (digits, +55...).
      const pix = request.body.payload.preferences.pix
      if (pix?.key.trim() && pix.keyType) pix.key = normalizePixKey(pix.keyType, pix.key)
      return authorized(request, reply, 'onboarding:manage', async (connection, tenant) => {
        const row = await saveOnboardingDraft(
          connection,
          tenant.clinicId,
          request.body.version,
          request.body.step,
          request.body.payload,
        )
        return {
          draft: {
            version: Number(row.draft_version),
            formatVersion: 3,
            step: row.draft_step,
            status: 'draft',
            payload: row.draft_payload,
          },
        }
      })
    },
  )
  app.post<{
    Params: { clinicId: string }
    Body: { version: number; publication?: { address: boolean; contacts: boolean } }
  }>(
    '/clinics/:clinicId/onboarding/complete',
    {
      schema: {
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['version'],
          properties: {
            version: { type: 'integer', minimum: 1 },
            publication: {
              type: 'object',
              additionalProperties: false,
              required: ['address', 'contacts'],
              properties: { address: { type: 'boolean' }, contacts: { type: 'boolean' } },
            },
          },
        },
      },
    },
    async (request, reply) => {
      let stripePending = false
      const result = await authorized(
        request,
        reply,
        'onboarding:manage',
        async (connection, tenant) => {
          const row = (
            await connection.query(
              'SELECT * FROM luminix.complete_onboarding($1::uuid, $2::integer)',
              [tenant.clinicId, request.body.version],
            )
          ).rows[0]
          // Stripe still without the sign-up (ADR-056): the space opens without payments in the
          // app, exactly as Recebimentos saves it, and turns them on there once Stripe has it.
          if (stripePending && !row.replayed) {
            await connection.query('SELECT luminix.set_in_app_payments($1::uuid, false)', [
              tenant.clinicId,
            ])
            await connection.query(
              "SELECT luminix.set_package_payment_mode($1::uuid, 'clinic_only')",
              [tenant.clinicId],
            )
          }
          // What the setup marked for home visits: services and who goes (0098).
          await connection.query('SELECT luminix.apply_onboarding_home($1::uuid)', [
            tenant.clinicId,
          ])
          const publication = request.body.publication
          if (publication && !row.replayed) {
            await connection.query(
              'SELECT luminix.set_clinic_publication($1::uuid, true, $2::boolean, $3::boolean)',
              [tenant.clinicId, publication.address, publication.contacts],
            )
          }
          const {
            rows: [publicPage],
          } = await connection.query(
            `SELECT c.slug, p.public_enabled AS enabled
             FROM luminix.clinics c JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
             WHERE c.id = $1`,
            [tenant.clinicId],
          )
          return {
            publicSlug: publicPage?.enabled ? String(publicPage.slug) : null,
            clinic: {
              id: tenant.clinicId,
              name: row.clinic_name,
              status: row.clinic_status,
              shareCode: row.clinic_share_code,
            },
            version: Number(row.draft_version),
            replayed: row.replayed,
            inAppWaitingStripe: stripePending && !row.replayed,
            // First completion only: the welcome e-mail goes out after commit.
            welcome: row.replayed ? null : await loadClinicContact(connection, tenant.clinicId),
          }
        },
        async (identityId) => {
          stripePending = await stripeStillPending(
            identityId,
            request.params.clinicId,
            request.body.version,
          )
        },
        true,
      )
      if (reply.sent || !result || typeof result !== 'object') return result
      const { welcome, ...body } = result as {
        welcome: Awaited<ReturnType<typeof loadClinicContact>> | null
        clinic: { id: string; shareCode: string | null }
      }
      const panelUrl = adminUrl(mail, `/c/${body.clinic.shareCode || body.clinic.id}`)
      if (welcome?.ownerEmail && panelUrl)
        sendLater(
          mail,
          clinicWelcomeEmail({
            to: welcome.ownerEmail,
            ownerName: welcome.ownerName,
            clinicName: welcome.clinicName,
            siteUrl: welcome.siteUrl,
            appCode: welcome.appCode,
            panelUrl,
          }),
          request.log,
        )
      return body
    },
  )
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/overview',
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, 'clinic:manage', async (connection, tenant) => {
        const occupations = await connection.query(
          'SELECT name FROM luminix.occupations WHERE clinic_id = $1 ORDER BY name LIMIT 30',
          [tenant.clinicId],
        )
        const services = await connection.query(
          'SELECT name, price_cents, duration_minutes FROM luminix.services WHERE clinic_id = $1 AND status = $2 ORDER BY name LIMIT 30',
          [tenant.clinicId, 'active'],
        )
        const professionals = await connection.query(
          `SELECT p.display_name, photo.small_object_key AS photo_key
             FROM luminix.professionals p
             LEFT JOIN luminix.media_assets photo
               ON photo.clinic_id = p.clinic_id AND photo.id = p.photo_asset_id
            WHERE p.clinic_id = $1 AND p.status = $2 ORDER BY p.display_name LIMIT 20`,
          [tenant.clinicId, 'active'],
        )
        const clinic = await connection.query(
          'SELECT name, status, share_code FROM luminix.clinics WHERE id = $1',
          [tenant.clinicId],
        )
        return {
          clinic: clinic.rows[0],
          occupations: occupations.rows,
          services: services.rows,
          professionals: professionals.rows.map((professional) => ({
            display_name: professional.display_name,
            photo_url: professional.photo_key
              ? publicMediaUrl(String(professional.photo_key))
              : null,
          })),
        }
      }),
  )
  // "Primeiros passos" on Início: what the space has already done, read from the real data so
  // the checklist never trusts a click alone.
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/first-steps',
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, 'settings:manage', async (connection, tenant) => {
        const row = (
          await connection.query(
            `SELECT
               (SELECT count(*)::int FROM luminix.services
                 WHERE clinic_id = $1 AND status = 'active') AS services,
               EXISTS (SELECT 1 FROM luminix.weekly_availability
                 WHERE clinic_id = $1 AND is_available) AS hours,
               (SELECT c.status = 'active' AND coalesce(p.public_enabled, false)
                  FROM luminix.clinics c
                  LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
                 WHERE c.id = $1) AS published,
               (SELECT count(*)::int FROM luminix.clinic_clients WHERE clinic_id = $1) AS clients,
               (SELECT count(*)::int FROM luminix.appointments
                 WHERE clinic_id = $1 AND status <> 'canceled') AS appointments,
               (SELECT first_steps_done_at IS NOT NULL FROM luminix.clinics
                 WHERE id = $1) AS completed`,
            [tenant.clinicId],
          )
        ).rows[0]
        return {
          services: Number(row?.services ?? 0),
          hours: row?.hours === true,
          published: row?.published === true,
          clients: Number(row?.clients ?? 0),
          appointments: Number(row?.appointments ?? 0),
          // Finished once (0100): stays finished on every device.
          completed: row?.completed === true,
        }
      }),
  )

  app.post<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/first-steps/done',
    { schema: { params } },
    async (request, reply) =>
      authorized(request, reply, 'settings:manage', async (connection, tenant) => {
        await connection.query('SELECT luminix.mark_first_steps_done($1::uuid)', [tenant.clinicId])
        return { completed: true }
      }),
  )
}
