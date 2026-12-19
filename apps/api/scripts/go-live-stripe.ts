/**
 * Configures Stripe for Luminix from the two keys alone: subscription prices, the three webhook
 * destinations and the Fly secrets. Secrets are never printed or written to disk.
 *
 * Real run: STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY in the environment (see
 * ../../../utilidades/stripe/ativar-stripe.ps1). `--rehearse` runs with test keys against a dummy address, never
 * touches Fly and removes the destinations it created.
 */
import { spawnSync } from 'node:child_process'

import Stripe from 'stripe'

const rehearse = process.argv.includes('--rehearse')
const base = rehearse ? 'https://example.com' : 'https://luminix-api.fly.dev'
const mode = rehearse ? 'test' : 'live'

const secretKey = process.env.STRIPE_SECRET_KEY ?? ''
const publishableKey = process.env.STRIPE_PUBLISHABLE_KEY ?? ''
if (!secretKey.startsWith(`sk_${mode}_`)) throw new Error(`A chave secreta deve ser sk_${mode}_`)
if (!rehearse && !publishableKey.startsWith('pk_live_'))
  throw new Error('A chave publicável deve ser pk_live_')

const stripe = new Stripe(secretKey, { maxNetworkRetries: 2 })

/** The prices the API announces (billing provider): found by lookup key, so reruns reuse them. */
async function price(lookup: string, cents: number, interval: 'month' | 'year', product: string) {
  const found = (await stripe.prices.list({ lookup_keys: [lookup], active: true })).data[0]
  if (found) {
    if (found.unit_amount !== cents || found.currency !== 'brl')
      throw new Error(`O preço ${lookup} já existe com outro valor; confira na Stripe`)
    return found.id
  }
  const created = await stripe.prices.create({
    currency: 'brl',
    unit_amount: cents,
    recurring: { interval },
    lookup_key: lookup,
    product_data: { name: product },
  })
  return created.id
}

type Events = Stripe.WebhookEndpointCreateParams.EnabledEvent[]

/** Stripe only reveals the signing secret on creation: an existing endpoint is made again. */
async function endpoint(path: string, connect: boolean, events: Events) {
  const url = base + path
  for await (const old of stripe.webhookEndpoints.list({ limit: 100 }))
    if (old.url === url) await stripe.webhookEndpoints.del(old.id)
  const created = await stripe.webhookEndpoints.create({ url, connect, enabled_events: events })
  if (!created.secret) throw new Error(`Sem segredo para ${path}`)
  return { id: created.id, secret: created.secret }
}

async function accountDestination() {
  const url = base + '/payments/stripe/account-events'
  const existing = await stripe.v2.core.eventDestinations.list({
    include: ['webhook_endpoint.url'],
    limit: 100,
  })
  for (const old of existing.data)
    if (old.webhook_endpoint?.url === url) await stripe.v2.core.eventDestinations.del(old.id)
  const created = await stripe.v2.core.eventDestinations.create({
    name: 'Luminix: situação das contas',
    type: 'webhook_endpoint',
    event_payload: 'thin',
    events_from: ['@accounts'],
    enabled_events: [
      'v2.core.account[requirements].updated',
      'v2.core.account[configuration.merchant].capability_status_updated',
      'v2.core.account[configuration.recipient].capability_status_updated',
      'v2.core.account.closed',
    ],
    webhook_endpoint: { url },
    include: ['webhook_endpoint.signing_secret'],
  })
  const secret = created.webhook_endpoint?.signing_secret
  if (!secret) throw new Error('Sem segredo para o destino de eventos de conta')
  return { id: created.id, secret }
}

const account = await stripe.accounts.retrieveCurrent()
if (!account.charges_enabled && !rehearse)
  throw new Error('A conta Stripe ainda não está liberada para cobrar. Termine a ativação.')
console.log('Conta conferida.')

const monthly = await price('luminix_monthly', 9990, 'month', 'Luminix — plano mensal')
const annual = await price('luminix_annual', 90000, 'year', 'Luminix — plano anual')
console.log('Preços prontos: R$ 99,90/mês e R$ 900,00/ano.')

const billing = await endpoint('/billing/stripe/webhook', false, [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'invoice.paid',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
])
const payments = await endpoint('/payments/stripe/webhook', true, [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
])
const accounts = await accountDestination()
console.log('Três webhooks criados.')

if (rehearse) {
  await stripe.webhookEndpoints.del(billing.id)
  await stripe.webhookEndpoints.del(payments.id)
  await stripe.v2.core.eventDestinations.del(accounts.id)
  console.log('Ensaio completo; os webhooks de teste foram removidos. O Fly não foi tocado.')
} else {
  const secrets = {
    STRIPE_SECRET_KEY: secretKey,
    STRIPE_PUBLISHABLE_KEY: publishableKey,
    STRIPE_BILLING_PRICE_MONTHLY: monthly,
    STRIPE_BILLING_PRICE_ANNUAL: annual,
    STRIPE_BILLING_WEBHOOK_SECRET: billing.secret,
    STRIPE_CONNECT_WEBHOOK_SECRET: payments.secret,
    STRIPE_CONNECT_ACCOUNT_EVENTS_SECRET: accounts.secret,
    STRIPE_LIVE_PAYMENTS: 'true',
  }
  // Through stdin: nothing secret on a command line.
  const fly = spawnSync('flyctl', ['secrets', 'import', '--app', 'luminix-api'], {
    input: Object.entries(secrets)
      .map(([name, value]) => `${name}=${value}`)
      .join('\n'),
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  if (fly.status !== 0) throw new Error('O Fly recusou os segredos. Rode o script de novo.')
  console.log('Pronto: pagamentos reais ligados. A API reinicia sozinha.')
}
