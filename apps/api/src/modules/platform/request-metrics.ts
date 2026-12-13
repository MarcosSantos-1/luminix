import type { FastifyInstance } from 'fastify'

import type { SqlConnection } from '../../shared/database/migrations.js'

type Bucket = { requests: number; e5: number; e4: number; totalMs: number; maxMs: number }
type ErrorEntry = {
  at: string
  method: string
  route: string
  status: number
  message: string | null
  clinicId?: string
}

/**
 * Counts requests per minute in memory and writes one row per minute per process (no per-request
 * database write). 5xx responses also keep route and message for the panel's error log.
 */
export function installRequestMetrics(app: FastifyInstance, database: SqlConnection) {
  const process_ = `${process.env.FLY_PROCESS_GROUP ?? 'local'}:${process.env.FLY_MACHINE_ID ?? 'dev'}`
  let bucket: Bucket = { requests: 0, e5: 0, e4: 0, totalMs: 0, maxMs: 0 }
  let errors: ErrorEntry[] = []
  const failures = new WeakMap<object, string>()
  app.addHook('onError', async (request, _reply, error) => {
    failures.set(request, error.message.slice(0, 300))
  })
  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unknown'
    if (route === '/health' || request.method === 'OPTIONS') return
    const ms = Math.round(reply.elapsedTime)
    bucket.requests += 1
    bucket.totalMs += ms
    bucket.maxMs = Math.max(bucket.maxMs, ms)
    if (reply.statusCode >= 500) {
      bucket.e5 += 1
      if (errors.length < 50)
        errors.push({
          at: new Date().toISOString(),
          method: request.method,
          route,
          status: reply.statusCode,
          message: failures.get(request) ?? null,
        })
    } else if (reply.statusCode >= 400) {
      bucket.e4 += 1
      // A space's action refused (400/409/422): kept with the space, so the watchdog can tell
      // when someone keeps trying and failing. Sign-in, missing pages and rate limits are not.
      const clinicId = (request.params as { clinicId?: string } | undefined)?.clinicId
      if (
        clinicId &&
        request.method !== 'GET' &&
        [400, 409, 422].includes(reply.statusCode) &&
        errors.length < 100
      )
        errors.push({
          at: new Date().toISOString(),
          method: request.method,
          route,
          status: reply.statusCode,
          message: failures.get(request) ?? null,
          clinicId,
        })
    }
  })
  async function flush() {
    if (!bucket.requests) return
    const current = bucket
    const currentErrors = errors
    bucket = { requests: 0, e5: 0, e4: 0, totalMs: 0, maxMs: 0 }
    errors = []
    try {
      await database.query(
        'SELECT luminix.platform_record_requests($1, now(), $2, $3, $4, $5, $6, $7::jsonb)',
        [
          process_,
          current.requests,
          current.e5,
          current.e4,
          current.totalMs,
          current.maxMs,
          JSON.stringify(currentErrors),
        ],
      )
    } catch (err) {
      app.log.warn({ err, event: 'request_metrics_flush_failed' })
    }
  }
  const timer = setInterval(() => void flush(), 60_000)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
    await flush()
  })
}
