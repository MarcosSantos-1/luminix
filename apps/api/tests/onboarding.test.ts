import { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ConnectProvider, ConnectStatus } from '../src/modules/payments/stripe-connect.js'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

let db: PGlite
let connection: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
let clinicA: string
let clinicB: string
const serviceA = '11111111-1111-4111-8111-111111111111'
const serviceB = '22222222-2222-4222-8222-222222222222'
const professionalA = '33333333-3333-4333-8333-333333333333'
const readyStatus: ConnectStatus = {
  state: 'active',
  chargesEnabled: true,
  payoutsEnabled: true,
  requirementsDue: 0,
  testMode: true,
}
const connectStatus = vi.fn(async (): Promise<ConnectStatus> => ({ ...readyStatus }))
const connectContext = vi.fn(async () => ({
  platformAccountId: 'acct_platformOnboarding',
  livemode: false,
  publishableKey: 'pk_test_fixture',
}))
const connectProvider: ConnectProvider = {
  context: connectContext,
  status: connectStatus,
  create: async () => 'acct_onboardingB',
  session: async () => 'test_secret',
}
const payload = {
  name: 'Clínica A final',
  ownerName: 'Ana Souza',
  email: 'ana.a@example.com',
  phone: '+5511999990001',
  clinic: {
    theme: 'violeta',
    foundedYear: '2020',
    whatsapp: '+5511999990001',
    instagram: '@clinicaa',
    facebook: '',
    website: '',
    taxId: '04.252.011/0001-10',
    taxIdKind: 'cnpj',
    defaultAudience: 'all',
    addressLine: 'Rua A',
    addressNumber: '10',
    addressDistrict: 'Sé',
    addressNote: 'Sala 2',
    city: 'São Paulo',
    state: 'SP',
    postalCode: '01001000',
  },
  occupations: ['Estética facial'],
  services: [
    {
      id: serviceA,
      category: 'Estética facial',
      name: 'Limpeza facial premium',
      description: 'Limpeza completa',
      priceCents: 9000,
      durationMinutes: 60,
      priceType: 'fixed',
      bookingMode: 'instant',
      audience: 'all',
      resourceName: '',
      cancellationHours: null,
    },
    {
      id: serviceB,
      category: 'Depilação',
      name: 'Depilação com cera: íntima completa',
      description: 'Depilação íntima conforme cobertura definida pela clínica.',
      priceCents: 8500,
      durationMinutes: 60,
      priceType: 'fixed',
      bookingMode: 'instant',
      audience: 'women',
      sensitive: true,
      resourceName: '',
      cancellationHours: null,
    },
  ],
  teamMode: 'solo',
  professionals: [
    {
      id: professionalA,
      name: 'Ana Renomeada',
      role: 'Esteticista',
      commissionBps: 1550,
      gender: 'female',
      audience: 'all',
      serviceNames: ['Limpeza de pele', 'Depilação com cera: íntima completa'],
      serviceIds: [serviceA, serviceB],
      serviceAudiences: { [serviceB]: 'men' },
    },
  ],
  businessHours: [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({
    weekday,
    enabled: weekday >= 1 && weekday <= 5,
    start: '09:00',
    end: '18:00',
    breaks: weekday === 1 ? [{ start: '13:00', end: '14:00' }] : [],
  })),
  professionalSchedules: [
    {
      professionalId: professionalA,
      name: 'Ana',
      days: [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({
        weekday,
        enabled: weekday >= 1 && weekday <= 5,
        start: '09:00',
        end: '18:00',
        breaks: weekday === 1 ? [{ start: '13:00', end: '14:00' }] : [],
      })),
    },
  ],
  uiFocus: 'address',
  preferences: {
    bookingNoticeHours: 4,
    bookingWindowDays: 90,
    reschedulingHours: null,
    clientInstructions: 'Chegue 10 minutos antes. 💜',
    cancellationHours: 12,
    specialCancellationHours: 24,
    acceptInApp: false,
    packagePaymentMode: 'clinic_only',
  },
}
beforeAll(async () => {
  db = new PGlite()
  connection = {
    async query(sql, values) {
      if (values) return db.query(sql, values)
      const results = await db.exec(sql)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  const a = (
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['onboarding-a'])
  ).rows[0].identity_id
  const b = (
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['onboarding-b'])
  ).rows[0].identity_id
  clinicA = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1, $2)', [
        a,
        'Clínica A',
      ])
    ).rows[0].clinic_id,
  )
  clinicB = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1, $2)', [
        b,
        'Clínica B',
      ])
    ).rows[0].clinic_id,
  )
  await db.exec('SET ROLE luminix_api')
  app = await buildApp(
    {},
    {
      database: connection,
      connectProvider,
      tenantPool: { connect: async () => ({ ...connection, release: () => {} }) },
      verifyToken: async (token) => ({ uid: token }),
    },
  )
})
afterEach(() => vi.restoreAllMocks())

