import { PGlite } from '@electric-sql/pglite'
import Stripe from 'stripe'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { createStripeBillingProvider } from '../src/modules/billing/provider.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// ADR-039, ciclo inteiro: teste grátis, cobrança, atraso, bloqueio e encerramento. Os webhooks
// passam pelo provedor REAL (assinatura e mapeamento da Stripe), assinados com um segredo local;
// nada vai à rede.
const secret = 'whsec_teste_local'
const stripe = new Stripe('sk_test_local')
const postponed: (Date | null)[] = []
const real = createStripeBillingProvider({
  STRIPE_SECRET_KEY: 'sk_test_local',
  STRIPE_BILLING_PRICE_MONTHLY: 'price_mensal',
  STRIPE_BILLING_PRICE_ANNUAL: 'price_anual',
  STRIPE_BILLING_WEBHOOK_SECRET: secret,
})!
const provider = {
  ...real,
  createCustomer: async ({ clinicId }: { clinicId: string }) => `cus_${clinicId.slice(0, 8)}`,
  createCheckout: async (input: { firstChargeAt: Date | null }) => {
    postponed.push(input.firstChargeAt)
    return 'https://checkout.stripe.test/ok'
  },
  createPortal: async () => 'https://billing.stripe.test/portal',
}

let db: PGlite
let connection: SqlConnection
let clinic: string
const invited: string[] = []
let sequence = 0

const sql = async (text: string, values: unknown[] = []) => {
  await db.exec('RESET ROLE')
  try {
    return (await db.query<Record<string, unknown>>(text, values)).rows
  } finally {
    await db.exec('SET ROLE luminix_api')
  }
}

