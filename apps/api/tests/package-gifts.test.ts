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

// ADR-049: a client buys a package as a gift, pays in the app and sends a link; whoever opens
// it signs in and takes the package, already paid. Only signed webhooks make a gift ready.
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

const used = new Set<string>()
/** A different weekday for every booking (two weekend days must not land on one Monday). */
function nextWeekday() {
  for (let offset = 2; ; offset++) {
    const date = new Date(Date.now() + offset * 86_400_000)
    const key = date.toISOString().slice(0, 10)
    if ([0, 6].includes(date.getUTCDay()) || used.has(key)) continue
    used.add(key)
    return key
  }
}

const hook = (event: Partial<ConnectPaymentEvent>) =>
  call(null, 'POST', '/payments/stripe/webhook', {
    type: 'checkout.session.completed',
    account: 'acct_clinic1',
    intent: 'pi_123',
    outcome: 'paid',
    ...event,
  })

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

let pkg: string
let lastCheckout: Record<string, unknown> = {}
online.createCheckout = async (input) => {
  lastCheckout = input as unknown as Record<string, unknown>
  sessions += 1
  return {
    id: `cs_test_${sessions}`,
    url: `https://checkout.stripe.test/${input.account}/${sessions}`,
  }
}

const gifts = () => call('ana-online', 'GET', `/client/spaces/${slug}/gifts`)
const tokenOf = (url: string) => url.split('/presente/')[1]

async function newProfile(user: string, name: string) {
  await call(user, 'PUT', '/client/me', {
    name,
    email: `${user}@example.com`,
    phone: '(11) 97777-6666',
  })
  await call(user, 'PUT', '/client/me/anamnesis', {
    level: 1,
    answers: { sex: 'female', birthDate: '1995-02-02', allergies: 'no', cosmeticAllergy: 'no' },
    photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==',
    consent: true,
  })
}

async function buyGift(name = 'Bia') {
  const created = await call('ana-online', 'POST', `/client/spaces/${slug}/gifts`, {
    packageId: pkg,
    recipientName: name,
    message: 'Feliz aniversário!',
    paymentMethod: 'pix',
  })
  expect(created.statusCode).toBe(201)
  const session = `cs_test_${sessions}`
  return { ...(created.json() as { id: string; paymentUrl: string; amountCents: number }), session }
}