afterAll(async () => {
  await app?.close()
  await db?.close()
})
const call = (
  uid: string,
  method: 'GET' | 'PUT' | 'POST',
  clinic: string,
  suffix: string,
  body?: object,
) =>
  app.inject({
    method,
    url: `/clinics/${clinic}/${suffix}`,
    headers: { authorization: `Bearer ${uid}`, 'content-type': 'application/json' },
    payload: body ? JSON.stringify(body) : undefined,
  })

describe('versioned clinic onboarding', () => {
  it('rejects invalid booking rules without saving them', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 61_000)
    for (const patch of [
      { bookingNoticeHours: -1 },
      { bookingNoticeHours: 169 },
      { bookingWindowDays: 0 },
      { bookingWindowDays: 366 },
      { reschedulingHours: 337 },
      { reschedulingHours: 1.5 },
      { clientInstructions: 'a'.repeat(501) },
      { lateChangeRetentionPercent: -1 },
      { lateChangeRetentionPercent: 101 },
      { noShowRetentionPercent: 25.5 },
      { noShowRetentionPercent: null },
      { depositScope: 'unknown' },
      { depositPercent: 0 },
      { depositPercent: 101 },
      { depositPercent: 20.5 },
      { depositThresholdCents: 0 },
      { depositThresholdCents: 100000001 },
    ]) {
      const result = await call('onboarding-a', 'PUT', clinicA, 'onboarding', {
        version: 0,
        step: 'rules',
        payload: { ...payload, preferences: { ...payload.preferences, ...patch } },
      })
      expect(result.statusCode).toBe(400)
    }
    expect((await call('onboarding-a', 'GET', clinicA, 'onboarding')).json().draft.version).toBe(0)
  })

  it('rejects invalid service retention before saving or authorizing another clinic', async () => {
    for (const patch of [
      { lateChangeRetentionPercent: -1 },
      { noShowRetentionPercent: 101 },
      { lateChangeRetentionPercent: 2.5 },
      { depositRequired: 'yes' },
    ]) {
      const result = await call('onboarding-a', 'PUT', clinicA, 'onboarding', {
        version: 0,
        step: 'rules',
        payload: {
          ...payload,
          services: payload.services.map((service) => ({ ...service, ...patch })),
        },
      })
      expect(result.statusCode).toBe(400)
    }
    expect(
      (
        await call('onboarding-a', 'PUT', clinicB, 'onboarding', {
          version: 0,
          step: 'rules',
          payload,
        })
      ).statusCode,
    ).toBe(403)
    expect((await call('onboarding-a', 'GET', clinicA, 'onboarding')).json().draft.version).toBe(0)
  })

  it('isolates drafts, rejects stale writes, and completes once with real records', async () => {
    const initial = await call('onboarding-a', 'GET', clinicA, 'onboarding')
    expect(initial.statusCode).toBe(200)
    expect(initial.json().draft.step).toBe('contact')
    expect(initial.json().draft.payload.phone).toBe('')
    expect(initial.json().draft.payload.email).toBe('')
    expect(
      (
        await call('onboarding-a', 'PUT', clinicA, 'onboarding', {
          version: 0,
          step: 'contact',
          payload: { ...payload, ownerName: '', email: '', phone: '' },
        })
      ).statusCode,
    ).toBe(200)
    expect(
      (await call('onboarding-a', 'POST', clinicA, 'onboarding/complete', { version: 1 }))
        .statusCode,
    ).toBe(400)
    const savedContact = await call('onboarding-a', 'PUT', clinicA, 'onboarding', {
      version: 1,
      step: 'contact',
      payload: {
        ...payload,
        name: 'Clínica A',
        occupations: [],
        professionals: [],
      },
    })
    expect(savedContact.statusCode).toBe(200)
    expect(savedContact.json().draft.payload.phone).toBe('+5511999990001')
    expect((await call('onboarding-a', 'GET', clinicA, 'context')).json().clinic.theme).toBe(
      'violeta',
    )
    expect((await call('onboarding-b', 'GET', clinicA, 'onboarding')).statusCode).toBe(403)
    const outsideClinicHours = {
      ...payload,
      professionalSchedules: payload.professionalSchedules.map((schedule) => ({
        ...schedule,
        days: schedule.days.map((day) => (day.weekday === 1 ? { ...day, start: '08:00' } : day)),
      })),
    }
    expect(
      (
        await call('onboarding-a', 'PUT', clinicA, 'onboarding', {
          version: 2,
          step: 'review',
          payload: outsideClinicHours,
        })
      ).statusCode,
    ).toBe(200)
    const saved = await call('onboarding-a', 'PUT', clinicA, 'onboarding', {
      version: 3,
      step: 'review',
      payload,
    })
    expect(saved.statusCode).toBe(200)
    expect(saved.json().draft.version).toBe(4)
    expect(
      (
        await call('onboarding-a', 'PUT', clinicA, 'onboarding', {
          version: 0,
          step: 'review',
          payload,
        })
      ).statusCode,
    ).toBe(409)
    expect(
      (
        await call('onboarding-a', 'PUT', clinicA, 'onboarding', {
          version: 4,
          step: 'review',
          payload,
        })
      ).json().draft.version,
    ).toBe(5)
    expect(
      (await call('onboarding-a', 'POST', clinicA, 'onboarding/complete', { version: 4 }))
        .statusCode,
    ).toBe(409)
    const completed = await call('onboarding-a', 'POST', clinicA, 'onboarding/complete', {
      version: 5,
      publication: { address: true, contacts: false },
    })
    expect(completed.statusCode).toBe(200)
    expect(completed.json().replayed).toBe(false)
    expect(completed.json().clinic.shareCode).toMatch(/^(?!CU|KU|FU|SH)[A-Z]{2}-[0-9]{4}$/)
    // Activation derives a friendly slug from the clinic name (migration 0024).
    const publicSlug = 'clinica-a-final'
    expect(completed.json().publicSlug).toBe(publicSlug)
    const replay = await call('onboarding-a', 'POST', clinicA, 'onboarding/complete', {
      version: 4,
      publication: { address: false, contacts: true },
    })
    expect(replay.json().replayed).toBe(true)
    expect(replay.json().clinic.shareCode).toBe(completed.json().clinic.shareCode)
    expect(replay.json().publicSlug).toBe(publicSlug)
    const publicPage = await app.inject({ url: `/public/clinics/${publicSlug}` })
    expect(publicPage.statusCode).toBe(200)
    expect(publicPage.json().clinic).toMatchObject({
      name: payload.name,
      theme: 'violeta',
      heroCategory: 'estetica-facial',
      location: { line: 'Rua A' },
      whatsapp: null,
      instagram: null,
    })
    const settings = (await call('onboarding-a', 'GET', clinicA, 'settings')).json()
    expect(settings.bookingRules).toEqual({
      bookingNoticeHours: 4,
      bookingWindowDays: 90,
      cancellationHours: 12,
      specialCancellationHours: 24,
      reschedulingHours: null,
      clientInstructions: 'Chegue 10 minutos antes. 💜',
      lateChangeRetentionPercent: 0,
      noShowRetentionPercent: 0,
      serviceRetentionOverrides: [],
      depositScope: 'none',
      depositPercent: 20,
      depositThresholdCents: 30000,
      depositServiceIds: [],
    })
    expect((await call('onboarding-b', 'GET', clinicA, 'settings')).statusCode).toBe(403)
    expect((await call('onboarding-b', 'GET', clinicB, 'settings')).json().bookingRules).toBeNull()
    const overview = (await call('onboarding-a', 'GET', clinicA, 'overview')).json()
    expect(overview.occupations).toHaveLength(1)
    expect(overview.services).toHaveLength(2)
    expect(overview.professionals).toHaveLength(1)
    await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinicA])
    expect(
      (
        await db.query('SELECT clinic_id FROM luminix.booking_policies WHERE clinic_id = $1', [
          clinicB,
        ])
      ).rows,
    ).toHaveLength(0)
    const profile = (
      await db.query(
        'SELECT tax_id_kind, default_audience, home_service, team_mode FROM luminix.clinic_profiles WHERE clinic_id = $1',
        [clinicA],
      )
    ).rows
    expect(profile).toEqual([
      { tax_id_kind: 'cnpj', default_audience: 'all', home_service: false, team_mode: 'solo' },
    ])
    // The site created at the end of onboarding starts in the "links" format (0108).
    const showcase = (
      await db.query(
        "SELECT public_showcase->>'style' AS style, jsonb_array_length(public_showcase->'links') AS links FROM luminix.clinic_profiles WHERE clinic_id = $1",
        [clinicA],
      )
    ).rows[0]
    expect(showcase).toEqual({ style: 'links', links: 8 })
    expect(
      (
        await db.query(
          'SELECT address_number, district, address_note FROM luminix.locations WHERE clinic_id = $1',
          [clinicA],
        )
      ).rows,
    ).toEqual([{ address_number: '10', district: 'Sé', address_note: 'Sala 2' }])
    expect(
      (
        await db.query(
          'SELECT id, is_sensitive FROM luminix.services WHERE clinic_id = $1 ORDER BY id',
          [clinicA],
        )
      ).rows,
    ).toEqual([
      { id: serviceA, is_sensitive: false },
      { id: serviceB, is_sensitive: true },
    ])
    expect(
      (
        await db.query(
          'SELECT id, display_name, gender, commission_bps, membership_id IS NOT NULL AS has_login FROM luminix.professionals WHERE clinic_id = $1',
          [clinicA],
        )
      ).rows,
    ).toEqual([
      {
        id: professionalA,
        display_name: 'Ana Renomeada',
        gender: 'female',
        commission_bps: 1550,
        has_login: true,
      },
    ])
    const archived = (
      await db.query(
        `SELECT status, step, payload->>'name' AS name, payload->>'teamMode' AS team_mode
           FROM luminix.onboarding_drafts WHERE clinic_id = $1`,
        [clinicA],
      )
    ).rows
    expect(archived).toEqual([
      { status: 'completed', step: 'review', name: 'Clínica A final', team_mode: 'solo' },
    ])
    const mondaySchedule = (
      await db.query(
        `SELECT day_schedule->>'start' AS start, day_schedule->>'end' AS "end"
           FROM luminix.weekly_availability WHERE clinic_id = $1 AND weekday = 1`,
        [clinicA],
      )
    ).rows
    expect(mondaySchedule).toEqual([{ start: '09:00', end: '18:00' }])
    expect(
      (await db.query('SELECT * FROM luminix.business_hours WHERE clinic_id = $1', [clinicA])).rows,
    ).toHaveLength(5)
    const monday = (
      await db.query<{ periods: string | { start: string; end: string }[] }>(
        'SELECT periods FROM luminix.weekly_availability WHERE clinic_id = $1 AND weekday = 1',
        [clinicA],
      )
    ).rows[0]
    const periods = typeof monday.periods === 'string' ? JSON.parse(monday.periods) : monday.periods
    expect(periods).toEqual([
      { start: '09:00', end: '13:00' },
      { start: '14:00', end: '18:00' },
    ])
    expect(
      (await db.query('SELECT * FROM luminix.booking_policies WHERE clinic_id = $1', [clinicA]))
        .rows,
    ).toHaveLength(1)
    expect(
      (
        await db.query(
          'SELECT * FROM luminix.professional_weekly_availability WHERE clinic_id = $1',
          [clinicA],
        )
      ).rows,
    ).toHaveLength(7)
    const links = (
      await db.query(
        `SELECT s.name, ps.audience
         FROM luminix.professional_services ps
         JOIN luminix.services s ON s.clinic_id = ps.clinic_id AND s.id = ps.service_id
         WHERE ps.clinic_id = $1
         ORDER BY s.name`,
        [clinicA],
      )
    ).rows
    expect(links).toEqual([
      { name: 'Depilação com cera: íntima completa', audience: 'men' },
      { name: 'Limpeza facial premium', audience: null },
    ])
    await db.query("SELECT set_config('luminix.clinic_id', '', false)")
    const other = (await call('onboarding-b', 'GET', clinicB, 'overview')).json()
    expect(other.services).toHaveLength(0)
    expect(
      (
        await call('onboarding-a', 'PUT', clinicA, 'onboarding', {
          version: 4,
          step: 'review',
          payload,
        })
      ).statusCode,
    ).toBe(409)
  })
})

