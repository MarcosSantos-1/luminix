import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { parseAction, runAction } from '../src/modules/whatsapp/actions.js'
import { giftChecks, giftMissing } from '../src/modules/whatsapp/notices.js'
import {
  PixUnavailableError,
  type ConnectPaymentEvent,
  type OnlinePaymentsProvider,
} from '../src/modules/payments/online-checkout.js'
import type { ConnectProvider } from '../src/modules/payments/stripe-connect.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// ADR-049, sem Stripe: o presente é pago na chave Pix do espaço e a equipe confirma.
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

const gifts = () => call('ana-online', 'GET', `/client/spaces/${slug}/gifts`)

describe('presente por Pix direto', () => {
  const buy = () =>
    call('ana-online', 'POST', `/client/spaces/${slug}/gifts`, {
      serviceId: service,
      recipientName: 'Bia',
      paymentMethod: 'pix_direct',
    })
  const list = async () => (await gifts()).json().gifts
  const enable = () =>
    call('dona-online', 'PUT', `/clinics/${clinic}/settings/gift-pix`, { enabled: true })
  let gift: string

  it('is off until the space turns it on with a Pix key', async () => {
    expect((await buy()).statusCode).toBe(409)
    expect((await enable()).statusCode).not.toBe(200)
    await asOwner(() =>
      sql(
        `UPDATE luminix.booking_policies
            SET pix_key = 'dona@example.com', pix_key_type = 'email' WHERE clinic_id = $1`,
        [clinic],
      ),
    )
    expect((await enable()).statusCode).toBe(200)
  })

  it('is on by default with a deposit and a Pix key, unless she turns it off', async () => {
    const on = async () =>
      asOwner(async () => (await sql('SELECT luminix.gifts_enabled($1) AS ok', [clinic]))[0].ok)
    const set = (choice: boolean | null, scope: string) =>
      asOwner(() =>
        sql(
          'UPDATE luminix.booking_policies SET gift_pix = $2, deposit_scope = $3 WHERE clinic_id = $1',
          [clinic, choice, scope],
        ),
      )
    await set(null, 'none')
    expect(await on()).toBe(false)
    await set(null, 'all')
    expect(await on()).toBe(true)
    await set(false, 'all')
    expect(await on()).toBe(false)
    await set(true, 'none')
    expect(await on()).toBe(true)
  })

  it('shows the Pix code and keeps the link closed after "já paguei"', async () => {
    const created = await buy()
    expect(created.statusCode).toBe(201)
    expect(created.json()).toMatchObject({ amountCents: 18000, paymentUrl: null })
    gift = created.json().id
    let [first] = await list()
    expect(first).toMatchObject({ status: 'awaiting', url: null })
    expect(first.directPix.pix.code).toContain('br.gov.bcb.pix')
    expect(
      (await call('ana-online', 'POST', `/client/spaces/${slug}/gifts/${gift}/report`)).statusCode,
    ).toBe(200)
    ;[first] = await list()
    expect(first).toMatchObject({ status: 'awaiting', url: null })
    expect(first.directPix.reported).toBe(true)
    const [notice] = await asOwner(() =>
      sql(
        "SELECT title FROM luminix.push_outbox WHERE audience = 'staff' ORDER BY id DESC LIMIT 1",
      ),
    )
    expect(notice.title).toContain('Presente')
    // The panel's on-screen notice lists it.
    const pending = await call('dona-online', 'GET', `/clinics/${clinic}/pix-pending`)
    expect(pending.json()).toMatchObject({
      gifts: [{ id: gift, buyer: 'Ana Online', cents: 18000, reported: true }],
      deposits: [],
    })
  })

  it('warns the owner on WhatsApp and RECEBI releases the link once', async () => {
    const pool = { connect: async () => ({ ...connection, release: () => {} }) }
    const [{ identity_id: identity }] = await asOwner(() =>
      sql("SELECT identity_id FROM luminix.resolve_staff_identity('dona-online')"),
    )
    const official = { official: true, open: true, phones: [], send: async () => {} }
    const [notice] = await giftChecks(pool, official, clinic, String(identity))
    const code = gift.slice(0, 8)
    // Never the official template: the owner is reached from the support number.
    expect(notice.message).toMatchObject({ number: '5511999999999' })
    expect(notice.message).not.toHaveProperty('template')
    expect((notice.message as { text: string }).text).toContain(`RECEBI ${code}`)

    const answer = () =>
      runAction(pool, clinic, String(identity), '5511999999999', parseAction(`RECEBI ${code}`)!)
    expect((await answer())?.reply).toContain('link liberado')
    expect((await list())[0]).toMatchObject({ status: 'ready', directPix: null })
    expect((await list())[0].url).toMatch(/\/presente\//)
    expect(await answer()).toBeNull()
    const income = await asOwner(() =>
      sql(
        "SELECT amount_cents FROM luminix.finance_entries WHERE description LIKE 'Presente por Pix%'",
      ),
    )
    expect(income).toEqual([{ amount_cents: 18000 }])
    expect(await giftChecks(pool, official, clinic, String(identity))).toEqual([])
  })

  it('lets the panel refuse, confirm and cancel', async () => {
    const staff = (id: string, action: string) =>
      call('dona-online', 'POST', `/clinics/${clinic}/gifts/${id}/pix/${action}`, {})
    const id = (await buy()).json().id
    await call('ana-online', 'POST', `/client/spaces/${slug}/gifts/${id}/report`)
    expect((await staff(id, 'dispute')).statusCode).toBe(200)
    expect((await list())[0].directPix.disputed).toBe(true)
    // The buyer is told on WhatsApp too.
    const pool = { connect: async () => ({ ...connection, release: () => {} }) }
    const [{ identity_id: identity }] = await asOwner(() =>
      sql("SELECT identity_id FROM luminix.resolve_staff_identity('dona-online')"),
    )
    const channel = { official: false, open: true, phones: [], send: async () => {} }
    const missing = await giftMissing(pool, channel, clinic, String(identity))
    expect((missing[0]?.message as { text: string }).text).toContain('Presente não confirmado')
    expect((await staff(id, 'confirm')).statusCode).toBe(200)
    expect((await list())[0].status).toBe('ready')
    const other = (await buy()).json().id
    expect((await staff(other, 'cancel')).statusCode).toBe(200)
    expect((await list()).find((g: { id: string }) => g.id === other).status).toBe('expired')
    expect((await staff(other, 'confirm')).statusCode).not.toBe(200)
  })
})
