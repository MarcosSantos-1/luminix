import type { FastifyBaseLogger } from 'fastify'
import { clientBirthdayEmail } from '../../shared/integrations/email/client-emails.js'
import type { Mailer } from '../../shared/integrations/email/mailer.js'
import type { TenantPool } from '../../shared/tenant/clinic-transaction.js'

/**
 * Birthday e-mails, once a day per client. `birthday_due` lists who is due today (spaces that
 * switched it on, clients who accepted messages); `claim_birthday_greeting` makes sure each
 * greeting leaves only once, even with several machines or restarts.
 */
export function startBirthdayMailer(
  pool: TenantPool,
  mailer: Mailer | undefined,
  log: FastifyBaseLogger,
  everyMs = 15 * 60_000,
) {
  if (!mailer) return () => undefined
  let running = false
  const site = process.env.PUBLIC_CLINIC_WEB_ORIGIN

  async function tick() {
    if (running) return
    running = true
    const connection = await pool.connect()
    try {
      const due = (await connection.query('SELECT * FROM luminix.birthday_due()')).rows
      for (const row of due) {
        if (!row.send_email || !row.email) continue
        const claimed = (
          await connection.query('SELECT luminix.claim_birthday_greeting($1, $2, $3) AS ok', [
            row.clinic_id,
            row.client_id,
            'email',
          ])
        ).rows[0]?.ok
        if (!claimed) continue
        try {
          await mailer!.send(
            clientBirthdayEmail({
              to: String(row.email),
              clientName: String(row.client_name),
              offer: String(row.gift ?? '').trim() || null,
              clinicName: String(row.clinic_name),
              siteUrl:
                row.public_enabled && site && row.slug ? `${site}/c/${String(row.slug)}` : null,
              appCode: row.share_code ? String(row.share_code) : null,
              whatsapp:
                row.public_contacts && row.whatsapp_contact ? String(row.whatsapp_contact) : null,
              address: null,
              replyTo: row.reply_to ? String(row.reply_to) : null,
            }),
          )
        } catch (error) {
          log.warn({ event: 'birthday_email_failed', error: String(error) })
        }
      }
    } catch (error) {
      log.warn({ event: 'birthday_mailer_failed', error: String(error) })
    } finally {
      connection.release()
      running = false
    }
  }

  const timer = setInterval(() => void tick(), everyMs)
  timer.unref()
  void tick()
  return () => clearInterval(timer)
}
