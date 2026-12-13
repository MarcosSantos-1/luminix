import type { FastifyBaseLogger } from 'fastify'

import type { SqlConnection } from '../../shared/database/migrations.js'
import type { Mailer } from '../../shared/integrations/email/mailer.js'
import { marketingConfig } from '../marketing/engine/config.js'
import { platformAlertEmail } from './alert-email.js'

type Signals = {
  heartbeats: { name: string; ageSeconds: number }[]
  aiTodayUsd: string | number
  aiMonthUsd: string | number
  whatsapp24h: number
  whatsappFailed24h: number
  pushPending: number
  requests15m: number | string
  errors15m: number | string
}

const STALE_SECONDS = 300

/** Plain words for the action that keeps failing. */
export function actionLabel(route: string) {
  if (route.includes('/onboarding/complete')) return 'Concluir o cadastro (onboarding)'
  if (route.includes('/onboarding')) return 'Salvar o cadastro (onboarding)'
  if (route.includes('/availability')) return 'Salvar o horário do espaço'
  if (route.includes('/team')) return 'Salvar a equipe ou a rotina de alguém'
  if (route.includes('/appointments')) return 'Mexer num agendamento'
  if (route.includes('/clients')) return 'Salvar um cliente'
  if (route.includes('/services')) return 'Salvar um serviço'
  return 'Uma ação do painel'
}

/** Health checks of the Kommite panel. Pure: returns every alert with its state. */
export function evaluateHealth(signals: Signals, group: string, apiHealthy: boolean | null) {
  const config = marketingConfig()
  const fresh = (prefix: string) =>
    signals.heartbeats.filter((h) => h.name.startsWith(prefix) && h.ageSeconds < STALE_SECONDS)
  const aiDay = Number(signals.aiTodayUsd)
  const aiMonth = Number(signals.aiMonthUsd)
  const failed = signals.whatsappFailed24h
  const total = signals.whatsapp24h
  const alerts: { key: string; title: string; firing: boolean; detail: string }[] = [
    {
      key: 'ai_daily',
      title: 'IA perto do limite do dia',
      firing: aiDay >= config.globalDailyUsd * 0.8,
      detail: `Gasto de IA hoje: US$ ${aiDay.toFixed(2)} de US$ ${config.globalDailyUsd}.`,
    },
    {
      key: 'ai_monthly',
      title: 'IA perto do limite do mês',
      firing: aiMonth >= config.globalMonthlyUsd * 0.8,
      detail: `Gasto de IA no mês: US$ ${aiMonth.toFixed(2)} de US$ ${config.globalMonthlyUsd}.`,
    },
    {
      key: 'whatsapp_failures',
      title: 'Falhas no WhatsApp',
      firing: total >= 10 && failed / total > 0.2,
      detail: `${failed} de ${total} mensagens falharam nas últimas 24 h.`,
    },
    {
      key: 'push_backlog',
      title: 'Notificações atrasadas',
      firing: signals.pushPending > 50,
      detail: `${signals.pushPending} notificações esperando há mais de 30 minutos.`,
    },
  ]
  // A process never judges its own group: the app watches the worker and the worker the app.
  if (group === 'app')
    alerts.push({
      key: 'worker_down',
      title: 'Worker parado',
      firing: fresh('worker:').length === 0,
      detail: 'Nenhum worker deu sinal nos últimos 5 minutos: lembretes, Pix e WhatsApp param.',
    })
  if (group === 'worker') {
    alerts.push({
      key: 'app_down',
      title: 'API sem máquinas',
      firing: fresh('app:').length === 0,
      detail: 'Nenhuma máquina da API deu sinal nos últimos 5 minutos.',
    })
    if (apiHealthy !== null)
      alerts.push({
        key: 'api_health',
        title: 'API fora do ar',
        firing: !apiHealthy,
        detail: 'https://luminix-api.fly.dev/health não respondeu 200 em 5 segundos.',
      })
  }
  return alerts
}

