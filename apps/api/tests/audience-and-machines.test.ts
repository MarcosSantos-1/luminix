import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import {
  PixUnavailableError,
  type ConnectPaymentEvent,
  type OnlinePaymentsProvider,
} from '../src/modules/payments/online-checkout.js'
import type { ConnectProvider } from '../src/modules/payments/stripe-connect.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// Presente só para um sexo, e um aparelho atende uma pessoa por vez (0173, 0174).
let db: PGlite
let connection: SqlConnection
let clinic: string
let slug: string
let service: string
let sessions = 0
const pixWorks = true
const ready = true
const refundWorks = true
const refunds: string[] = []

const connect: ConnectProvider = {
  context: async () => ({
    platformAccountId: 'acct_platform1',
    livemode: false,
    publishableKey: 'pk_test_x',
  }),
  create: async () => 'acct_unused',
  status: async () => ({
    state: ready ? 'active' : 'pending',
    chargesEnabled: ready,
    payoutsEnabled: ready,
    requirementsDue: ready ? 0 : 2,
    testMode: true,
  }),
  session: async () => 'secret',
}

const cards = new Map<string, string[]>()
let customers = 0
const online: OnlinePaymentsProvider = {
  createCustomer: async () => `cus_test${++customers}`,
  listCards: async (_account, customer) =>
    (cards.get(customer) ?? []).map((id) => ({
      id,
      brand: 'visa',
      last4: '4242',
      expMonth: 12,
      expYear: 2030,
    })),
  removeCard: async (_account, customer, card) => {
    const list = cards.get(customer) ?? []
    cards.set(
      customer,
      list.filter((id) => id !== card),
    )
    return list.includes(card)
  },
  setupUrl: async ({ customer }) => {
    cards.set(customer, ['pm_saved1'])
    return `https://checkout.stripe.test/setup/${customer}`
  },
  createCheckout: async ({ method, account }) => {
    if (method === 'pix' && !pixWorks) throw new PixUnavailableError()
    sessions += 1
    return { id: `cs_test_${sessions}`, url: `https://checkout.stripe.test/${account}/${sessions}` }
  },
  openUrl: async (_account, session) => `https://checkout.stripe.test/again/${session}`,
  receiptUrl: async ({ session }) => `https://pay.stripe.test/receipts/${session}`,
  readEvent: (raw, signature) => {
    if (signature !== 'ok') throw new Error('bad signature')
    return JSON.parse(raw.toString('utf8')) as ConnectPaymentEvent
  },
  refund: async ({ paymentId, amount }) => {
    if (!refundWorks) throw new Error('stripe down')
    refunds.push(amount == null ? paymentId : `${paymentId}:${amount}`)
    return `re_${refunds.length}`
  },
}

async function call(
  user: string | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
) {
  const app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: { connect: async () => ({ ...connection, release: () => {} }) },
      verifyToken: async (token) => ({ uid: token }),
      connectProvider: connect,
      onlinePayments: online,
    },
  )
  try {
    return await app.inject({
      method,
      url,
      headers: {
        ...(user ? { authorization: `Bearer ${user}` } : {}),
        ...(user === null ? { 'stripe-signature': 'ok' } : {}),
      },
      ...(payload ? { payload } : {}),
    })
  } finally {
    await app.close()
  }
}

const sql = async (text: string, values: unknown[] = []) =>
  (await db.query<Record<string, unknown>>(text, values)).rows

async function asOwner<T>(work: () => Promise<T>) {
  await db.exec('RESET ROLE')
  try {
    return await work()
  } finally {
    await db.exec('SET ROLE luminix_api')
  }
}

beforeAll(async () => {
  db = new PGlite()
  connection = {
    async query(text, values) {
      if (values) return db.query(text, values)
      const results = await db.exec(text)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  const identity = (
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['dona-online'])
  ).rows[0].identity_id
  clinic = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        'Studio Online',
      ])
    ).rows[0].clinic_id,
  )
  slug = String(
    (
      await connection.query(
        "UPDATE luminix.clinics SET status = 'active' WHERE id = $1 RETURNING slug",
        [clinic],
      )
    ).rows[0].slug,
  )
  await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  await connection.query(
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone,
       public_enabled, anamnesis_level)
     VALUES ($1, 'Dona', 'dona@example.com', '+5511999999999', true, 1)`,
    [clinic],
  )
  for (let weekday = 1; weekday <= 5; weekday++)
    await connection.query(
      `INSERT INTO luminix.weekly_availability (clinic_id, weekday, is_available, periods)
       VALUES ($1, $2, true, '[{"start":"09:00","end":"13:00"}]')`,
      [clinic, weekday],
    )
  await connection.query(
    `INSERT INTO luminix.booking_policies (clinic_id, booking_notice_minutes, booking_window_days)
     VALUES ($1, 0, 60)`,
    [clinic],
  )
  await connection.query(
    `INSERT INTO luminix.payment_preferences (clinic_id, accept_in_app, provider)
     VALUES ($1, true, 'stripe_connect')`,
    [clinic],
  )
  await connection.query(
    `INSERT INTO luminix.stripe_connect_accounts
       (clinic_id, platform_account_id, livemode, account_id, connected_at)
     VALUES ($1, 'acct_platform1', false, 'acct_clinic1', now())`,
    [clinic],
  )
  service = String(
    (
      await connection.query(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
         VALUES ($1, 'Limpeza de pele', 18000, 60, 'instant') RETURNING id`,
        [clinic],
      )
    ).rows[0].id,
  )
  await db.exec('SET ROLE luminix_api')
  await call('ana-online', 'PUT', '/client/me', {
    name: 'Ana Online',
    email: 'ana@example.com',
    phone: '(11) 98888-7777',
  })
  await call('ana-online', 'PUT', '/client/me/anamnesis', {
    level: 1,
    answers: { sex: 'female', birthDate: '1992-04-10', allergies: 'no', cosmeticAllergy: 'no' },
    photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==',
    consent: true,
  })
  await call('ana-online', 'POST', '/client/spaces', { slug, shareAnamnesis: true })
})

