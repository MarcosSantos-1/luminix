import { describe, expect, it } from 'vitest'
import { stripeMode } from '../src/shared/integrations/stripe/client.js'

describe('stripeMode', () => {
  it('keeps live keys off without the explicit switch', () => {
    expect(stripeMode({ STRIPE_SECRET_KEY: 'sk_test_fake' })).toBe('test')
    expect(stripeMode({ STRIPE_SECRET_KEY: 'sk_live_fake' })).toBeNull()
    expect(stripeMode({ STRIPE_SECRET_KEY: 'sk_live_fake', STRIPE_LIVE_PAYMENTS: 'true' })).toBe(
      'live',
    )
    expect(stripeMode({})).toBeNull()
  })
})
