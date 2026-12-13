import * as Sentry from '@sentry/node'

/**
 * Sentry only when SENTRY_DSN is set (Fly secret). No personal data: no IPs, no request bodies,
 * no cookies or authorization headers; only the error, the route and the process.
 */
export function initSentry() {
  const dsn = process.env.SENTRY_DSN?.trim()
  if (!dsn) return false
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? 'development',
    serverName: `${process.env.FLY_PROCESS_GROUP ?? 'local'}:${process.env.FLY_MACHINE_ID ?? 'dev'}`,
    sendDefaultPii: false,
    tracesSampleRate: 0.05,
    beforeSend(event) {
      if (event.request) {
        delete event.request.data
        delete event.request.cookies
        if (event.request.headers) {
          delete event.request.headers.authorization
          delete event.request.headers.cookie
        }
      }
      delete event.user
      return event
    },
  })
  return true
}

export { Sentry }