afterAll(async () => {
  await db.close()
})

describe('gift audience and machine capacity', () => {
  it('refuses a women-only gift to a man and tells everyone before', async () => {
    const audience = async () =>
      asOwner(
        async () =>
          (await sql('SELECT luminix.gift_audience($1, NULL, $2) AS a', [clinic, service]))[0].a,
      )
    expect(await audience()).toBeNull()
    await asOwner(() =>
      sql("UPDATE luminix.services SET audience = 'women' WHERE id = $1", [service]),
    )
    expect(await audience()).toBe('women')

    await asOwner(() =>
      sql(
        `UPDATE luminix.booking_policies SET pix_key = 'dona@example.com', pix_key_type = 'email',
                gift_pix = true WHERE clinic_id = $1`,
        [clinic],
      ),
    )
    await asOwner(() =>
      sql('UPDATE luminix.payment_preferences SET accept_in_app = false WHERE clinic_id = $1', [
        clinic,
      ]),
    )
    const created = await call('ana-online', 'POST', `/client/spaces/${slug}/gifts`, {
      serviceId: service,
      recipientName: 'Bruno',
      paymentMethod: 'pix_direct',
    })
    expect(created.statusCode).toBe(201)
    const id = created.json().id
    expect(
      (await call('dona-online', 'POST', `/clinics/${clinic}/gifts/${id}/pix/confirm`, {}))
        .statusCode,
    ).toBe(200)
    const url = (await call('ana-online', 'GET', `/client/spaces/${slug}/gifts`)).json().gifts[0]
      .url
    const token = String(url).split('/presente/')[1]
    expect((await call(null, 'GET', `/client/gift-links/${token}`)).json().audience).toBe('women')

    await call('bruno', 'PUT', '/client/me', { name: 'Bruno', email: 'bruno@example.com' })
    const claim = () =>
      call('bruno', 'POST', `/client/gift-links/${token}/claim`, { shareAnamnesis: false })
    expect((await claim()).json().error).toBe('Client sex required')
    await asOwner(() =>
      sql(
        "UPDATE luminix.client_profiles SET anamnesis = $1 WHERE contact_email = 'bruno@example.com'",
        [JSON.stringify({ version: 2, level: 1, answers: { sex: 'male' } })],
      ),
    )
    const refused = await claim()
    expect(refused.statusCode).toBe(409)
    expect(refused.json().error).toBe('Service audience mismatch')
    const [row] = await asOwner(() =>
      sql('SELECT status, claimed_client_id FROM luminix.package_gifts WHERE id = $1', [id]),
    )
    expect(row).toEqual({ status: 'ready', claimed_client_id: null })
  }, 30_000)

  it('lets one machine treat one person at a time, whoever the professional is', async () => {
    const [machine] = await asOwner(() =>
      sql(
        `INSERT INTO luminix.resources (clinic_id, name, type, availability_mode)
         VALUES ($1, 'Laser', 'equipment', 'business_hours') RETURNING id`,
        [clinic],
      ),
    )
    await asOwner(() =>
      sql(
        'INSERT INTO luminix.service_resources (clinic_id, service_id, resource_id) VALUES ($1,$2,$3)',
        [clinic, service, machine.id],
      ),
    )
    const clients: unknown[] = []
    for (const name of ['Um', 'Dois', 'Tres'])
      clients.push(
        (
          await asOwner(() =>
            sql(
              'INSERT INTO luminix.clinic_clients (clinic_id, display_name) VALUES ($1,$2) RETURNING id',
              [clinic, name],
            ),
          )
        )[0].id,
      )
    const starts = Date.now() + 72 * 3_600_000
    const book = (client: unknown, offset = 0) =>
      asOwner(() =>
        sql(
          `INSERT INTO luminix.appointments (clinic_id, clinic_client_id, service_id, starts_at,
             ends_at, status, booking_source) VALUES ($1,$2,$3,$4,$5,'confirmed','manager')`,
          [
            clinic,
            client,
            service,
            new Date(starts + offset * 60_000),
            new Date(starts + (offset + 60) * 60_000),
          ],
        ),
      )
    await book(clients[0])
    await expect(book(clients[1], 30)).rejects.toThrow('Equipment busy')
    await book(clients[1], 60)
    await asOwner(() => sql('UPDATE luminix.resources SET units = 2 WHERE id = $1', [machine.id]))
    await book(clients[2], 30)
    await expect(book(clients[0], 30)).rejects.toThrow('Equipment busy')
  }, 30_000)
})