describe('space theme', () => {
  it('preserves the theme on completion', async () => {
    expect((await call('onboarding-a', 'GET', clinicA, 'context')).json().clinic.theme).toBe(
      'violeta',
    )
  })
  it('persists an allowed theme and exposes it through authorized context', async () => {
    const result = await call('onboarding-a', 'PUT', clinicA, 'theme', { theme: 'grafite' })
    expect(result.statusCode).toBe(200)
    const context = await call('onboarding-a', 'GET', clinicA, 'context')
    expect(context.json().clinic.theme).toBe('grafite')
  })
  it('rejects invalid themes and cross-clinic writes', async () => {
    expect(
      (await call('onboarding-a', 'PUT', clinicA, 'theme', { theme: 'other' })).statusCode,
    ).toBe(400)
    expect(
      (await call('onboarding-b', 'PUT', clinicA, 'theme', { theme: 'azul' })).statusCode,
    ).toBe(403)
    expect((await call('onboarding-a', 'GET', clinicA, 'context')).json().clinic.theme).toBe(
      'grafite',
    )
    expect((await call('onboarding-b', 'GET', clinicB, 'context')).json().clinic.theme).toBe('rosa')
  })
})

it('synchronizes settings with open drafts and rejects stale versions', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000)
  const saved = await call('onboarding-b', 'PUT', clinicB, 'onboarding', {
    version: 0,
    step: 'contact',
    payload,
  })
  expect(saved.statusCode).toBe(200)
  expect(
    (await call('onboarding-b', 'PUT', clinicB, 'theme', { theme: 'esmeralda' })).statusCode,
  ).toBe(200)
  const draft = (await call('onboarding-b', 'GET', clinicB, 'onboarding')).json().draft
  expect(draft.payload.clinic.theme).toBe('esmeralda')
  expect(draft.version).toBe(2)
  expect(
    (
      await call('onboarding-b', 'PUT', clinicB, 'onboarding', {
        version: 1,
        step: 'contact',
        payload,
      })
    ).statusCode,
  ).toBe(409)
  const oldClient = structuredClone(payload)
  Reflect.deleteProperty(oldClient.clinic, 'theme')
  expect(
    (
      await call('onboarding-b', 'PUT', clinicB, 'onboarding', {
        version: 2,
        step: 'contact',
        payload: oldClient,
      })
    ).statusCode,
  ).toBe(200)
  expect((await call('onboarding-b', 'GET', clinicB, 'context')).json().clinic.theme).toBe(
    'esmeralda',
  )
})