export function startPlatformWatchdog(
  database: SqlConnection,
  mailer: Mailer | undefined,
  log: FastifyBaseLogger,
) {
  const group = process.env.FLY_PROCESS_GROUP ?? 'local'
  if (group === 'local') return undefined
  let running = false
  async function send(email: ReturnType<typeof platformAlertEmail>) {
    if (!mailer) return log.warn({ event: 'platform_alert_no_mailer' })
    await mailer.send(email).catch((err) => log.warn({ err, event: 'platform_alert_send_failed' }))
  }
  async function tick() {
    if (running) return
    running = true
    try {
      let apiHealthy: boolean | null = null
      if (group === 'worker')
        apiHealthy = await fetch('https://luminix-api.fly.dev/health', {
          signal: AbortSignal.timeout(5000),
        })
          .then((r) => r.ok)
          .catch(() => false)
      const signals = (await database.query('SELECT luminix.platform_health_signals() AS v'))
        .rows[0]?.v as Signals
      for (const alert of evaluateHealth(signals, group, apiHealthy)) {
        const result = (
          await database.query('SELECT luminix.platform_alert($1, $2, $3) AS v', [
            alert.key,
            alert.firing,
            alert.detail,
          ])
        ).rows[0]?.v as { notify: 'opened' | 'still' | 'resolved' | null; email: string | null }
        if (result?.notify)
          log.info({ event: 'platform_alert', key: alert.key, notify: result.notify })
        if (result?.notify && result.email)
          await send(
            platformAlertEmail({
              to: result.email,
              kind: result.notify,
              title: alert.title,
              detail: alert.detail,
            }),
          )
      }
      if (group === 'worker') {
        // Someone keeps trying and the system keeps refusing: one alert per space and action.
        const repeated = (await database.query('SELECT luminix.platform_repeated_failures() AS v'))
          .rows[0]?.v as {
          clinicId: string
          clinicName: string | null
          ownerEmail: string | null
          route: string
          status: number
          count: number
          message: string | null
        }[]
        for (const item of repeated ?? []) {
          const key = `repeat:${item.clinicId.slice(0, 8)}:${item.route}`.slice(0, 80)
          const title = `${item.clinicName ?? 'Um espaço'} tentou ${item.count}× e deu erro`
          const detail = `${actionLabel(item.route)} (${item.route}) recusou ${item.count} vezes na última hora, código ${item.status}${item.message ? `: ${item.message}` : ''}. Dono: ${item.ownerEmail ?? '—'}.`
          const result = (
            await database.query('SELECT luminix.platform_alert($1, true, $2) AS v', [key, detail])
          ).rows[0]?.v as { notify: 'opened' | 'still' | null; email: string | null }
          if (result?.notify && result.email)
            await send(platformAlertEmail({ to: result.email, kind: result.notify, title, detail }))
        }
        // Closes the ones that stopped failing.
        const open = (
          await database.query("SELECT key FROM luminix.platform_alert_keys('repeat:') AS key")
        ).rows.map((row) => String(row.key))
        const firing = new Set(
          (repeated ?? []).map((item) =>
            `repeat:${item.clinicId.slice(0, 8)}:${item.route}`.slice(0, 80),
          ),
        )
        for (const key of open)
          if (!firing.has(key))
            await database.query('SELECT luminix.platform_alert($1, false, NULL)', [key])
        await database.query('SELECT luminix.platform_qualify_referrals()')
        const goals = (await database.query('SELECT luminix.platform_claim_goals() AS v')).rows[0]
          ?.v as {
          email: string | null
          goals: { label: string; current: number; target: number }[]
        }
        for (const goal of goals?.goals ?? [])
          if (goals.email)
            await send(
              platformAlertEmail({
                to: goals.email,
                kind: 'goal',
                title: goal.label,
                detail: `A métrica chegou em ${goal.current} (meta: ${goal.target}).`,
              }),
            )
      }
    } catch (err) {
      log.warn({ err, event: 'platform_watchdog_failed' })
    } finally {
      running = false
    }
  }
  const first = setTimeout(() => void tick(), 90_000)
  const timer = setInterval(() => void tick(), 5 * 60_000)
  first.unref()
  timer.unref()
  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
