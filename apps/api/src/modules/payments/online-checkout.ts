import type Stripe from 'stripe'
import { createStripeClient, stripeMode } from '../../shared/integrations/stripe/client.js'

// Client pays the visit in the app (ADR-040): Stripe Checkout created ON the clinic's connected
// account (direct charge). Luminix takes no fee; Stripe's fee is charged to the clinic.

export type OnlineMethod = 'pix' | 'card'

/** What a verified Connect webhook means for an online payment; anything else is ignored. */
export type ConnectPaymentEvent = {
  id: string
  type: string
  account: string
  session: string
  intent: string | null
  outcome: 'paid' | 'expired'
}

export class PixUnavailableError extends Error {
  constructor() {
    super('Pix unavailable')
  }
}

export type SavedCard = {
  id: string
  brand: string
  last4: string
  expMonth: number
  expYear: number
}

export interface OnlinePaymentsProvider {
  /** The client as a customer of the space's account, where her cards are kept. */
  createCustomer(input: { account: string; name: string; email: string | null }): Promise<string>
  /** Forgets the customer and its saved cards on the space's account (account deletion). */
  deleteCustomer?(account: string, customer: string): Promise<void>
  listCards(account: string, customer: string): Promise<SavedCard[]>
  /** False when the card is not this customer's. */
  removeCard(account: string, customer: string, card: string): Promise<boolean>
  /** Stripe's page that saves a card without charging. */
  setupUrl(input: { account: string; customer: string; returnUrl: string }): Promise<string>

  createCheckout(input: {
    account: string
    /** What is paid: a visit, or a gift (ADR-049). Exactly one of them. */
    appointmentId?: string
    giftId?: string
    clinicId: string
    method: OnlineMethod
    amountCents: number
    description: string
    /** The space's name: Checkout refuses connected accounts without a business name. */
    businessName: string
    email: string | null
    /** Her customer on the account: offers saved cards and saving this one. */
    customer?: string | null
    expiresAt: Date
    returnUrl: string
  }): Promise<{ id: string; url: string }>
  /** URL of a still open session (the client closed the payment page and comes back). */
  openUrl(account: string, session: string): Promise<string | null>
  /** Stripe's own receipt page of a paid session (payment history), or null. */
  receiptUrl(input: {
    account: string
    session: string
    intent: string | null
  }): Promise<string | null>
  readEvent(rawBody: Buffer, signature: string): ConnectPaymentEvent | null
  /** Refund on the clinic's account. `amount` omitted refunds whatever is left. Idempotent per payment and amount. Null while Stripe is still processing it. */
  refund(input: {
    account: string
    paymentId: string
    intent: string | null
    session: string
    amount?: number
  }): Promise<string | null>
}

const intentId = (value: string | { id: string } | null | undefined) =>
  value ? (typeof value === 'string' ? value : value.id) : null

const shared = new WeakMap<object, OnlinePaymentsProvider | null>()
/** One provider per app: the injected one (tests), or Stripe from the environment. */
export function onlinePaymentsOf(dependencies: { onlinePayments?: OnlinePaymentsProvider | null }) {
  if (dependencies.onlinePayments !== undefined) return dependencies.onlinePayments
  if (!shared.has(dependencies)) shared.set(dependencies, createOnlinePaymentsProvider())
  return shared.get(dependencies) ?? null
}

