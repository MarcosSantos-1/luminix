import * as Sentry from '@sentry/node'
import Fastify, { type FastifyServerOptions } from 'fastify'
import { onlinePaymentsOf } from './modules/payments/online-checkout.js'

import { publicClinicRoutes } from './modules/public-clinics/routes.js'
import { clientRoutes } from './modules/client/routes.js'
import { appointmentLinkRoutes } from './modules/client/appointment-links.js'
import { paymentLinkRoutes } from './modules/client/payment-links.js'
import { onlinePaymentRoutes } from './modules/payments/online-routes.js'
import { healthRoutes } from './modules/health/routes.js'
import { authRoutes, type AuthDependencies } from './modules/auth/routes.js'
import { passwordResetRoutes } from './modules/auth/password-reset.js'
import { accountRecoveryRoutes } from './modules/auth/account-recovery.js'
import { registerTenantContext } from './shared/tenant/tenant-context.js'

export async function buildApp(
  options: FastifyServerOptions = {},
  auth?: AuthDependencies,
  behindFlyProxy = Boolean(process.env.FLY_APP_NAME),
) {
  const app = Fastify({
    ...options,
    ...(behindFlyProxy && { trustProxy: true }),
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  })
  if (behindFlyProxy) {
    // On Fly the socket peer is Fly's proxy, so every caller would share one rate-limit key
    // (one abuser would lock everyone out). The proxy itself sets Fly-Client-IP, overwriting any
    // value a caller sends, so request.ip reads only that; X-Forwarded-For is never trusted.
    app.addHook('onRequest', async (request) => {
      const client = request.raw.headers['fly-client-ip']
      if (typeof client === 'string' && client.length <= 64)
        request.raw.headers['x-forwarded-for'] = client
      else delete request.raw.headers['x-forwarded-for']
    })
  }
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer' },
    (_request, body, done) => {
      done(null, body)
    },
  )
  app.addContentTypeParser(
    ['image/webp', 'image/png', 'image/jpeg'],
    { parseAs: 'buffer' },
    (_request, body, done) => {
      done(null, body)
    },
  )

  // An unexpected error never tells the caller what broke (SQL, provider). 4xx keep their answer.
  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    const status = error.statusCode ?? 500
    if (status < 500) return reply.send(error)
    request.log.error({ event: 'request_failed', err: error.message })
    // No-op unless SENTRY_DSN started Sentry; the route goes along, never the body.
    Sentry.withScope((scope) => {
      scope.setTag('route', request.routeOptions.url ?? 'unknown')
      scope.setTag('method', request.method)
      Sentry.captureException(error)
    })
    return reply.code(status).send({ error: 'Internal error' })
  })
  app.addHook('onSend', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Strict-Transport-Security', 'max-age=31536000')
  })
  await registerTenantContext(app)
  await app.register(healthRoutes)
  if (auth) {
    await authRoutes(app, auth)
    await publicClinicRoutes(app, auth.database)
    await clientRoutes(app, auth)
    // After clientRoutes: reuses its /client/ CORS hook and preflight.
    await appointmentLinkRoutes(app, auth.database, () => onlinePaymentsOf(auth))
    await paymentLinkRoutes(app, auth.database, auth.onlinePayments)
    await passwordResetRoutes(app, auth)
    await accountRecoveryRoutes(app, auth)
    await onlinePaymentRoutes(app, auth)
  }

  return app
}