describe('presente de pacote', () => {
  beforeAll(async () => {
    await asOwner(async () => {
      const [row] = await sql(
        `INSERT INTO luminix.service_packages (clinic_id, service_id, name, sessions, price_cents, validity_days)
         VALUES ($1, $2, '3 limpezas', 3, 45000, 120) RETURNING id`,
        [clinic, service],
      )
      pkg = String(row.id)
      await sql(
        `INSERT INTO luminix.service_package_items (clinic_id, package_id, service_id, sessions)
         VALUES ($1, $2, $3, 3)`,
        [clinic, pkg, service],
      )
    })
  })

  it('needs the space to sell packages in the app', async () => {
    const refused = await call('ana-online', 'POST', `/client/spaces/${slug}/gifts`, {
      packageId: pkg,
      recipientName: 'Bia',
      paymentMethod: 'card',
    })
    expect(refused.statusCode).toBe(409)
    expect(refused.json().error).toBe('Gift unavailable')
    await asOwner(() =>
      sql(
        "UPDATE luminix.payment_preferences SET package_payment_mode = 'both' WHERE clinic_id = $1",
        [clinic],
      ),
    )
    await asOwner(() =>
      sql('UPDATE luminix.stripe_connect_accounts SET ready = true WHERE clinic_id = $1', [clinic]),
    )
  })

  it('charges the catalog price on the space account; only the webhook makes the link work', async () => {
    const gift = await buyGift()
    expect(gift.amountCents).toBe(45000)
    expect(gift.paymentUrl).toContain('acct_clinic1')
    expect(lastCheckout).toMatchObject({ giftId: gift.id, amountCents: 45000, method: 'pix' })
    expect(lastCheckout.appointmentId).toBeUndefined()
    expect(String(lastCheckout.returnUrl)).toMatch(/\/cliente\/presentes$/)

    let listed = (await gifts()).json().gifts
    expect(listed[0]).toMatchObject({ id: gift.id, status: 'awaiting', url: null })

    expect((await hook({ id: 'evt_gift_1', session: gift.session })).statusCode).toBe(200)
    expect((await hook({ id: 'evt_gift_1', session: gift.session })).statusCode).toBe(200)
    listed = (await gifts()).json().gifts
    expect(listed[0]).toMatchObject({
      status: 'ready',
      recipientName: 'Bia',
      packageName: '3 limpezas',
    })
    expect(listed[0].url).toMatch(/\/presente\/[A-Za-z0-9_-]{43}$/)

    const [entry] = await asOwner(() =>
      sql(
        `SELECT amount_cents, description, category, method FROM luminix.finance_entries
          WHERE clinic_id = $1 AND description LIKE 'Presente%'`,
        [clinic],
      ),
    )
    expect(entry).toMatchObject({ amount_cents: 45000, category: 'Pacotes', method: 'pix' })
    expect(String(entry.description)).toContain('Ana Online para Bia')
  })

  it('shows the gift publicly and lets another person take it after signing in', async () => {
    const [ready] = (await gifts()).json().gifts
    const token = tokenOf(ready.url)
    const preview = await call('', 'GET', `/client/gift-links/${token}`)
    expect(preview.statusCode).toBe(200)
    expect(preview.json()).toMatchObject({
      state: 'ready',
      recipientName: 'Bia',
      buyerName: 'Ana',
      message: 'Feliz aniversário!',
      package: { name: '3 limpezas', sessions: 3 },
      clinic: { name: 'Studio Online', slug },
    })
    expect((await gifts()).json().gifts[0].openedAt).toBeNull()
    await call('', 'GET', `/client/gift-links/${token}?open=1`)
    expect((await gifts()).json().gifts[0].openedAt).not.toBeNull()

    // The buyer cannot take her own gift through the link.
    const own = await call('ana-online', 'POST', `/client/gift-links/${token}/claim`, {
      shareAnamnesis: true,
    })
    expect(own.json().error).toBe('Own gift')

    await newProfile('bia-gift', 'Bia Presenteada')
    const claimed = await call('bia-gift', 'POST', `/client/gift-links/${token}/claim`, {
      shareAnamnesis: true,
    })
    expect(claimed.statusCode).toBe(200)
    expect(claimed.json()).toMatchObject({ ok: true, slug })

    const mine = (await call('bia-gift', 'GET', `/client/spaces/${slug}/my-packages`)).json()
    expect(mine.packages).toEqual([
      expect.objectContaining({
        name: '3 limpezas',
        sessionsLeft: 3,
        giftFrom: 'Ana',
        items: [{ serviceId: service, name: 'Limpeza de pele', left: 3 }],
      }),
    ])
    const [owned] = await asOwner(() =>
      sql(
        `SELECT cp.price_cents, luminix.client_package_paid(cp.clinic_id, cp.id) AS paid, cp.gift_id
           FROM luminix.client_packages cp WHERE cp.id = $1`,
        [mine.packages[0].id],
      ),
    )
    expect(owned).toMatchObject({ price_cents: 45000, paid: 45000 })
    expect(String(owned.gift_id)).toBe(ready.id)

    // Used once: the link now says so, and nobody else can take it.
    expect((await call('', 'GET', `/client/gift-links/${token}`)).json().state).toBe('claimed')
    await newProfile('carla-gift', 'Carla')
    const again = await call('carla-gift', 'POST', `/client/gift-links/${token}/claim`, {
      shareAnamnesis: false,
    })
    expect(again.statusCode).toBe(409)
    expect((await gifts()).json().gifts[0]).toMatchObject({ status: 'claimed', url: null })
    const pushes = await asOwner(() =>
      sql("SELECT title FROM luminix.push_outbox WHERE url = '/cliente/presentes' ORDER BY id"),
    )
    expect(pushes.map((row) => row.title)).toEqual([
      'Pagamento do presente confirmado',
      'Seu presente foi resgatado',
    ])
  })

  it('books a session from her own package without charging it', async () => {
    const mine = (await call('bia-gift', 'GET', `/client/spaces/${slug}/my-packages`)).json()
    const booked = await call('bia-gift', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: service,
      localStartsAt: `${nextWeekday()}T10:00`,
      paymentMethod: 'local',
      ownedPackageId: mine.packages[0].id,
    })
    expect(booked.statusCode).toBe(201)
    const [row] = await asOwner(() =>
      sql('SELECT price_cents, client_package_id FROM luminix.appointments WHERE id = $1', [
        booked.json().id,
      ]),
    )
    expect(row.price_cents).toBe(0)
    expect(String(row.client_package_id)).toBe(mine.packages[0].id)
    const after = (await call('bia-gift', 'GET', `/client/spaces/${slug}/my-packages`)).json()
    expect(after.packages[0].sessionsLeft).toBe(2)

    // The buyer sees it was booked, and hears about it.
    const followed = (await gifts())
      .json()
      .gifts.find((item: { recipientName: string }) => item.recipientName === 'Bia')
    expect(followed.usage).toMatchObject({ sessionsTotal: 3, sessionsBooked: 1, sessionsDone: 0 })
    expect(followed.usage.nextVisit).not.toBeNull()
    const [booked_push] = await asOwner(() =>
      sql("SELECT body FROM luminix.push_outbox WHERE title = 'Seu presente foi agendado'"),
    )
    expect(String(booked_push.body)).toContain('Bia marcou 3 limpezas')

    // Canceling gives the session back to the gift.
    const canceled = await call(
      'bia-gift',
      'POST',
      `/client/spaces/${slug}/appointments/${booked.json().id}/cancel`,
    )
    expect(canceled.statusCode).toBe(200)
    expect(
      (await call('bia-gift', 'GET', `/client/spaces/${slug}/my-packages`)).json().packages[0]
        .sessionsLeft,
    ).toBe(3)
    expect(
      (await gifts())
        .json()
        .gifts.find((item: { recipientName: string }) => item.recipientName === 'Bia').usage,
    ).toMatchObject({ sessionsBooked: 0, nextVisit: null })

    // Not someone else's package, and never paid in the app.
    const stranger = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: service,
      localStartsAt: `${nextWeekday()}T10:00`,
      paymentMethod: 'local',
      ownedPackageId: mine.packages[0].id,
    })
    expect(stranger.statusCode).toBe(409)
    const paying = await call('bia-gift', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: service,
      localStartsAt: `${nextWeekday()}T10:00`,
      paymentMethod: 'card',
      ownedPackageId: mine.packages[0].id,
    })
    expect(paying.statusCode).toBe(400)
  })

  it('renews the link and lets the buyer keep a gift nobody took', async () => {
    const gift = await buyGift('Duda')
    await hook({ id: 'evt_gift_2', session: gift.session })
    const first = (await gifts()).json().gifts[0]
    const renewed = await call('ana-online', 'POST', `/client/spaces/${slug}/gifts/${gift.id}/link`)
    expect(renewed.statusCode).toBe(200)
    expect(renewed.json().url).not.toBe(first.url)
    expect((await call('', 'GET', `/client/gift-links/${tokenOf(first.url)}`)).statusCode).toBe(404)

    const kept = await call('ana-online', 'POST', `/client/spaces/${slug}/gifts/${gift.id}/keep`)
    expect(kept.statusCode).toBe(200)
    expect((await gifts()).json().gifts[0].status).toBe('kept')
    const mine = (await call('ana-online', 'GET', `/client/spaces/${slug}/my-packages`)).json()
    expect(mine.packages.some((item: { giftFrom: string | null }) => item.giftFrom === null)).toBe(
      true,
    )
    expect(
      (await call('ana-online', 'POST', `/client/spaces/${slug}/gifts/${gift.id}/keep`)).statusCode,
    ).toBe(409)
  })

  it('closes a gift whose payment expired and ignores unknown links', async () => {
    const gift = await buyGift('Eva')
    await hook({ id: 'evt_gift_3', session: gift.session, outcome: 'expired' })
    expect((await gifts()).json().gifts[0].status).toBe('expired')
    expect((await call('', 'GET', `/client/gift-links/${'x'.repeat(43)}`)).statusCode).toBe(404)
  })

  it('other people cannot see or act on the gifts of a buyer', async () => {
    const [gift] = (await gifts()).json().gifts
    expect(
      (await call('carla-gift', 'POST', `/client/spaces/${slug}/gifts/${gift.id}/keep`)).statusCode,
    ).toBe(404)
    await call('carla-gift', 'POST', '/client/spaces', { slug, shareAnamnesis: false })
    const res = await call('carla-gift', 'POST', `/client/spaces/${slug}/gifts/${gift.id}/keep`)
    expect(res.statusCode).toBe(409)
    const list = (await call('carla-gift', 'GET', `/client/spaces/${slug}/gifts`)).json()
    expect(list.gifts).toEqual([])
  })

  it('gives a single service: priced as today, booked as one paid session', async () => {
    const created = await call('ana-online', 'POST', `/client/spaces/${slug}/gifts`, {
      serviceId: service,
      recipientName: 'Lara',
      paymentMethod: 'card',
      returnTo: 'app',
    })
    expect(created.statusCode).toBe(201)
    expect(created.json().amountCents).toBe(18000)
    expect(String(lastCheckout.returnUrl)).toMatch(/\/app-retorno\/presentes$/)
    expect(lastCheckout).toMatchObject({
      amountCents: 18000,
      description: 'Presente · Limpeza de pele',
    })
    await hook({ id: 'evt_gift_service', session: `cs_test_${sessions}` })
    const [gift] = (await gifts()).json().gifts
    expect(gift).toMatchObject({ status: 'ready', packageName: 'Limpeza de pele' })
    const token = tokenOf(gift.url)
    expect((await call('', 'GET', `/client/gift-links/${token}`)).json().package).toMatchObject({
      name: 'Limpeza de pele',
      kind: 'service',
      sessions: 1,
      validityMonths: 6,
    })

    await newProfile('lara-gift', 'Lara')
    expect(
      (
        await call('lara-gift', 'POST', `/client/gift-links/${token}/claim`, {
          shareAnamnesis: true,
        })
      ).statusCode,
    ).toBe(200)
    const mine = (await call('lara-gift', 'GET', `/client/spaces/${slug}/my-packages`)).json()
    expect(mine.packages).toEqual([
      expect.objectContaining({ name: 'Limpeza de pele', sessionsLeft: 1, giftFrom: 'Ana' }),
    ])
    // A single treatment given as a gift is valid for 6 months after it is taken.
    const until = new Date(`${mine.packages[0].expiresOn}T12:00:00Z`).getTime()
    expect((until - Date.now()) / 86_400_000).toBeGreaterThan(178)
    expect((until - Date.now()) / 86_400_000).toBeLessThan(186)
    const booked = await call('lara-gift', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: service,
      localStartsAt: `${nextWeekday()}T11:00`,
      paymentMethod: 'local',
      ownedPackageId: mine.packages[0].id,
    })
    expect(booked.statusCode).toBe(201)
    expect(
      (await call('lara-gift', 'GET', `/client/spaces/${slug}/my-packages`)).json().packages,
    ).toEqual([])

    // Both or neither: refused.
    const both = await call('ana-online', 'POST', `/client/spaces/${slug}/gifts`, {
      serviceId: service,
      packageId: pkg,
      recipientName: 'X',
      paymentMethod: 'pix',
    })
    expect(both.statusCode).toBe(400)
  })
})