/** Stripe Connect payments, or null while the mode is off or the webhook secret is missing. */
export function createOnlinePaymentsProvider(
  environment: NodeJS.ProcessEnv = process.env,
): OnlinePaymentsProvider | null {
  const webhookSecret = environment.STRIPE_CONNECT_WEBHOOK_SECRET
  if (!stripeMode(environment) || !webhookSecret) return null
  const stripe = createStripeClient(environment)
  type CheckoutInput = Parameters<OnlinePaymentsProvider['createCheckout']>[0]
  const pixError = (input: CheckoutInput, error: unknown) =>
    input.method === 'pix' && /pix/i.test((error as Error)?.message ?? '')

  return {
    async deleteCustomer(account, customer) {
      await stripe.customers.del(customer, {}, { stripeAccount: account })
    },
    async createCustomer({ account, name, email }) {
      const customer = await stripe.customers.create(
        { ...(name ? { name } : {}), ...(email ? { email } : {}) },
        { stripeAccount: account },
      )
      return customer.id
    },
    async listCards(account, customer) {
      const found = await stripe.paymentMethods.list(
        { customer, type: 'card', limit: 10 },
        { stripeAccount: account },
      )
      return found.data.map((method) => ({
        id: method.id,
        brand: method.card?.brand ?? 'card',
        last4: method.card?.last4 ?? '',
        expMonth: method.card?.exp_month ?? 0,
        expYear: method.card?.exp_year ?? 0,
      }))
    },
    async removeCard(account, customer, card) {
      const method = await stripe.paymentMethods.retrieve(card, {}, { stripeAccount: account })
      const owner = typeof method.customer === 'string' ? method.customer : method.customer?.id
      if (owner !== customer) return false
      await stripe.paymentMethods.detach(card, {}, { stripeAccount: account })
      return true
    },
    async setupUrl({ account, customer, returnUrl }) {
      const session = await stripe.checkout.sessions.create(
        {
          mode: 'setup',
          locale: 'pt-BR',
          customer,
          payment_method_types: ['card'],
          success_url: `${returnUrl}?cartao=ok`,
          cancel_url: returnUrl,
        },
        { stripeAccount: account },
      )
      if (!session.url) throw new Error('Checkout without URL')
      return session.url
    },
    async createCheckout(input) {
      try {
        return await open(input)
      } catch (error) {
        // Accounts onboarded without a public name: give them the space's name, try once more.
        const named = /business name|account name/i.test((error as Error)?.message ?? '')
        if (named && input.businessName.trim()) {
          await stripe.v2.core.accounts.update(input.account, {
            display_name: input.businessName.trim().slice(0, 100),
          })
          try {
            return await open(input)
          } catch (retry) {
            if (pixError(input, retry)) throw new PixUnavailableError()
            throw retry
          }
        }
        if (pixError(input, error)) throw new PixUnavailableError()
        throw error
      }
    },
    async openUrl(account, sessionId) {
      const session = await stripe.checkout.sessions.retrieve(
        sessionId,
        {},
        { stripeAccount: account },
      )
      return session.status === 'open' ? session.url : null
    },
    async receiptUrl({ account, session, intent }) {
      let paymentIntent = intent
      if (!paymentIntent) {
        const found = await stripe.checkout.sessions.retrieve(
          session,
          {},
          { stripeAccount: account },
        )
        paymentIntent = intentId(found.payment_intent)
      }
      if (!paymentIntent) return null
      const retrieved = await stripe.paymentIntents.retrieve(
        paymentIntent,
        { expand: ['latest_charge'] },
        { stripeAccount: account },
      )
      const charge = retrieved.latest_charge
      return charge && typeof charge !== 'string' ? (charge.receipt_url ?? null) : null
    },
    readEvent: (rawBody, signature) => readEvent(rawBody, signature),
    async refund({ account, paymentId, intent, session, amount }) {
      let paymentIntent = intent
      if (!paymentIntent) {
        const found = await stripe.checkout.sessions.retrieve(
          session,
          {},
          { stripeAccount: account },
        )
        paymentIntent = intentId(found.payment_intent)
      }
      if (!paymentIntent) throw new Error('Payment without intent')
      // A refund still processing is read again instead of being created twice.
      const previous = await stripe.refunds.list(
        { payment_intent: paymentIntent, limit: 20 },
        { stripeAccount: account },
      )
      const existing = previous.data.find(
        (item) =>
          item.metadata?.luminix_payment_id === paymentId &&
          item.status !== 'failed' &&
          item.status !== 'canceled' &&
          (!amount || item.amount === amount),
      )
      if (existing) return existing.status === 'succeeded' ? existing.id : null
      const refund = await stripe.refunds.create(
        {
          payment_intent: paymentIntent,
          ...(amount ? { amount } : {}),
          metadata: { luminix_payment_id: paymentId },
        },
        {
          stripeAccount: account,
          idempotencyKey: `luminix-refund-${paymentId}-${amount ?? 'full'}`,
        },
      )
      if (refund.status === 'failed' || refund.status === 'canceled')
        throw new Error('Refund refused')
      return refund.status === 'succeeded' ? refund.id : null
    },
  }

  async function open(input: CheckoutInput) {
    if (!input.appointmentId === !input.giftId) throw new Error('Checkout needs one reference')
    const reference: Record<string, string> = input.giftId
      ? { luminix_clinic_id: input.clinicId, luminix_gift_id: input.giftId }
      : { luminix_clinic_id: input.clinicId, luminix_appointment_id: input.appointmentId! }
    const session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        locale: 'pt-BR',
        payment_method_types: [input.method === 'pix' ? 'pix' : 'card'],
        ...(input.method === 'pix'
          ? {
              payment_method_options: {
                pix: {
                  expires_after_seconds: Math.max(
                    600,
                    Math.floor((input.expiresAt.getTime() - Date.now()) / 1000),
                  ),
                },
              },
            }
          : {}),
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'brl',
              unit_amount: input.amountCents,
              product_data: { name: input.description.slice(0, 120) },
            },
          },
        ],
        ...(input.customer
          ? {
              customer: input.customer,
              ...(input.method === 'card'
                ? {
                    saved_payment_method_options: {
                      payment_method_save: 'enabled' as const,
                      // Cards saved on the profile page have no explicit redisplay consent.
                      allow_redisplay_filters: [
                        'always' as const,
                        'limited' as const,
                        'unspecified' as const,
                      ],
                    },
                  }
                : {}),
            }
          : input.email
            ? { customer_email: input.email }
            : {}),
        client_reference_id: input.giftId ? `gift-${input.giftId}` : input.appointmentId,
        expires_at: Math.floor(input.expiresAt.getTime() / 1000),
        success_url: `${input.returnUrl}?pagamento=ok`,
        cancel_url: `${input.returnUrl}?pagamento=cancelado`,
        metadata: reference,
        payment_intent_data: { metadata: reference },
      },
      {
        stripeAccount: input.account,
        idempotencyKey: input.giftId
          ? `luminix-gift-${input.giftId}-${input.method}`
          : `luminix-visit-${input.appointmentId}-${input.method}`,
      },
    )
    if (!session.url) throw new Error('Checkout without URL')
    return { id: session.id, url: session.url }
  }

  function readEvent(rawBody: Buffer, signature: string): ConnectPaymentEvent | null {
    const event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret!)
    if (!event.account) return null
    const paid =
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    const expired =
      event.type === 'checkout.session.expired' ||
      event.type === 'checkout.session.async_payment_failed'
    if (!paid && !expired) return null
    const session = event.data.object as Stripe.Checkout.Session
    if (!session.metadata?.luminix_appointment_id && !session.metadata?.luminix_gift_id) return null
    // Pix finishes the checkout first and pays later (async): only "paid" counts.
    if (paid && session.payment_status !== 'paid') return null
    return {
      id: event.id,
      type: event.type,
      account: event.account,
      session: session.id,
      intent: intentId(session.payment_intent),
      outcome: paid ? 'paid' : 'expired',
    }
  }
}
