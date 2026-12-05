// Confere a assinatura do Luminix (ADR-039) contra a Stripe de TESTE:
// 1) configuração: preços, webhook e portal;
// 2) uma assinatura real num "relógio de teste": 1ª cobrança, renovação com cartão recusado e
//    cancelamento. O relógio (com cliente e assinatura) é apagado no fim.
// Uso: pnpm --filter @luminix/api exec tsx scripts/check-stripe-billing.ts
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import type Stripe from 'stripe'

import { createStripeBillingProvider } from '../src/modules/billing/provider.js'
import { createStripeClient } from '../src/shared/integrations/stripe/client.js'

if (existsSync('.env')) loadEnvFile('.env')
if (!process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_'))
  throw new Error('Só roda com chave de teste (sk_test_)')

const stripe = createStripeClient()
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const date = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000).toISOString().slice(0, 16) : '-'
let problems = 0
function check(ok: boolean, label: string) {
  if (!ok) problems++
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${label}`)
}

console.log('== Configuração ==')
for (const [name, cents, interval] of [
  ['STRIPE_BILLING_PRICE_MONTHLY', 9_990, 'month'],
  ['STRIPE_BILLING_PRICE_ANNUAL', 90_000, 'year'],
] as const) {
  const price = await stripe.prices.retrieve(process.env[name] ?? '')
  check(
    price.active &&
      price.currency === 'brl' &&
      price.unit_amount === cents &&
      price.recurring?.interval === interval &&
      price.recurring.interval_count === 1 &&
      !price.recurring.trial_period_days,
    `${name}: R$ ${(price.unit_amount ?? 0) / 100} por ${price.recurring?.interval}`,
  )
}
const hooks = await stripe.webhookEndpoints.list({ limit: 100 })
const hook = hooks.data.find((item) => item.url.endsWith('/billing/stripe/webhook'))
check(hook?.status === 'enabled', `webhook ativo (${hook?.url ?? 'não encontrado'})`)
for (const type of [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
])
  check(
    Boolean(hook?.enabled_events.some((event) => event === type || event === '*')),
    `webhook recebe ${type}`,
  )
console.log(`      versão da API do webhook: ${hook?.api_version ?? 'padrão da conta'}`)
const portals = await stripe.billingPortal.configurations.list({ is_default: true })
const features = portals.data[0]?.features
check(Boolean(features?.payment_method_update.enabled), 'portal: trocar cartão')
check(Boolean(features?.invoice_history.enabled), 'portal: ver faturas')
check(
  Boolean(features?.subscription_cancel.enabled) &&
    features?.subscription_cancel.mode === 'at_period_end',
  'portal: cancelar no fim do período',
)
const account = await stripe.accounts.retrieve(null)
console.log(`      Pix na conta: ${account.capabilities?.pix_payments ?? 'não informado'}`)

console.log('\n== Assinatura num relógio de teste ==')
const start = Math.floor(Date.now() / 1000)
const clock = await stripe.testHelpers.testClocks.create({
  frozen_time: start,
  name: 'luminix-billing-check',
})
async function advance(to: number) {
  await stripe.testHelpers.testClocks.advance(clock.id, { frozen_time: to })
  for (let attempt = 0; attempt < 90; attempt++) {
    await wait(2_000)
    if ((await stripe.testHelpers.testClocks.retrieve(clock.id)).status === 'ready') return
  }
  throw new Error('Relógio de teste não ficou pronto')
}
try {
  const customer = await stripe.customers.create({ test_clock: clock.id })
  const good = await stripe.paymentMethods.attach('pm_card_visa', { customer: customer.id })
  const subscription = await stripe.subscriptions.create({
    customer: customer.id,
    default_payment_method: good.id,
    items: [{ price: process.env.STRIPE_BILLING_PRICE_MONTHLY! }],
    // Clínica inexistente: o webhook publicado recebe e ignora (P0002).
    metadata: { luminix_clinic_id: randomUUID(), luminix_plan: 'monthly' },
  })
  const firstEnd = subscription.items.data[0]!.current_period_end
  check(subscription.status === 'active', `1ª cobrança: ${subscription.status}`)
  console.log(`      pago até ${date(firstEnd)}`)

  const bad = await stripe.paymentMethods.attach('pm_card_chargeCustomerFail', {
    customer: customer.id,
  })
  await stripe.subscriptions.update(subscription.id, { default_payment_method: bad.id })
  // Passa da renovação e depois do tempo em que a fatura fica em rascunho (cerca de 1 hora).
  await advance(firstEnd + 600)
  await advance(firstEnd + 3 * 3_600)
  const renewed = await stripe.subscriptions.retrieve(subscription.id)
  console.log(`      depois da renovação recusada: ${renewed.status}`)
  await stripe.subscriptions.cancel(subscription.id)
  await wait(8_000)

  const events: Stripe.Event[] = []
  for await (const event of stripe.events.list({ created: { gte: start - 60 }, limit: 100 })) {
    const object = event.data.object as { id?: string }
    const parent = (event.data.object as Stripe.Invoice).parent?.subscription_details
    if (
      (event.type.startsWith('customer.subscription.') && object.id === subscription.id) ||
      (event.type === 'invoice.paid' && parent?.subscription === subscription.id)
    )
      events.push(event)
  }
  events.reverse()
  // Passa cada evento real pelo mesmo leitor do webhook, assinado com um segredo local.
  const secret = 'whsec_conferencia_local'
  const provider = createStripeBillingProvider({
    ...process.env,
    STRIPE_BILLING_WEBHOOK_SECRET: secret,
  })!
  console.log('\n      Eventos da assinatura, na ordem da Stripe:')
  const paidEnds: number[] = []
  for (const event of events) {
    const payload = JSON.stringify(event)
    const read = provider.readEvent(
      Buffer.from(payload),
      stripe.webhooks.generateTestHeaderString({ payload, secret }),
    )
    const end = read?.periodEnd ? read.periodEnd.getTime() / 1000 : undefined
    if (read?.kind === 'card_paid' && end) paidEnds.push(end)
    console.log(
      `      ${event.type.padEnd(32)} ${(read?.kind ?? 'ignorado').padEnd(13)} ${read?.cardStatus ?? '-'}  fim=${date(end)}`,
    )
  }
  check(paidEnds.includes(firstEnd), '1ª fatura paga lida como pagamento até o fim do período')
  check(
    paidEnds.every((end) => end <= firstEnd),
    'renovação recusada não conta como pagamento',
  )

  console.log('\n== Primeira cobrança adiada ==')
  const now = (await stripe.testHelpers.testClocks.retrieve(clock.id)).frozen_time
  const later = now + 10 * 86_400
  const second = await stripe.customers.create({ test_clock: clock.id })
  const card = await stripe.paymentMethods.attach('pm_card_visa', { customer: second.id })
  // O checkout de verdade aceita a data adiada (a sessão é encerrada em seguida).
  const url = await createStripeBillingProvider({
    ...process.env,
    STRIPE_BILLING_WEBHOOK_SECRET: 'whsec_conferencia_local',
  })!.createCheckout({
    clinicId: randomUUID(),
    customer: second.id,
    plan: 'monthly',
    method: 'card',
    returnUrl: 'https://app.luminix.beauty/c/conferencia',
    firstChargeAt: new Date(later * 1000),
  })
  const [session] = (await stripe.checkout.sessions.list({ customer: second.id })).data
  check(Boolean(url) && session?.amount_total === 0, 'checkout adiado abre cobrando R$ 0 hoje')
  if (session) await stripe.checkout.sessions.expire(session.id)
  const postponed = await stripe.subscriptions.create({
    customer: second.id,
    default_payment_method: card.id,
    items: [{ price: process.env.STRIPE_BILLING_PRICE_MONTHLY! }],
    metadata: { luminix_clinic_id: randomUUID(), luminix_plan: 'monthly' },
    trial_end: later,
  })
  const invoices = async () =>
    (await stripe.invoices.list({ subscription: postponed.id })).data.map((item) => item.total)
  check(postponed.status === 'trialing', `antes da data: ${postponed.status}`)
  check(
    (await invoices()).every((total) => total === 0),
    'nada cobrado antes da data',
  )
  await advance(later + 600)
  await advance(later + 3 * 3_600)
  check((await invoices()).includes(9_990), 'R$ 99,90 cobrados na data combinada')
  await stripe.subscriptions.cancel(postponed.id)
} finally {
  await stripe.testHelpers.testClocks.del(clock.id)
  console.log('\n      relógio de teste apagado')
}
console.log(problems ? `\n${problems} ponto(s) com falha` : '\nTudo certo')
process.exitCode = problems ? 1 : 0