it('never blocks the setup on Stripe: a pending sign-up opens the space without payments in the app (ADR-056)', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 122_000)
  const uniquePayload = JSON.parse(
    JSON.stringify(payload)
      .replaceAll(serviceA, '44444444-4444-4444-8444-444444444444')
      .replaceAll(serviceB, '55555555-5555-4555-8555-555555555555')
      .replaceAll(professionalA, '66666666-6666-4666-8666-666666666666'),
  ) as typeof payload
  const inside = {
    ...uniquePayload,
    services: uniquePayload.services.map((service, index) => ({
      ...service,
      depositRequired: index === 0,
      lateChangeRetentionPercent: index === 0 ? 0 : null,
      noShowRetentionPercent: index === 1 ? 25 : null,
    })),
    uiFocus: 'payments',
    preferences: {
      ...payload.preferences,
      acceptInApp: true,
      depositScope: 'selected',
      depositPercent: 30,
      depositThresholdCents: 45000,
      lateChangeRetentionPercent: 25,
      noShowRetentionPercent: 50,
    },
  }
  let version = (await call('onboarding-b', 'GET', clinicB, 'onboarding')).json().draft.version
  const save = (step: string, value = inside) =>
    call('onboarding-b', 'PUT', clinicB, 'onboarding', { version, step, payload: value })
  expect((await save('payments')).statusCode).toBe(200)
  version++
  const resumed = (await call('onboarding-b', 'GET', clinicB, 'onboarding')).json().draft.payload
  expect(resumed.preferences.depositScope).toBe('selected')
  expect(resumed.preferences.depositPercent).toBe(30)
  expect(resumed.services[0].depositRequired).toBe(true)
  expect(resumed.services[1].depositRequired).toBe(false)
  expect(resumed.preferences.lateChangeRetentionPercent).toBe(25)
  expect(resumed.preferences.noShowRetentionPercent).toBe(50)
  expect(resumed.services[0].lateChangeRetentionPercent).toBe(0)
  expect(resumed.services[1].noShowRetentionPercent).toBe(25)
  // Steps save without asking Stripe anything, whatever the sign-up state.
  const beforeSteps = connectContext.mock.calls.length
  expect((await save('rules')).statusCode).toBe(200)
  version++
  expect(connectContext.mock.calls.length).toBe(beforeSteps)
  const before = connectContext.mock.calls.length
  expect(
    (
      await call('onboarding-a', 'PUT', clinicB, 'onboarding', {
        version,
        step: 'review',
        payload: inside,
      })
    ).statusCode,
  ).toBe(403)
  expect(
    (await call('onboarding-a', 'POST', clinicB, 'onboarding/complete', { version })).statusCode,
  ).toBe(403)
  expect(connectContext.mock.calls.length).toBe(before)
  expect(
    (
      await call('onboarding-b', 'POST', clinicB, 'payments/connect/session', {
        purpose: 'onboarding',
      })
    ).statusCode,
  ).toBe(200)
  const outside = { ...inside, preferences: { ...inside.preferences, acceptInApp: false } }
  expect((await save('review', outside)).statusCode).toBe(200)
  version++
  expect((await save('review')).statusCode).toBe(200)
  version++
  // Still filling the Stripe form: the space opens all the same, receiving outside the app.
  connectStatus.mockResolvedValueOnce({ ...readyStatus, requirementsDue: 1 })
  const completed = await call('onboarding-b', 'POST', clinicB, 'onboarding/complete', { version })
  expect(completed.statusCode).toBe(200)
  expect(completed.json().inAppWaitingStripe).toBe(true)
  const receipts = (await call('onboarding-b', 'GET', clinicB, 'booking-rules')).json()
  expect(receipts).toMatchObject({
    acceptInApp: false,
    onlineReady: false,
    packagePaymentMode: 'clinic_only',
  })
  const completedCalls = connectContext.mock.calls.length
  expect(
    (await call('onboarding-b', 'POST', clinicB, 'onboarding/complete', { version })).json()
      .replayed,
  ).toBe(true)
  expect(connectContext.mock.calls.length).toBe(completedCalls)
  const rules = (await call('onboarding-b', 'GET', clinicB, 'settings')).json().bookingRules
  expect(rules.depositScope).toBe('selected')
  expect(rules.depositPercent).toBe(30)
  expect(rules.depositThresholdCents).toBe(45000)
  expect(rules.depositServiceIds).toEqual([uniquePayload.services[0].id])
  expect(rules.lateChangeRetentionPercent).toBe(25)
  expect(rules.noShowRetentionPercent).toBe(50)
  expect(rules.serviceRetentionOverrides).toEqual([
    {
      serviceId: uniquePayload.services[1].id,
      name: uniquePayload.services[1].name,
      lateChangeRetentionPercent: null,
      noShowRetentionPercent: 25,
    },
    {
      serviceId: uniquePayload.services[0].id,
      name: uniquePayload.services[0].name,
      lateChangeRetentionPercent: 0,
      noShowRetentionPercent: null,
    },
  ])
  expect((await call('onboarding-a', 'GET', clinicB, 'settings')).statusCode).toBe(403)
  expect(
    (await call('onboarding-a', 'GET', clinicA, 'settings')).json().bookingRules
      .serviceRetentionOverrides,
  ).toEqual([])
})