async function call(
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  payload?: object | string,
  headers: Record<string, string> = {},
  user = 'dona-ciclo',
) {
  const app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: { connect: async () => ({ ...connection, release: () => {} }) },
      verifyToken: async (token) => ({ uid: token }),
      billingProvider: provider,
      staffDirectory: {
        ensureAccount: async (email: string) => {
          invited.push(email)
          return { uid: `uid-${email}`, created: true }
        },
      } as never,
    },
  )
  try {
    return await app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${user}`, ...headers },
      ...(payload ? { payload } : {}),
    })
  } finally {
    await app.close()
  }
}

/** Sends a signed event exactly as Stripe would. */
function webhook(type: string, object: object, id = `evt_${++sequence}`) {
  const payload = JSON.stringify({ id, object: 'event', type, data: { object } })
  return call('POST', '/billing/stripe/webhook', payload, {
    'content-type': 'application/json',
    'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload, secret }),
  })
}

const days = (count: number) => Math.floor(Date.now() / 1000) + count * 86_400

function subscription(status: string, periodEnd: number, extra: Record<string, unknown> = {}) {
  return {
    id: 'sub_a',
    customer: `cus_${clinic.slice(0, 8)}`,
    status,
    cancel_at_period_end: false,
    metadata: { luminix_clinic_id: clinic, luminix_plan: 'monthly' },
    items: { data: [{ current_period_end: periodEnd }] },
    ...extra,
  }
}

function pix(paymentStatus: 'paid' | 'unpaid', plan: 'monthly' | 'annual' = 'monthly') {
  return {
    mode: 'payment',
    payment_status: paymentStatus,
    customer: `cus_${clinic.slice(0, 8)}`,
    client_reference_id: clinic,
    metadata: { luminix_clinic_id: clinic, luminix_plan: plan },
  }
}

/** A paid subscription invoice, in the shape Stripe sends. */
function invoice(periodEnd: number, subscriptionId = 'sub_a') {
  return {
    customer: `cus_${clinic.slice(0, 8)}`,
    parent: {
      subscription_details: {
        subscription: subscriptionId,
        metadata: { luminix_clinic_id: clinic, luminix_plan: 'monthly' },
      },
    },
    lines: { data: [{ period: { end: periodEnd } }] },
  }
}

const access = async () =>
  (await call('GET', `/clinics/${clinic}/billing`)).json().access as Record<string, unknown>

const daysUntil = (iso: unknown) => (Date.parse(String(iso)) - Date.now()) / 86_400_000

/** Trial end and paid date relative to now, as SQL intervals. */
async function setDates(trial: string, paid: string | null = null, courtesy: string | null = null) {
  await sql(
    `UPDATE luminix.clinic_subscriptions
        SET trial_ends_at = now() + $2::interval, paid_until = now() + $3::interval,
            complimentary_until = now() + $4::interval
      WHERE clinic_id = $1`,
    [clinic, trial, paid, courtesy],
  )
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
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['dona-ciclo'])
  ).rows[0].identity_id
  clinic = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        'Studio Ciclo',
      ])
    ).rows[0].clinic_id,
  )
  await connection.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
  await db.exec('SET ROLE luminix_api')
})

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await sql('DELETE FROM luminix.billing_events')
  await sql(
    `UPDATE luminix.clinic_subscriptions
        SET plan = NULL, payment_method = NULL, trial_ends_at = NULL, paid_until = NULL,
            complimentary_until = NULL, card_status = NULL, cancel_at_period_end = false,
            stripe_customer_id = NULL, stripe_subscription_id = NULL
      WHERE clinic_id = $1`,
    [clinic],
  )
})

describe('teste grátis', () => {
  it('são 12 dias contados da conclusão do cadastro, sem cartão', async () => {
    await sql(
      `INSERT INTO luminix.onboarding_drafts
         (clinic_id, created_by_membership_id, status, completed_at)
       SELECT clinic_id, id, 'completed', now() - interval '5 days'
         FROM luminix.clinic_memberships WHERE clinic_id = $1 LIMIT 1
       ON CONFLICT (clinic_id) DO UPDATE
         SET status = 'completed', completed_at = excluded.completed_at`,
      [clinic],
    )
    const state = await access()
    expect(state).toMatchObject({ state: 'trial', hasCustomer: false, paymentMethod: null })
    expect(daysUntil(state.trialEndsAt)).toBeGreaterThan(6.9)
    expect(daysUntil(state.trialEndsAt)).toBeLessThanOrEqual(7)
  })

  it.each([
    ['1 minute', 'trial'],
    ['-1 minute', 'grace'],
    ['-6 days -23 hours', 'grace'],
    ['-7 days -1 minute', 'read_only'],
  ])('teste vencendo em %s → %s', async (trial, expected) => {
    await setDates(trial)
    expect((await access()).state).toBe(expected)
  })

  it('cortesia libera mesmo com o teste vencido', async () => {
    await setDates('-30 days', null, '10 days')
    expect(await access()).toMatchObject({ state: 'active', complimentary: true })
  })
})

describe('Pix', () => {
  it('só libera depois de pago ("completed" sem pagamento não conta)', async () => {
    await setDates('-8 days')
    expect((await webhook('checkout.session.completed', pix('unpaid'))).statusCode).toBe(200)
    expect((await access()).state).toBe('read_only')
    await webhook('checkout.session.async_payment_succeeded', pix('paid'))
    expect(await access()).toMatchObject({ state: 'active', paymentMethod: 'pix' })
  })

  it('o anual soma 1 ano e um segundo mensal soma em cima', async () => {
    await webhook('checkout.session.async_payment_succeeded', pix('paid', 'annual'))
    expect(daysUntil((await access()).paidUntil)).toBeGreaterThan(364)
    await webhook('checkout.session.async_payment_succeeded', pix('paid', 'monthly'))
    expect(daysUntil((await access()).paidUntil)).toBeGreaterThan(392)
  })

  it.each([
    ['teste grátis', '10 days', null],
    ['cortesia', '-30 days', '10 days'],
  ])('pago durante %s, o mês começa quando ela acabar', async (_, trial, courtesy) => {
    await setDates(trial, null, courtesy)
    await webhook('checkout.session.async_payment_succeeded', pix('paid'))
    const [row] = await sql(
      'SELECT paid_until FROM luminix.clinic_subscriptions WHERE clinic_id = $1',
      [clinic],
    )
    const until = daysUntil(row!.paid_until)
    expect(until).toBeGreaterThan(37)
    expect(until).toBeLessThan(42)
  })

  it('vencido o Pix: 7 dias de atraso e depois só leitura', async () => {
    await setDates('-60 days', '-2 days')
    expect((await access()).state).toBe('grace')
    await setDates('-60 days', '-8 days')
    expect((await access()).state).toBe('read_only')
  })
})

describe('cartão', () => {
  it('fatura paga libera até o fim do período, em qualquer ordem de chegada', async () => {
    await setDates('-8 days')
    await webhook('invoice.paid', invoice(days(30)))
    await webhook('customer.subscription.created', subscription('active', days(30)))
    const state = await access()
    expect(state).toMatchObject({ state: 'active', paymentMethod: 'card', plan: 'monthly' })
    expect(state.cardStatus).toBe('active')
    expect(daysUntil(state.paidUntil)).toBeGreaterThan(29)
  })

  it('"active" sem fatura paga não libera nada', async () => {
    await setDates('-8 days')
    await webhook('customer.subscription.created', subscription('active', days(30)))
    expect(await access()).toMatchObject({ state: 'read_only', paidUntil: null })
  })

  it('renovação paga avança; fatura antiga atrasada não volta a data', async () => {
    await webhook('invoice.paid', invoice(days(30)))
    await webhook('invoice.paid', invoice(days(60)))
    await webhook('invoice.paid', invoice(days(30)))
    expect(daysUntil((await access()).paidUntil)).toBeGreaterThan(59)
  })

  it('primeira cobrança recusada ("incomplete") não libera nada', async () => {
    await setDates('-8 days')
    await webhook('customer.subscription.created', subscription('incomplete', days(30)))
    expect(await access()).toMatchObject({ state: 'read_only', paidUntil: null })
  })

  it.each(['past_due', 'unpaid'])('"%s" não avança o pago até', async (status) => {
    await setDates('-60 days', '-8 days')
    await webhook('customer.subscription.updated', subscription(status, days(30)))
    expect(await access()).toMatchObject({ state: 'read_only', cardStatus: 'past_due' })
  })

  // Ordem real vista na Stripe de teste (scripts/check-stripe-billing.ts): na renovação chega
  // primeiro "active" já com o período NOVO e só depois, quando a cobrança falha, "past_due".
  it('renovação recusada não dá o mês novo de graça', async () => {
    await webhook('invoice.paid', invoice(days(0)))
    await webhook('customer.subscription.created', subscription('active', days(0)))
    await webhook('customer.subscription.updated', subscription('active', days(30)))
    await webhook('customer.subscription.updated', subscription('past_due', days(30)))
    expect(daysUntil((await access()).paidUntil)).toBeLessThan(1)
  })

  it('o mesmo evento repetido vale uma vez só', async () => {
    await webhook('checkout.session.async_payment_succeeded', pix('paid'), 'evt_repetido')
    const first = (await access()).paidUntil
    await webhook('checkout.session.async_payment_succeeded', pix('paid'), 'evt_repetido')
    expect((await access()).paidUntil).toBe(first)
  })

  it('assinatura ativa não deixa abrir outro checkout no cartão', async () => {
    await webhook('customer.subscription.created', subscription('active', days(30)))
    const again = await call('POST', `/clinics/${clinic}/billing/checkout`, {
      plan: 'monthly',
      method: 'card',
    })
    expect(again.statusCode).toBe(409)
  })

  it('assinatura ou cliente de outra origem não substitui a atual', async () => {
    await webhook('invoice.paid', invoice(days(30)))
    await webhook('customer.subscription.created', subscription('active', days(30)))
    for (const extra of [{ id: 'sub_b' }, { customer: 'cus_outro' }])
      expect(
        (await webhook('customer.subscription.updated', subscription('active', days(400), extra)))
          .statusCode,
      ).toBe(200)
    expect(daysUntil((await access()).paidUntil)).toBeLessThan(31)
  })
})

describe('primeira cobrança no cartão', () => {
  const checkout = async () => {
    postponed.length = 0
    const response = await call('POST', `/clinics/${clinic}/billing/checkout`, {
      plan: 'monthly',
      method: 'card',
    })
    expect(response.statusCode).toBe(200)
    return postponed[0]
  }

  it.each([
    ['durante o teste grátis', '10 days', null, null, 10],
    ['com período já pago', '-30 days', '19 days', null, 19],
    ['com cortesia', '-30 days', null, '25 days', 25],
  ])('%s, só cobra quando os dias acabarem', async (_, trial, paid, courtesy, expected) => {
    await setDates(trial, paid, courtesy)
    expect(daysUntil(await checkout())).toBeCloseTo(expected, 1)
    const info = (await call('GET', `/clinics/${clinic}/billing`)).json()
    expect(daysUntil(info.firstChargeAt)).toBeCloseTo(expected, 1)
  })

  it.each([
    ['faltando menos de 2 dias', '47 hours'],
    ['em atraso', '-2 days'],
    ['só leitura', '-8 days'],
  ])('%s, cobra na hora', async (_, trial) => {
    await setDates(trial)
    expect(await checkout()).toBeNull()
  })

  it('a fatura de R$ 0 do adiamento não conta como pagamento', async () => {
    await setDates('10 days')
    await webhook('customer.subscription.created', subscription('trialing', days(10)))
    await webhook('invoice.paid', { ...invoice(days(10)), total: 0 })
    expect(await access()).toMatchObject({
      state: 'trial',
      paidUntil: null,
      cardStatus: 'active',
      paymentMethod: 'card',
    })
  })
})

describe('encerramento da assinatura', () => {
  it('cancelar no fim do período mantém o acesso até a data paga', async () => {
    await webhook('invoice.paid', invoice(days(20)))
    await webhook('customer.subscription.created', subscription('active', days(20)))
    await webhook(
      'customer.subscription.updated',
      subscription('active', days(20), { cancel_at_period_end: true }),
    )
    expect(await access()).toMatchObject({ state: 'active', cancelAtPeriodEnd: true })
  })

  // Formato real do portal na cobrança "flexible": cancel_at_period_end falso e cancel_at com data.
  it('cancelamento agendado por data conta, e desistir dele desfaz', async () => {
    await webhook('invoice.paid', invoice(days(20)))
    await webhook(
      'customer.subscription.updated',
      subscription('active', days(20), { cancel_at: days(20) }),
    )
    expect(await access()).toMatchObject({ state: 'active', cancelAtPeriodEnd: true })
    await webhook(
      'customer.subscription.updated',
      subscription('active', days(20), { cancel_at: null }),
    )
    expect(await access()).toMatchObject({ cancelAtPeriodEnd: false })
  })

  it('assinatura apagada vira "canceled" sem tirar o que já foi pago, e dá para reassinar', async () => {
    await webhook('invoice.paid', invoice(days(20)))
    await webhook('customer.subscription.created', subscription('active', days(20)))
    await webhook('customer.subscription.deleted', subscription('canceled', days(20)))
    expect(await access()).toMatchObject({ state: 'active', cardStatus: 'canceled' })
    const again = await call('POST', `/clinics/${clinic}/billing/checkout`, {
      plan: 'monthly',
      method: 'card',
    })
    expect(again.statusCode).toBe(200)
  })

  // A Stripe não garante a ordem de entrega: um "updated" atrasado não pode reviver a assinatura.
  it('"deleted" antes do "created" também não deixa reativar', async () => {
    await webhook('customer.subscription.deleted', subscription('canceled', days(20)))
    await webhook('customer.subscription.created', subscription('active', days(20)))
    expect((await access()).cardStatus).toBe('canceled')
  })

  it('aviso atrasado não reativa assinatura cancelada', async () => {
    await webhook('customer.subscription.created', subscription('active', days(20)))
    await webhook('customer.subscription.deleted', subscription('canceled', days(20)))
    await webhook('customer.subscription.updated', subscription('active', days(20)))
    expect((await access()).cardStatus).toBe('canceled')
  })
})

describe('bloqueio (só leitura)', () => {
  const blocked = async (method: 'POST' | 'PUT', path: string, body: object) =>
    (await call(method, `/clinics/${clinic}/${path}`, body)).statusCode

  it('recusa escrita, mas mantém leitura, portal e pagamento', async () => {
    await setDates('-8 days')
    expect(await blocked('PUT', 'theme', { theme: 'azul' })).toBe(402)
    expect(await blocked('POST', 'clients', { name: 'Bia' })).toBe(402)
    expect(await blocked('PUT', 'account', { name: 'Dona', photo: null })).toBe(402)
    expect((await call('GET', `/clinics/${clinic}/context`)).statusCode).toBe(200)
    expect(await blocked('POST', 'billing/checkout', { plan: 'monthly', method: 'pix' })).toBe(200)
    expect((await call('POST', `/clinics/${clinic}/billing/portal`, {})).statusCode).toBe(200)
  })

  it('em atraso (grace) ainda edita', async () => {
    await setDates('-2 days')
    expect(await blocked('PUT', 'theme', { theme: 'azul' })).toBe(200)
  })

  it('quem não é da equipe não descobre a situação do plano', async () => {
    await setDates('-8 days')
    const other = await call('PUT', `/clinics/${clinic}/theme`, { theme: 'azul' }, {}, 'estranha')
    expect(other.statusCode).toBe(403)
  })

  it('configurações de recebimento também ficam bloqueadas', async () => {
    await setDates('-8 days')
    expect(await blocked('PUT', 'payments/in-app', { enabled: false })).toBe(402)
    expect(await blocked('PUT', 'payments/package-mode', { mode: 'clinic_only' })).toBe(402)
    expect(await blocked('POST', 'payments/guide-done', {})).toBe(402)
  })

  it('convite recusado não cria conta de acesso', async () => {
    await setDates('-8 days')
    invited.length = 0
    expect(
      await blocked('POST', 'staff', {
        name: 'Bia',
        email: 'bia@example.com',
        role: 'manager',
      }),
    ).toBe(402)
    expect(invited).toEqual([])
  })
})
