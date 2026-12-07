import Stripe from 'stripe'

/**
 * Which money the configured keys move, or null when payments in the app must stay off.
 * Live keys need the explicit STRIPE_LIVE_PAYMENTS=true switch (ADR-016).
 */
export function stripeMode(environment: NodeJS.ProcessEnv = process.env): 'test' | 'live' | null {
  const secretKey = environment.STRIPE_SECRET_KEY
  if (secretKey?.startsWith('sk_test_')) return 'test'
  if (secretKey?.startsWith('sk_live_') && environment.STRIPE_LIVE_PAYMENTS === 'true')
    return 'live'
  return null
}

export function createStripeClient(environment: NodeJS.ProcessEnv = process.env): Stripe {
  const secretKey = environment.STRIPE_SECRET_KEY

  if (!secretKey) {
    throw new Error('STRIPE_SECRET_KEY não configurada')
  }

  if (environment.NODE_ENV !== 'production' && !secretKey.startsWith('sk_test_')) {
    throw new Error('Ambientes não produtivos exigem uma chave Stripe de teste')
  }

  return new Stripe(secretKey, {
    maxNetworkRetries: 2,
    timeout: 10_000,
  })
}