it('keeps payments in the app for a sign-up Stripe is reviewing, and opens without them when Stripe is unreachable (ADR-056)', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 244_000)
  async function newClinic(uid: string, seed: string) {
    await db.exec('RESET ROLE')
    try {
      const identity = (
        await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', [uid])
      ).rows[0].identity_id
      return String(
        (
          await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1, $2)', [
            identity,
            `Clínica ${seed}`,
          ])
        ).rows[0].clinic_id,
      )
    } finally {
      await db.exec('SET ROLE luminix_api')
    }
  }
  async function finish(uid: string, clinic: string, seed: string) {
    const unique = JSON.parse(
      JSON.stringify(payload)
        .replaceAll(serviceA, `${seed}4444444-4444-4444-8444-444444444444`.slice(0, 36))
        .replaceAll(serviceB, `${seed}5555555-5555-4555-8555-555555555555`.slice(0, 36))
        .replaceAll(professionalA, `${seed}6666666-6666-4666-8666-666666666666`.slice(0, 36)),
    ) as typeof payload
    const value = { ...unique, preferences: { ...unique.preferences, acceptInApp: true } }
    let version = (await call(uid, 'GET', clinic, 'onboarding')).json().draft.version
    for (const step of ['payments', 'review']) {
      const saved = await call(uid, 'PUT', clinic, 'onboarding', { version, step, payload: value })
      expect(saved.statusCode).toBe(200)
      version++
    }
    vi.spyOn(connectProvider, 'create').mockResolvedValueOnce(`acct_onboarding${seed}`)
    expect(
      (await call(uid, 'POST', clinic, 'payments/connect/session', { purpose: 'onboarding' }))
        .statusCode,
    ).toBe(200)
    return call(uid, 'POST', clinic, 'onboarding/complete', { version })
  }

  const reviewing = await newClinic('onboarding-c', 'C')
  connectStatus.mockResolvedValueOnce({
    state: 'reviewing',
    chargesEnabled: false,
    payoutsEnabled: false,
    requirementsDue: 0,
    testMode: true,
  })
  const sent = await finish('onboarding-c', reviewing, 'c')
  expect(sent.statusCode).toBe(200)
  expect(sent.json().inAppWaitingStripe).toBe(false)
  expect((await call('onboarding-c', 'GET', reviewing, 'booking-rules')).json()).toMatchObject({
    acceptInApp: true,
    onlineReady: false,
  })

  const offline = await newClinic('onboarding-d', 'D')
  connectStatus.mockRejectedValueOnce(new Error('private Stripe secret'))
  const opened = await finish('onboarding-d', offline, 'd')
  expect(opened.statusCode).toBe(200)
  expect(JSON.stringify(opened.json())).not.toContain('private Stripe secret')
  expect(opened.json().inAppWaitingStripe).toBe(true)
  expect((await call('onboarding-d', 'GET', offline, 'booking-rules')).json()).toMatchObject({
    acceptInApp: false,
    packagePaymentMode: 'clinic_only',
  })
})