describe('convite da ficha para o app (ADR-050)', () => {
  it('the person who opens the link takes the record the space created', async () => {
    const created = await call('dona-online', 'POST', `/clinics/${clinic}/clients`, {
      name: 'Rita Convidada',
      phone: '+5511966665555',
    })
    expect(created.statusCode).toBe(201)
    const record = String(created.json().client.id)

    const invite = await call('dona-online', 'POST', `/clinics/${clinic}/clients/${record}/invite`)
    expect(invite.statusCode).toBe(200)
    const url = String(invite.json().url)
    expect(url).toMatch(/\/convite\/[A-Za-z0-9_-]{43}$/)
    // Sending again gives the same link; other clients cannot ask for it.
    expect(
      (await call('dona-online', 'POST', `/clinics/${clinic}/clients/${record}/invite`)).json().url,
    ).toBe(url)
    expect(
      (await call('ana-online', 'POST', `/clinics/${clinic}/clients/${record}/invite`)).statusCode,
    ).toBe(403)

    const token = url.split('/convite/')[1]
    const view = await call('', 'GET', `/client/invites/${token}?open=1`)
    expect(view.json()).toMatchObject({
      state: 'open',
      firstName: 'Rita',
      clinic: { name: 'Studio Online', slug },
    })

    // Already a client of this space with another record: refused, nothing changes.
    expect(
      (
        await call('ana-online', 'POST', `/client/invites/${token}/accept`, {
          shareAnamnesis: true,
        })
      ).json().error,
    ).toBe('Already client')

    await newProfile('rita-app', 'Rita')
    const accepted = await call('rita-app', 'POST', `/client/invites/${token}/accept`, {
      shareAnamnesis: true,
    })
    expect(accepted.statusCode).toBe(200)
    expect(accepted.json()).toEqual({ ok: true, slug })
    const [row] = await asOwner(() =>
      sql(
        `SELECT client_profile_id IS NOT NULL AS linked, anamnesis_shared, display_name,
                (SELECT count(*)::int FROM luminix.clinic_clients x
                  WHERE x.clinic_id = c.clinic_id AND x.client_profile_id = c.client_profile_id) AS records
           FROM luminix.clinic_clients c WHERE c.id = $1`,
        [record],
      ),
    )
    expect(row).toMatchObject({
      linked: true,
      anamnesis_shared: true,
      display_name: 'Rita Convidada',
      records: 1,
    })
    expect((await call('', 'GET', `/client/invites/${token}`)).json().state).toBe('accepted')
    // Opening it again as her is harmless; the space now sees a linked record.
    expect(
      (await call('rita-app', 'POST', `/client/invites/${token}/accept`, { shareAnamnesis: true }))
        .statusCode,
    ).toBe(200)
    expect(
      (await call('dona-online', 'POST', `/clinics/${clinic}/clients/${record}/invite`)).json()
        .error,
    ).toBe('Already linked')
    expect((await call('rita-app', 'GET', `/client/spaces/${slug}/my-packages`)).statusCode).toBe(
      200,
    )
  })
})
