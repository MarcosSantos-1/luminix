import type { FastifyBaseLogger } from 'fastify'
import webpush from 'web-push'

import type { SqlConnection } from '../../shared/database/migrations.js'

export type PushDevice = { id: string; endpoint: string; p256dh: string; auth: string }
type Message = { title: string; body: string | null; url: string; tag: string }

export function pushReady() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
}

/** One message to one browser of the panel. A browser that is gone (404/410) is forgotten. */
export async function sendPlatformPush(
  database: SqlConnection,
  device: PushDevice,
  message: Message,
  log: Pick<FastifyBaseLogger, 'warn'>,
) {
  try {
    await webpush.sendNotification(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify(message),
      {
        TTL: 6 * 3600,
        timeout: 10_000,
        vapidDetails: {
          subject: process.env.VAPID_SUBJECT ?? 'mailto:contato@luminix.beauty',
          publicKey: process.env.VAPID_PUBLIC_KEY!,
          privateKey: process.env.VAPID_PRIVATE_KEY!,
        },
      },
    )
    return true
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode
    if (status === 404 || status === 410)
      await database
        .query('SELECT luminix.platform_push_drop($1::uuid)', [device.id])
        .catch(() => undefined)
    else log.warn({ event: 'platform_push_failed', status }, 'Panel push failed')
    return false
  }
}

/** Turns what happened into notifications and sends the pending ones. */
export async function runPlatformNotifier(database: SqlConnection, log: FastifyBaseLogger) {
  await database.query('SELECT luminix.platform_collect_notifications()')
  // Without keys the inbox still fills; nothing is claimed, so nothing is lost as "sent".
  if (!pushReady()) return 0
  const rows = (await database.query('SELECT * FROM luminix.platform_claim_notifications()')).rows
  await Promise.all(
    rows.map((row) =>
      sendPlatformPush(
        database,
        {
          id: String(row.subscription_id),
          endpoint: String(row.endpoint),
          p256dh: String(row.p256dh),
          auth: String(row.auth),
        },
        {
          title: String(row.title),
          body: row.body ? String(row.body) : null,
          url: String(row.url),
          tag: String(row.id),
        },
        log,
      ),
    ),
  )
  return rows.length
}

/** Every minute, on the worker machine only (local development never sends). */
export function startPlatformNotifier(database: SqlConnection, log: FastifyBaseLogger) {
  if (process.env.FLY_PROCESS_GROUP !== 'worker') return undefined
  let running = false
  const timer = setInterval(async () => {
    if (running) return
    running = true
    try {
      await runPlatformNotifier(database, log)
    } catch (err) {
      log.warn({ err, event: 'platform_notifier_failed' })
    } finally {
      running = false
    }
  }, 60_000)
  timer.unref()
  return () => clearInterval(timer)
}