it('saves the travel fee and the home-only choice of the onboarding (0186, 0189)', async () => {
  await db.exec('RESET ROLE')
  let clinic: string
  try {
    const identity = (
      await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['onboarding-e'])
    ).rows[0].identity_id
    clinic = String(
      (
        await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1, $2)', [
          identity,
          'Clínica E',
        ])
      ).rows[0].clinic_id,
    )
  } finally {
    await db.exec('SET ROLE luminix_api')
  }
  const unique = JSON.parse(
    JSON.stringify(payload)
      .replaceAll(serviceA, 'e4444444-4444-4444-8444-444444444444')
      .replaceAll(serviceB, 'e5555555-5555-4555-8555-555555555555')
      .replaceAll(professionalA, 'e6666666-6666-4666-8666-666666666666'),
  ) as typeof payload
  const value = {
    ...unique,
    clinic: {
      ...unique.clinic,
      homeService: true,
      noPhysicalAddress: true,
      homeFeeCents: 1500,
      postalCode: '',
      addressLine: '',
      addressNumber: '',
      addressDistrict: '',
      addressNote: '',
    },
  }
  let version = (await call('onboarding-e', 'GET', clinic, 'onboarding')).json().draft.version
  for (const step of ['payments', 'review']) {
    const saved = await call('onboarding-e', 'PUT', clinic, 'onboarding', {
      version,
      step,
      payload: value,
    })
    expect(saved.statusCode).toBe(200)
    version++
  }
  expect(
    (await call('onboarding-e', 'POST', clinic, 'onboarding/complete', { version })).statusCode,
  ).toBe(200)
  await db.exec('RESET ROLE')
  try {
    const profile = (
      await connection.query(
        'SELECT home_service, home_only, home_fee_cents, home_days FROM luminix.clinic_profiles WHERE clinic_id = $1',
        [clinic],
      )
    ).rows[0]
    expect(profile).toMatchObject({ home_only: true, home_fee_cents: 1500 })
    expect(profile.home_days).toEqual([0, 1, 2, 3, 4, 5, 6])
    const services = (
      await connection.query('SELECT home_available FROM luminix.services WHERE clinic_id = $1', [
        clinic,
      ])
    ).rows
    expect(services.length).toBeGreaterThan(0)
    expect(services.every((row) => row.home_available === true)).toBe(true)
  } finally {
    await db.exec('SET ROLE luminix_api')
  }
})
