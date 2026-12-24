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

// ADR-040: the client pays the visit in the app, on the clinic's Connect account. The slot is
// held until paid; only signed Connect webhooks confirm the payment and create the income.
let db: PGlite
let connection: SqlConnection
let clinic: string
let slug: string
let service: string
let sessions = 0
let pixWorks = true
let ready = true
let refundWorks = true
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

const book = (paymentMethod: 'pix' | 'card' | 'local') =>
  call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
    serviceId: service,
    localStartsAt: `${nextWeekday()}T09:00`,
    paymentMethod,
  })

const hook = (event: Partial<ConnectPaymentEvent>) =>
  call(null, 'POST', '/payments/stripe/webhook', {
    type: 'checkout.session.completed',
    account: 'acct_clinic1',
    intent: 'pi_123',
    outcome: 'paid',
    ...event,
  })

const visit = async (id: string) =>
  (
    await asOwner(() =>
      sql(
        `SELECT a.status, a.online_payment_status, a.cancellation_origin,
                luminix.appointment_paid_cents(a.clinic_id, a.id) AS paid
           FROM luminix.appointments a WHERE a.clinic_id = $1 AND a.id = $2`,
        [clinic, id],
      ),
    )
  )[0]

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

describe('pagamento do atendimento pelo app', () => {
  it('the settings link is inactive while Stripe reviews, and other staff cannot read it', async () => {
    const url = `/clinics/${clinic}/payments/in-app`
    const owner = await call('dona-online', 'GET', url)
    expect(owner.statusCode).toBe(200)
    expect(owner.json()).toEqual({ active: false })
    expect(owner.headers['cache-control']).toBe('no-store')
    expect((await call('ana-online', 'GET', url)).statusCode).toBe(403)
  })

  it('holds the slot, opens checkout on the clinic account and confirms only by webhook', async () => {
    const booked = await book('card')
    expect(booked.statusCode).toBe(201)
    const body = booked.json()
    expect(body.payment).toMatchObject({ method: 'card', amountCents: 18000 })
    expect(body.payment.url).toContain('acct_clinic1')
    expect(await visit(body.id)).toMatchObject({
      status: 'scheduled',
      online_payment_status: 'awaiting',
      paid: 0,
    })

    // Coming back to an unfinished payment returns the open session.
    const again = await call(
      'ana-online',
      'POST',
      `/client/spaces/${slug}/appointments/${body.id}/payment`,
    )
    expect(again.json().url).toContain('cs_test_')

    const session = `cs_test_${sessions}`
    expect((await hook({ id: 'evt_paid_1', session })).statusCode).toBe(200)
    expect((await hook({ id: 'evt_paid_1', session })).statusCode).toBe(200)
    expect(await visit(body.id)).toMatchObject({
      status: 'confirmed',
      online_payment_status: 'paid',
      paid: 18000,
    })
    const [entry] = await asOwner(() =>
      sql(
        `SELECT method, amount_cents, description FROM luminix.finance_entries
          WHERE clinic_id = $1 AND appointment_id = $2 AND status = 'active'`,
        [clinic, body.id],
      ),
    )
    expect(entry).toMatchObject({ method: 'credit', amount_cents: 18000 })
    expect(String(entry.description)).toContain('Pago pelo app')

    // Canceling a paid visit within the deadline gives the full amount back (etapa 2).
    const cancel = await call(
      'ana-online',
      'POST',
      `/client/spaces/${slug}/appointments/${body.id}/cancel`,
    )
    expect(cancel.statusCode).toBe(200)
    expect(cancel.json()).toEqual({ ok: true, refunded: true })
    expect(await visit(body.id)).toMatchObject({
      status: 'canceled',
      online_payment_status: 'refunded',
      paid: 0,
    })
    const [entryAfter] = await asOwner(() =>
      sql(
        `SELECT status FROM luminix.finance_entries WHERE clinic_id = $1 AND appointment_id = $2`,
        [clinic, body.id],
      ),
    )
    expect(entryAfter.status).toBe('void')
  })

  it('frees the slot when the time runs out; money after that is flagged, not counted', async () => {
    const booked = (await book('pix')).json()
    const session = `cs_test_${sessions}`
    await asOwner(() =>
      sql(
        "UPDATE luminix.appointments SET online_payment_due_at = now() - interval '1 minute' WHERE id = $1",
        [booked.id],
      ),
    )
    await call('ana-online', 'GET', `/client/spaces/${slug}/appointments`)
    expect(await visit(booked.id)).toMatchObject({
      status: 'canceled',
      online_payment_status: 'expired',
      cancellation_origin: 'payment_expired',
    })
    await hook({ id: 'evt_late_1', session, type: 'checkout.session.async_payment_succeeded' })
    const [row] = await asOwner(() =>
      sql('SELECT status FROM luminix.online_payments WHERE session_id = $1', [session]),
    )
    expect(row.status).toBe('paid_late')
    expect((await visit(booked.id)).paid).toBe(0)
    // Late money goes back on its own.
    const [late] = await asOwner(() =>
      sql(
        'SELECT refund_status, refund_reason FROM luminix.online_payments WHERE session_id = $1',
        [session],
      ),
    )
    expect(late).toMatchObject({ refund_status: 'refunded', refund_reason: 'paid_late' })
  })

  it('an expired session releases the hold right away', async () => {
    const booked = (await book('card')).json()
    await hook({
      id: 'evt_expired_1',
      session: `cs_test_${sessions}`,
      type: 'checkout.session.expired',
      outcome: 'expired',
    })
    expect(await visit(booked.id)).toMatchObject({
      status: 'canceled',
      online_payment_status: 'expired',
    })
  })

  it('refuses a webhook from another account and keeps the visit untouched', async () => {
    const booked = (await book('card')).json()
    const res = await hook({
      id: 'evt_other_1',
      session: `cs_test_${sessions}`,
      account: 'acct_other9',
    })
    expect(res.statusCode).toBe(200)
    expect(await visit(booked.id)).toMatchObject({ online_payment_status: 'awaiting', paid: 0 })
  })

  it('Pix not enabled on the account frees the slot and asks for another method', async () => {
    pixWorks = false
    const before = sessions
    const res = await book('pix')
    pixWorks = true
    expect(res.statusCode).toBe(409)
    expect(res.json().error).toBe('Pix unavailable')
    expect(sessions).toBe(before)
    const [held] = await asOwner(() =>
      sql(
        `SELECT count(*)::int AS total FROM luminix.appointments
          WHERE clinic_id = $1 AND online_payment_status = 'awaiting'
            AND status_note = 'Pagamento pelo app não aberto'`,
        [clinic],
      ),
    )
    expect(held.total).toBe(0)
  })

  it('saved cards: add on Stripe, list and remove only her own', async () => {
    const url = `/client/spaces/${slug}/cards`
    expect((await call('ana-online', 'GET', url)).json()).toEqual({ available: true, cards: [] })
    const setup = await call('ana-online', 'POST', url)
    expect(setup.json().url).toContain('https://checkout.stripe.test/setup/cus_test')
    expect((await call('ana-online', 'GET', url)).json().cards).toEqual([
      expect.objectContaining({ id: 'pm_saved1', last4: '4242' }),
    ])
    expect((await call('ana-online', 'DELETE', `${url}/pm_other`)).statusCode).toBe(404)
    expect((await call('ana-online', 'DELETE', `${url}/pm_saved1`)).statusCode).toBe(200)
    expect((await call('ana-online', 'GET', url)).json().cards).toEqual([])
    expect((await call('estranha', 'GET', url)).statusCode).not.toBe(200)
  })

  it('a space whose Stripe account is not ready never holds a slot', async () => {
    ready = false
    const res = await book('card')
    ready = true
    expect(res.statusCode).toBe(409)
    expect(res.json().error).toBe('Payment unavailable')
    // Paying at the space keeps working.
    expect((await book('local')).statusCode).toBe(201)
  })

  it('the space canceling a paid visit refunds it after the response', async () => {
    const booked = (await book('card')).json()
    await hook({ id: 'evt_paid_staff', session: `cs_test_${sessions}` })
    const res = await call(
      'dona-online',
      'PUT',
      `/clinics/${clinic}/appointments/${booked.id}/status`,
      {
        status: 'canceled',
        note: 'Profissional doente',
      },
    )
    expect(res.statusCode).toBe(200)
    // The sweep runs after the reply; give it a moment.
    for (
      let tries = 0;
      tries < 20 && (await visit(booked.id)).online_payment_status !== 'refunded';
      tries++
    )
      await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await visit(booked.id)).toMatchObject({
      status: 'canceled',
      online_payment_status: 'refunded',
    })
  })

  it('a completed visit cannot be refunded; only a failed automatic refund is retried', async () => {
    const refund = (id: string) =>
      call('dona-online', 'POST', `/clinics/${clinic}/appointments/${id}/refund`)
    const setStatus = (id: string, status: string) =>
      call('dona-online', 'PUT', `/clinics/${clinic}/appointments/${id}/status`, {
        status,
        ...(status === 'canceled' ? { note: 'Imprevisto no espaço' } : {}),
      })
    const done = (await book('card')).json()
    await hook({ id: 'evt_paid_done', session: `cs_test_${sessions}` })
    await setStatus(done.id, 'completed')
    expect((await refund(done.id)).statusCode).toBe(409)

    const booked = (await book('card')).json()
    await hook({ id: 'evt_paid_retry', session: `cs_test_${sessions}` })
    refundWorks = false
    await setStatus(booked.id, 'canceled')
    const status = async () =>
      (
        await asOwner(() =>
          sql(
            'SELECT refund_status FROM luminix.online_payments WHERE clinic_id = $1 AND appointment_id = $2',
            [clinic, booked.id],
          ),
        )
      )[0]?.refund_status
    for (let tries = 0; tries < 20 && (await status()) !== 'failed'; tries++)
      await new Promise((resolve) => setTimeout(resolve, 25))
    expect(await status()).toBe('failed')
    // The team is warned in the panel (push) and on Início while the money is stuck.
    const [warning] = await asOwner(() =>
      sql(
        "SELECT title, body FROM luminix.push_outbox WHERE audience = 'staff' AND title LIKE '%Estorno%' ORDER BY id DESC LIMIT 1",
      ),
    )
    expect(warning?.title).toContain('Estorno não concluído')
    expect(String(warning?.body)).toContain('Tentar de novo')
    const home = (await call('dona-online', 'GET', `/clinics/${clinic}/dashboard`)).json()
    expect(home.failedRefunds).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: booked.id })]),
    )
    refundWorks = true
    expect((await refund(booked.id)).statusCode).toBe(200)
    expect(await visit(booked.id)).toMatchObject({
      status: 'canceled',
      online_payment_status: 'refunded',
      paid: 0,
    })
    // Nothing left to refund.
    expect((await refund(booked.id)).statusCode).toBe(409)
  })

  it('refunds a no-show in full when the space keeps nothing', async () => {
    const booked = await book('card')
    expect(booked.statusCode).toBe(201)
    const { id } = booked.json()
    expect(
      (await hook({ id: 'evt_no_show_paid', session: `cs_test_${sessions}` })).statusCode,
    ).toBe(200)
    const status = await call(
      'dona-online',
      'PUT',
      `/clinics/${clinic}/appointments/${id}/status`,
      {
        status: 'no_show',
        note: 'Cliente não compareceu',
      },
    )
    expect(status.statusCode).toBe(200)
    for (
      let tries = 0;
      tries < 20 && (await visit(id)).online_payment_status !== 'refunded';
      tries++
    )
      await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await visit(id)).toMatchObject({
      status: 'no_show',
      online_payment_status: 'refunded',
      paid: 0,
    })
  })

  it('a service with a deposit can be paid in part in the app; the rest stays open (ADR-042)', async () => {
    const special = await asOwner(async () => {
      await sql('UPDATE luminix.stripe_connect_accounts SET ready = true WHERE clinic_id = $1', [
        clinic,
      ])
      const [row] = await sql(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
         VALUES ($1, 'Progressiva', 40000, 60, 'instant') RETURNING id`,
        [clinic],
      )
      return String(row.id)
    })
    const paymentStatus = await call('dona-online', 'GET', `/clinics/${clinic}/payments/in-app`)
    expect(paymentStatus.json()).toEqual({ active: true })
    const rulesUrl = `/clinics/${clinic}/booking-rules`
    const config = (await call('dona-online', 'GET', rulesUrl)).json()
    expect(config).toMatchObject({ acceptInApp: true, onlineReady: true })
    const updated = await call('dona-online', 'PUT', rulesUrl, {
      ...config.rules,
      depositScope: 'selected',
      depositPercent: 37,
      cancellationHours: 24,
      // Canceling inside the window still returns everything, even when a late cancel would keep the deposit.
      lateChangeRetentionPercent: 100,
      noShowRetentionPercent: 100,
      pix: config.pix,
      services: [service, special].map((id) => ({
        id,
        depositRequired: id === special,
        lateChangeRetentionPercent: null,
        noShowRetentionPercent: null,
      })),
    })
    expect(updated.statusCode).toBe(200)
    const day = nextWeekday()
    const offer = await call(
      'ana-online',
      'GET',
      `/client/spaces/${slug}/availability?serviceId=${special}&date=${day}`,
    )
    expect(offer.json().deposit).toMatchObject({
      percent: 37,
      cents: null,
      online: true,
      pix: false,
    })
    // No Pix key: paying at the space without a deposit is refused.
    const local = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: special,
      localStartsAt: `${day}T09:00`,
      paymentMethod: 'local',
    })
    expect(local.statusCode).toBe(409)
    const booked = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: special,
      localStartsAt: `${day}T09:00`,
      paymentMethod: 'pix',
      payAmount: 'deposit',
    })
    expect(booked.statusCode).toBe(201)
    expect(booked.json().payment).toMatchObject({ kind: 'deposit', amountCents: 14800 })
    const id = booked.json().id
    await hook({ id: 'evt_deposit_1', session: `cs_test_${sessions}` })
    expect(await visit(id)).toMatchObject({
      status: 'confirmed',
      online_payment_status: 'paid',
      paid: 14800,
    })
    const [row] = await asOwner(() =>
      sql(
        `SELECT a.deposit_status, a.deposit_cents, e.description FROM luminix.appointments a
           JOIN luminix.finance_entries e ON e.clinic_id = a.clinic_id AND e.appointment_id = a.id
          WHERE a.clinic_id = $1 AND a.id = $2`,
        [clinic, id],
      ),
    )
    expect(row).toMatchObject({ deposit_status: 'confirmed', deposit_cents: 14800 })
    expect(String(row.description)).toContain('Sinal pelo app')
    const list = (await call('ana-online', 'GET', `/client/spaces/${slug}/appointments`)).json()
    expect(list.policy.deposit).toMatchObject({ percent: 37, serviceIds: [special] })
    expect(list.appointments.find((item: { id: string }) => item.id === id)).toMatchObject({
      paidCents: 14800,
      onlinePayment: { status: 'paid', kind: 'deposit', amountCents: 14800 },
    })
    const receipt = await call(
      'ana-online',
      'GET',
      `/client/spaces/${slug}/appointments/${id}/receipt`,
    )
    expect(receipt.json().url).toContain('receipts/cs_test_')
    const preview = await call(
      'ana-online',
      'GET',
      `/client/spaces/${slug}/appointments/${id}/cancel`,
    )
    // The deadline the cancel dialog shows (ecdaf29): when the full refund stops.
    expect(preview.json()).toEqual({
      late: false,
      paidCents: 14800,
      refundCents: 14800,
      package: false,
      closed: false,
      deadlineAt: expect.any(String),
      noticeMinutes: expect.any(Number),
    })
    const canceled = await call(
      'ana-online',
      'POST',
      `/client/spaces/${slug}/appointments/${id}/cancel`,
    )
    expect(canceled.statusCode).toBe(200)
    expect(canceled.json()).toEqual({ ok: true, refunded: true })
    expect(await visit(id)).toMatchObject({
      status: 'canceled',
      online_payment_status: 'refunded',
      paid: 0,
    })
    // A service without a deposit cannot be paid "only the deposit".
    const wrong = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: service,
      localStartsAt: `${nextWeekday()}T10:00`,
      paymentMethod: 'card',
      payAmount: 'deposit',
    })
    expect(wrong.statusCode).toBe(400)
    // "A partir de": only the deposit (on the starting price) goes through the app.
    await asOwner(() =>
      sql(`UPDATE luminix.services SET price_type = 'from' WHERE id = $1`, [special]),
    )
    const from = (payAmount: 'full' | 'deposit') =>
      call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
        serviceId: special,
        localStartsAt: `${day}T11:00`,
        paymentMethod: 'pix',
        payAmount,
      })
    expect((await from('full')).statusCode).toBe(400)
    const partial = await from('deposit')
    expect(partial.json()).not.toHaveProperty('error')
    expect(partial.statusCode).toBe(201)
    expect(partial.json().payment).toMatchObject({ kind: 'deposit', amountCents: 14800 })
  })

  it('keeps only the service deposit after a late cancel or a no-show', async () => {
    const priced = await asOwner(async () => {
      const [row] = await sql(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
         VALUES ($1, 'Coloração', 20000, 60, 'instant') RETURNING id`,
        [clinic],
      )
      return String(row.id)
    })
    const rulesUrl = `/clinics/${clinic}/booking-rules`
    const config = (await call('dona-online', 'GET', rulesUrl)).json()
    const saved = await call('dona-online', 'PUT', rulesUrl, {
      ...config.rules,
      depositScope: 'selected',
      depositPercent: 20,
      cancellationHours: 24,
      lateChangeRetentionPercent: 100,
      noShowRetentionPercent: 100,
      pix: config.pix,
      services: config.services.map(
        (item: {
          id: string
          depositRequired?: boolean
          depositMode?: string
          depositPercent?: number | null
          depositCents?: number | null
        }) => ({
          id: item.id,
          depositRequired: item.id === priced || item.depositRequired === true,
          depositMode: item.id === priced ? 'fixed' : (item.depositMode ?? 'inherit'),
          depositPercent: item.id === priced ? null : (item.depositPercent ?? null),
          depositCents: item.id === priced ? 5000 : (item.depositCents ?? null),
          lateChangeRetentionPercent: null,
          noShowRetentionPercent: null,
        }),
      ),
    })
    expect(saved.statusCode).toBe(200)
    const day = nextWeekday()
    const offer = await call(
      'ana-online',
      'GET',
      `/client/spaces/${slug}/availability?serviceId=${priced}&date=${day}`,
    )
    expect(offer.json().deposit).toMatchObject({ percent: null, cents: 5000, online: true })
    const full = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: priced,
      localStartsAt: `${day}T09:00`,
      paymentMethod: 'card',
    })
    expect(full.statusCode).toBe(201)
    expect(full.json().payment.amountCents).toBe(20000)
    await hook({ id: 'evt_keep_full', session: `cs_test_${sessions}` })
    const fullId = full.json().id
    await asOwner(() =>
      sql(
        `UPDATE luminix.appointments
            SET starts_at = now() + interval '1 hour', ends_at = now() + interval '2 hours'
          WHERE clinic_id = $1 AND id = $2`,
        [clinic, fullId],
      ),
    )
    const before = refunds.length
    expect(
      (
        await call('dona-online', 'PUT', `/clinics/${clinic}/appointments/${fullId}/status`, {
          status: 'canceled',
          note: 'Em cima da hora',
          byClient: true,
        })
      ).statusCode,
    ).toBe(200)
    for (
      let tries = 0;
      tries < 20 && (await visit(fullId)).online_payment_status !== 'partially_refunded';
      tries++
    )
      await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await visit(fullId)).toMatchObject({
      status: 'canceled',
      online_payment_status: 'partially_refunded',
      paid: 5000,
    })
    expect(refunds.slice(before).some((item) => item.endsWith(':15000'))).toBe(true)

    // The space's own late cancel returns everything: it was not the client's choice.
    const own = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: priced,
      localStartsAt: `${nextWeekday()}T11:00`,
      paymentMethod: 'card',
    })
    expect(own.statusCode).toBe(201)
    await hook({ id: 'evt_space_late', session: `cs_test_${sessions}` })
    const ownId = own.json().id
    await asOwner(() =>
      sql(
        `UPDATE luminix.appointments
            SET starts_at = now() + interval '3 hours', ends_at = now() + interval '4 hours'
          WHERE clinic_id = $1 AND id = $2`,
        [clinic, ownId],
      ),
    )
    await call('dona-online', 'PUT', `/clinics/${clinic}/appointments/${ownId}/status`, {
      status: 'canceled',
      note: 'Imprevisto do espaço',
    })
    for (
      let tries = 0;
      tries < 20 && (await visit(ownId)).online_payment_status !== 'refunded';
      tries++
    )
      await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await visit(ownId)).toMatchObject({ online_payment_status: 'refunded', paid: 0 })

    const missedDay = nextWeekday()
    const missed = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: priced,
      localStartsAt: `${missedDay}T10:00`,
      paymentMethod: 'pix',
      payAmount: 'deposit',
    })
    expect(missed.statusCode).toBe(201)
    expect(missed.json().payment).toMatchObject({ kind: 'deposit', amountCents: 5000 })
    await hook({ id: 'evt_keep_deposit', session: `cs_test_${sessions}` })
    const missedId = missed.json().id
    // The panel warns what a no-show would move before confirming it.
    const agenda = await call(
      'dona-online',
      'GET',
      `/clinics/${clinic}/agenda?from=${missedDay}T00:00:00.000Z&to=${missedDay}T23:59:59.999Z`,
    )
    expect(agenda.statusCode).toBe(200)
    expect(
      agenda.json().appointments.find((row: { id: string }) => row.id === missedId),
    ).toMatchObject({ online_no_show: { refundCents: 0, keptCents: 5000 } })
    expect(
      (
        await call('dona-online', 'PUT', `/clinics/${clinic}/appointments/${missedId}/status`, {
          status: 'no_show',
        })
      ).statusCode,
    ).toBe(200)
    const held = async () =>
      (
        await asOwner(() =>
          sql(
            `SELECT refund_status FROM luminix.online_payments
              WHERE clinic_id = $1 AND appointment_id = $2`,
            [clinic, missedId],
          ),
        )
      )[0]
    for (let tries = 0; tries < 20 && (await held()).refund_status !== 'retained'; tries++)
      await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await held()).toMatchObject({ refund_status: 'retained' })
    expect(await visit(missedId)).toMatchObject({
      status: 'no_show',
      online_payment_status: 'paid',
      paid: 5000,
    })
    const refund = await call(
      'dona-online',
      'POST',
      `/clinics/${clinic}/appointments/${missedId}/refund`,
      {},
    )
    // The retained deposit stays: the team cannot refund it from the panel.
    expect(refund.statusCode).toBe(409)
    expect(await visit(missedId)).toMatchObject({ online_payment_status: 'paid', paid: 5000 })
  })

  it('the client canceling a visit paid in the app: full refund in time, deposit kept late, and the team is told', async () => {
    const [priced] = await asOwner(() =>
      sql("SELECT id FROM luminix.services WHERE clinic_id = $1 AND name = 'Coloração'", [clinic]),
    )
    const book = async (hour: string) => {
      const created = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
        serviceId: String(priced.id),
        localStartsAt: `${nextWeekday()}T${hour}`,
        paymentMethod: 'card',
      })
      expect(created.json()).toMatchObject({ id: expect.any(String) })
      await hook({ id: `evt_client_cancel_${hour}`, session: `cs_test_${sessions}` })
      return String(created.json().id)
    }
    const startsIn = (id: string, interval: string) =>
      asOwner(() =>
        sql(
          `UPDATE luminix.appointments SET starts_at = now() + $3::interval,
             ends_at = now() + $3::interval + interval '1 hour' WHERE clinic_id = $1 AND id = $2`,
          [clinic, id, interval],
        ),
      )
    const staffPush = async () =>
      String(
        (
          await asOwner(() =>
            sql(
              "SELECT body FROM luminix.push_outbox WHERE audience = 'staff' AND title LIKE '%cancelado%' ORDER BY id DESC LIMIT 1",
            ),
          )
        )[0]?.body,
      )
    const cancel = (id: string) =>
      call('ana-online', 'POST', `/client/spaces/${slug}/appointments/${id}/cancel`)
    const preview = async (id: string) =>
      (await call('ana-online', 'GET', `/client/spaces/${slug}/appointments/${id}/cancel`)).json()

    // In time (deadline 24h): everything is refunded by Stripe.
    const early = await book('12:00')
    await startsIn(early, '5 days')
    expect(await preview(early)).toMatchObject({
      late: false,
      paidCents: 20000,
      refundCents: 20000,
    })
    const before = refunds.length
    const earlyDone = await cancel(early)
    expect(earlyDone.statusCode).toBe(200)
    expect(earlyDone.json()).toMatchObject({ ok: true, refunded: true })
    expect(refunds.slice(before).some((item) => item.endsWith(':20000'))).toBe(true)
    expect(await visit(early)).toMatchObject({
      status: 'canceled',
      online_payment_status: 'refunded',
    })
    expect(await staffPush()).toContain('voltam para a cliente pelo estorno automático da Stripe')

    // Late (3 hours before; the rule keeps the deposit of R$ 50): the rest goes back.
    const late = await book('11:00')
    await startsIn(late, '3 hours')
    expect(await preview(late)).toMatchObject({ late: true, paidCents: 20000, refundCents: 15000 })
    const lateBefore = refunds.length
    expect((await cancel(late)).json()).toMatchObject({ ok: true, refunded: true })
    expect(refunds.slice(lateBefore).some((item) => item.endsWith(':15000'))).toBe(true)
    expect(await visit(late)).toMatchObject({
      status: 'canceled',
      online_payment_status: 'partially_refunded',
      paid: 5000,
    })
    const body = await staffPush()
    expect(body).toContain('voltam R$ 150,00 e R$ 50,00 ficam com o espaço')
  })

  it('lists the packages the space sells, with the price one by one', async () => {
    await asOwner(async () => {
      const [pkg] = await sql(
        `INSERT INTO luminix.service_packages (clinic_id, service_id, name, sessions, price_cents, validity_days)
         VALUES ($1, $2, '4 limpezas', 4, 60000, 120) RETURNING id`,
        [clinic, service],
      )
      await sql(
        `INSERT INTO luminix.service_package_items (clinic_id, package_id, service_id, sessions)
         VALUES ($1, $2, $3, 4)`,
        [clinic, pkg.id, service],
      )
    })
    const listed = await call('ana-online', 'GET', `/client/spaces/${slug}/packages`)
    expect(listed.statusCode).toBe(200)
    expect(listed.json().packages).toEqual([
      expect.objectContaining({
        name: '4 limpezas',
        kind: 'sessions',
        sessions: 4,
        priceCents: 60000,
        validityDays: 120,
        singleCents: 72000,
        items: [{ serviceId: service, name: 'Limpeza de pele', sessions: 4 }],
      }),
    ])
    expect((await call('estranha', 'GET', `/client/spaces/${slug}/packages`)).statusCode).not.toBe(
      200,
    )
  })

  it('the client confirms a visit the space booked; the agenda reads it (ADR-043)', async () => {
    const id = await asOwner(async () => {
      const [client] = await sql(
        'SELECT id FROM luminix.clinic_clients WHERE clinic_id = $1 LIMIT 1',
        [clinic],
      )
      const day = nextWeekday()
      const [row] = await sql(
        `INSERT INTO luminix.appointments (clinic_id, clinic_client_id, service_id, starts_at, ends_at,
           status, booking_source, price_cents)
         VALUES ($1, $2, $3, ($4 || 'T15:00:00Z')::timestamptz, ($4 || 'T16:00:00Z')::timestamptz,
           'scheduled', 'manager', 18000) RETURNING id`,
        [clinic, client.id, service, day],
      )
      return String(row.id)
    })
    const before = (await call('ana-online', 'GET', `/client/spaces/${slug}/appointments`)).json()
    expect(
      before.appointments.find((item: { id: string }) => item.id === id).presenceConfirmed,
    ).toBe(false)
    const confirmed = await call(
      'ana-online',
      'POST',
      `/client/spaces/${slug}/appointments/${id}/confirm`,
    )
    expect(confirmed.statusCode).toBe(200)
    expect(await visit(id)).toMatchObject({ status: 'confirmed' })
    const after = (await call('ana-online', 'GET', `/client/spaces/${slug}/appointments`)).json()
    expect(
      after.appointments.find((item: { id: string }) => item.id === id).presenceConfirmed,
    ).toBe(true)
  })

  it('books a package: at the space by default, in the app when the space allows (ADR-044)', async () => {
    const pkg = await asOwner(async () => {
      const [row] = await sql(
        `INSERT INTO luminix.service_packages (clinic_id, service_id, name, sessions, price_cents, validity_days)
         VALUES ($1, $2, '3 limpezas', 3, 45000, 90) RETURNING id`,
        [clinic, service],
      )
      await sql(
        `INSERT INTO luminix.service_package_items (clinic_id, package_id, service_id, sessions)
         VALUES ($1, $2, $3, 3)`,
        [clinic, row.id, service],
      )
      return String(row.id)
    })
    const listed = (await call('ana-online', 'GET', `/client/spaces/${slug}/packages`)).json()
    expect(listed.payment).toEqual({ clinic: true, app: false, giftPix: false, gifts: false })
    // Clinic only: paying in the app is refused, booking to pay there works.
    const refused = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: service,
      localStartsAt: `${nextWeekday()}T10:00`,
      paymentMethod: 'pix',
      packageId: pkg,
    })
    expect(refused.statusCode).toBe(409)
    const atSpace = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: service,
      localStartsAt: `${nextWeekday()}T10:00`,
      paymentMethod: 'local',
      packageId: pkg,
    })
    expect(atSpace.statusCode).toBe(201)
    const [requested] = await asOwner(() =>
      sql('SELECT requested_package_id FROM luminix.appointments WHERE id = $1', [
        atSpace.json().id,
      ]),
    )
    expect(String(requested.requested_package_id)).toBe(pkg)

    await asOwner(() =>
      sql(
        "UPDATE luminix.payment_preferences SET package_payment_mode = 'both' WHERE clinic_id = $1",
        [clinic],
      ),
    )
    const paid = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: service,
      localStartsAt: `${nextWeekday()}T10:00`,
      paymentMethod: 'card',
      packageId: pkg,
    })
    expect(paid.statusCode).toBe(201)
    expect(paid.json().payment).toMatchObject({ kind: 'package', amountCents: 45000 })
    const id = paid.json().id
    await hook({ id: 'evt_package_1', session: `cs_test_${sessions}` })
    const [owned] = await asOwner(() =>
      sql(
        `SELECT a.client_package_id, a.price_cents, cp.sessions_total, cp.price_cents AS package_price,
                luminix.client_package_paid(a.clinic_id, cp.id) AS package_paid
           FROM luminix.appointments a
           JOIN luminix.client_packages cp ON cp.clinic_id = a.clinic_id AND cp.id = a.client_package_id
          WHERE a.clinic_id = $1 AND a.id = $2`,
        [clinic, id],
      ),
    )
    expect(owned).toMatchObject({
      price_cents: 0,
      sessions_total: 3,
      package_price: 45000,
      package_paid: 45000,
    })
    // Canceling the first visit keeps the package: nothing is refunded.
    const cancel = await call(
      'ana-online',
      'POST',
      `/client/spaces/${slug}/appointments/${id}/cancel`,
    )
    expect(cancel.json()).toMatchObject({ ok: true, refunded: false })
  })
  it('a combo longer than any period pauses over the break and ends after it', async () => {
    const date = nextWeekday()
    const combo = await asOwner(async () => {
      // That day the space works 09:00–12:00 and 13:00–18:00; the combo takes 5h of work.
      await sql(
        `INSERT INTO luminix.schedule_overrides (clinic_id, local_date, is_available, periods)
         VALUES ($1, $2, true, '[{"start":"09:00","end":"12:00"},{"start":"13:00","end":"18:00"}]')`,
        [clinic, date],
      )
      const [other] = await sql(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
         VALUES ($1, 'Massagem', 20000, 120, 'instant') RETURNING id`,
        [clinic],
      )
      const [row] = await sql(
        `INSERT INTO luminix.service_packages
           (clinic_id, service_id, name, sessions, price_cents, kind, duration_minutes)
         VALUES ($1, $2, 'Dia de spa', 1, 60000, 'combo', 300) RETURNING id`,
        [clinic, service],
      )
      await sql(
        `INSERT INTO luminix.service_package_items (clinic_id, package_id, service_id, sessions, position)
         VALUES ($1, $2, $3, 1, 0), ($1, $2, $4, 1, 1)`,
        [clinic, row.id, service, other.id],
      )
      return String(row.id)
    })
    const free = (
      await call(
        'ana-online',
        'GET',
        `/client/spaces/${slug}/availability?serviceId=${service}&date=${date}&packageId=${combo}`,
      )
    ).json()
    const agenda = Object.keys(free.slots)[0]
    // Morning starts pause at lunch; 13:00 fits 13:00–18:00 in one go.
    expect(free.slots[agenda]).toContain('09:00')
    expect(free.ends[agenda]['09:00']).toBe('15:00')
    expect(free.slots[agenda]).toContain('13:00')
    expect(free.ends[agenda]['13:00']).toBeUndefined()
    expect(free.slots[agenda]).not.toContain('13:30')
    const booked = await call('ana-online', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: service,
      localStartsAt: `${date}T09:00`,
      paymentMethod: 'local',
      packageId: combo,
    })
    expect(booked.statusCode).toBe(201)
    const [row] = await asOwner(() =>
      sql(
        `SELECT to_char(starts_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') AS starts,
                to_char(ends_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') AS ends
           FROM luminix.appointments WHERE id = $1`,
        [booked.json().id],
      ),
    )
    expect(row).toEqual({ starts: '09:00', ends: '15:00' })
    // The client's agenda shows the combo, with its own work time.
    const listed = (await call('ana-online', 'GET', `/client/spaces/${slug}/appointments`))
      .json()
      .appointments.find((item: { id: string }) => item.id === booked.json().id)
    expect(listed.package).toEqual({ name: 'Dia de spa', kind: 'combo', workMinutes: 300 })
  })
})
