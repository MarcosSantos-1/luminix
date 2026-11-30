import webpush from 'web-push'
import type { FastifyBaseLogger } from 'fastify'
import type { TenantPool } from '../../shared/tenant/clinic-transaction.js'

type Row = {
  outbox_id: string
  title: string
  body: string
  url: string
  clinic_slug: string
  subscription_id: string
  kind: 'web' | 'expo'
  endpoint: string
  p256dh: string | null
  auth: string | null
}

/**
 * Drains luminix.push_outbox every few seconds while the API is up (Fly wakes it on requests,
 * which is exactly when appointment events are queued). Dead devices are removed.
 */
export function startPushWorker(pool: TenantPool, log: FastifyBaseLogger, everyMs = 5000) {
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  const webReady = Boolean(publicKey && privateKey)
  if (webReady)
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT ?? 'mailto:contato@luminix.beauty',
      publicKey!,
      privateKey!,
    )
  let running = false

  async function drop(id: string) {
    const connection = await pool.connect()
    try {
      await connection.query('SELECT luminix.drop_push_subscription($1)', [id])
    } finally {
      connection.release()
    }
  }

  async function tick() {
    if (running) return
    running = true
    const connection = await pool.connect()
    let rows: Row[] = []
    try {
      rows = (await connection.query('SELECT * FROM luminix.claim_push_batch(50)')).rows as Row[]
    } catch (error) {
      log.warn({ event: 'push_claim_failed', error: (error as Error).message }, 'Push claim failed')
    } finally {
      connection.release()
    }
    const expo = rows.filter((row) => row.kind === 'expo')
    await Promise.all(
      rows
        .filter((row) => row.kind === 'web' && webReady)
        .map(async (row) => {
          try {
            await webpush.sendNotification(
              { endpoint: row.endpoint, keys: { p256dh: row.p256dh!, auth: row.auth! } },
              JSON.stringify({
                title: row.title,
                body: row.body,
                url: row.url,
                tag: row.outbox_id,
              }),
              { TTL: 3600 },
            )
          } catch (error) {
            const status = (error as { statusCode?: number }).statusCode
            if (status === 404 || status === 410) await drop(row.subscription_id)
            else log.warn({ event: 'web_push_failed', status }, 'Web push failed')
          }
        }),
    )
    if (expo.length) {
      try {
        const response = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(
            expo.map((row) => ({
              to: row.endpoint,
              title: row.title,
              body: row.body,
              sound: 'default',
              data: { url: row.url },
            })),
          ),
        })
        const result = (await response.json()) as {
          data?: { status: string; details?: { error?: string } }[]
        }
        await Promise.all(
          (result.data ?? []).map((ticket, index) =>
            ticket.details?.error === 'DeviceNotRegistered'
              ? drop(expo[index]!.subscription_id)
              : null,
          ),
        )
      } catch (error) {
        log.warn({ event: 'expo_push_failed', error: (error as Error).message }, 'Expo push failed')
      }
    }
    running = false
  }

  const timer = setInterval(() => void tick(), everyMs)
  timer.unref()
  return () => clearInterval(timer)
}
