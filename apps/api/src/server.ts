import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'

import { initSentry } from './shared/config/sentry.js'
import { buildApp } from './app.js'
import { startPushWorker } from './modules/push/worker.js'
import { startBirthdayMailer } from './modules/notifications/birthday.js'
import { marketingConfig } from './modules/marketing/engine/config.js'
import { createOpenAi } from './modules/marketing/engine/openai.js'
import { r2MarketingStorage } from './modules/marketing/engine/storage.js'
import { startMarketingWorker } from './modules/marketing/engine/worker.js'
import { readConfig } from './shared/config/env.js'
import { createLoggerOptions } from './shared/config/logger.js'
import { createDatabasePool } from './shared/database/pool.js'
import { assertRuntimeDatabaseSecurity } from './shared/database/runtime-security.js'
import {
  getFirebaseAdminAuth,
  verifyFirebaseIdToken,
} from './shared/integrations/firebase/admin.js'
import { createFirebaseStaffDirectory } from './shared/integrations/firebase/staff-directory.js'
import { createResendMailer } from './shared/integrations/email/mailer.js'
import { startPlatformNotifier } from './modules/platform/notifier.js'
import { startPlatformWatchdog } from './modules/platform/watchdog.js'

if (existsSync('.env')) {
  loadEnvFile('.env')
}

const config = readConfig()
const database = createDatabasePool({
  ...process.env,
  DATABASE_URL: process.env.DATABASE_URL_RUNTIME,
})
try {
  await assertRuntimeDatabaseSecurity(database)
} catch (error) {
  await database.end()
  throw error
}
const sentryOn = initSentry()
const platformMailer = createResendMailer()
const app = await buildApp(
  {
    logger: createLoggerOptions(config),
  },
  {
    database,
    tenantPool: database,
    verifyToken: verifyFirebaseIdToken,
    deleteSignInAccount: async (uid) => {
      await getFirebaseAdminAuth().deleteUser(uid)
    },
    staffDirectory: createFirebaseStaffDirectory(),
    mailer: platformMailer,
    adminOrigin: process.env.ADMIN_APP_ORIGIN,
  },
)
// On Fly the `app` group only serves requests; the `worker` group (and local dev) runs the timers.
const background = process.env.FLY_PROCESS_GROUP !== 'app'
// Active instances clear expired manual Pix holds even without an agenda request.
let expiringPix = false
async function expirePixHolds() {
  if (expiringPix) return
  expiringPix = true
  try {
    await database.query('SELECT luminix.expire_pix_deposit_holds(NULL)')
  } catch (error) {
    app.log.warn({ err: error }, 'Pix hold expiration failed')
  } finally {
    expiringPix = false
  }
}
const pixTimer = background ? setInterval(() => void expirePixHolds(), 60_000) : undefined
pixTimer?.unref()
// Heartbeat for the Kommite panel: shows whether each Fly machine (app and worker) is alive.
const processName = `${process.env.FLY_PROCESS_GROUP ?? 'local'}:${process.env.FLY_MACHINE_ID ?? 'dev'}`
const startedAt = new Date()
async function beat() {
  try {
    await database.query('SELECT luminix.platform_heartbeat($1, $2::timestamptz)', [
      processName,
      startedAt.toISOString(),
    ])
  } catch (error) {
    app.log.warn({ err: error }, 'Heartbeat failed')
  }
}
void beat()
const heartbeatTimer = setInterval(() => void beat(), 60_000)
heartbeatTimer.unref()
if (sentryOn) app.log.info({ event: 'sentry_enabled' })
const stopWatchdog = startPlatformWatchdog(database, platformMailer, app.log)
const stopNotifier = startPlatformNotifier(database, app.log)
if (background) void expirePixHolds()
const stopPush = background ? startPushWorker(database, app.log) : () => undefined
const stopBirthdays = background
  ? startBirthdayMailer(database, createResendMailer(), app.log)
  : () => undefined
const marketing = marketingConfig()
// Without a key nothing is queued and nothing runs.
const stopMarketing =
  background && marketing.apiKey && r2MarketingStorage.ready()
    ? startMarketingWorker({
        pool: database,
        ai: createOpenAi(marketing.apiKey),
        storage: r2MarketingStorage,
        config: marketing,
        log: app.log,
        // A request through Fly's proxy counts as traffic, so the machine is not stopped midway.
        keepAlive: process.env.FLY_APP_NAME
          ? () =>
              void fetch(`https://${process.env.FLY_APP_NAME}.fly.dev/health`, {
                signal: AbortSignal.timeout(10_000),
              }).catch(() => undefined)
          : undefined,
      })
    : undefined
app.addHook('onClose', async () => {
  if (pixTimer) clearInterval(pixTimer)
  clearInterval(heartbeatTimer)
  stopWatchdog?.()
  stopNotifier?.()
  stopPush()
  stopBirthdays()
  stopMarketing?.()
  await database.end()
})

try {
  await app.listen({ host: config.host, port: config.port })
  const localHost = ['0.0.0.0', '::'].includes(config.host) ? 'localhost' : config.host
  const baseUrl = `http://${localHost.includes(':') ? `[${localHost}]` : localHost}:${config.port}`
  app.log.info(`🚀 Luminix API pronta | ambiente: ${config.nodeEnv}`)
  app.log.info(`🔗 API: ${baseUrl} | health: ${baseUrl}/health`)
  if (config.nodeEnv === 'development') {
    app.log.info('🛠️ Desenvolvimento | reqId identifica a requisição | responseTime em ms')
  }
} catch (error) {
  app.log.error({ err: error }, '❌ Não foi possível iniciar a Luminix API')
  if (error instanceof Error && 'code' in error && error.code === 'EADDRINUSE') {
    app.log.error(`🔌 Porta ${config.port} ocupada. Pare a API anterior ou altere PORT no .env.`)
  }
  await app.close()
  process.exitCode = 1
}
