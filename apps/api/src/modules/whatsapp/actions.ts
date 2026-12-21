import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import type { Message } from './provider.js'

// What a WhatsApp reply may do (ADR-051). The sender's phone must match the record it acts on:
// the space's own phone for deposits, the client's record for presence.
export type Action = {
  kind: 'received' | 'missing' | 'release' | 'yes' | 'reschedule' | 'homeAccept' | 'homeDecline'
  code?: string
}

export function parseAction(text: string): Action | null {
  const clean = text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[*.!,✅]/g, '')
    .trim()
    .replace(/^vou sim$/, 'sim')
    .replace(/^quero remarcar$/, 'remarcar')
  // A home visit request (0096): the owner approves or declines it from the notice.
  const home = /^(aceito|aceitar|recuso|recusar) ([a-f0-9]{8})$/.exec(clean)
  if (home)
    return { kind: home[1]!.startsWith('aceit') ? 'homeAccept' : 'homeDecline', code: home[2] }
  const deposit = /^(nao recebi|recebi|cancelar) ([a-f0-9]{8})$/.exec(clean)
  if (deposit) {
    const kind = { recebi: 'received', 'nao recebi': 'missing', cancelar: 'release' } as const
    return { kind: kind[deposit[1] as keyof typeof kind], code: deposit[2] }
  }
  const presence = /^(sim|confirmo|remarcar)(?: ([a-f0-9]{8}))?$/.exec(clean)
  return presence
    ? { kind: presence[1] === 'remarcar' ? 'reschedule' : 'yes', code: presence[2] }
    : null
}

export type Outcome = { reply: string; also?: Message }

export async function runAction(
  pool: TenantPool,
  clinicId: string,
  identityId: string,
  number: string,
  action: Action,
): Promise<Outcome | null> {
  const phone = '+' + number
  return withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'agenda:manage',
    async (conn, tenant) => {
      const owner = (
        await conn.query(
          `SELECT coalesce(whatsapp_phone, contact_phone) AS phone FROM luminix.clinic_profiles
         WHERE clinic_id = $1`,
          [tenant.clinicId],
        )
      ).rows[0]?.phone
      if (action.kind === 'homeAccept' || action.kind === 'homeDecline') {
        if (owner !== phone || !action.code) return null
        const visit = (
          await conn.query(
            `SELECT a.id, a.status, c.display_name AS client, s.name AS service,
                    to_char(a.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') AS start
               FROM luminix.appointments a
               JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
               JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
              WHERE a.clinic_id = $1 AND a.at_home AND left(a.id::text, 8) = $2
                AND a.starts_at > now()
              LIMIT 2`,
            [tenant.clinicId, action.code],
          )
        ).rows
        if (visit.length !== 1) return null
        const row = visit[0]!
        const label = `${row.service} · ${row.start}`
        // Answered twice, or already decided in the panel: say so instead of changing it.
        if (row.status !== 'scheduled')
          return {
            reply:
              row.status === 'confirmed'
                ? `ℹ️ O atendimento de ${row.client} já está aprovado.\n${label}`
                : `ℹ️ O pedido de ${row.client} já foi encerrado.\n${label}`,
          }
        if (action.kind === 'homeAccept') {
          await conn.query('SELECT luminix.set_appointment_status($1::uuid, $2::uuid, $3::text)', [
            tenant.clinicId,
            row.id,
            'confirmed',
          ])
          return {
            reply: `✅ Atendimento em casa de ${row.client} aprovado. A cliente vai ser avisada.\n🏠 ${label}`,
          }
        }
        await conn.query('SELECT luminix.cancel_appointment($1::uuid, $2::uuid, $3::text)', [
          tenant.clinicId,
          row.id,
          'Pedido em domicílio recusado pelo espaço',
        ])
        return {
          reply: `❌ Pedido de ${row.client} recusado. A cliente vai ser avisada.\n🏠 ${label}`,
        }
      }
      const deposit = ['received', 'missing', 'release'].includes(action.kind)
      if (deposit && owner !== phone) return null
      const rows = (
        await conn.query(
          `SELECT a.id, c.contact_phone, c.display_name AS client, s.name AS service,
           to_char(a.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') AS start
         FROM luminix.appointments a
         JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
         JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
         WHERE a.clinic_id = $1 AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
           AND ($2::text IS NULL OR left(a.id::text, 8) = $2)
           AND CASE WHEN $3 THEN a.deposit_status = 'reported'
                 OR (a.deposit_status = 'awaiting' AND a.deposit_disputed_at IS NOT NULL)
               ELSE c.contact_phone = $4
                 AND (a.booking_source = 'manager' OR a.reconfirm_starts_at = a.starts_at)
                 AND a.client_confirmed_at IS NULL
                 AND ($2::text IS NOT NULL OR a.starts_at < now() + interval '48 hours') END
         LIMIT 2`,
          [tenant.clinicId, action.code ?? null, deposit, phone],
        )
      ).rows
      // The same words answer a gift paid by Pix: its code is the one in that message.
      if (deposit && !rows.length && action.code) {
        const gifts = (
          await conn.query(
            `SELECT g.id, c.display_name AS client, g.recipient_name
               FROM luminix.package_gifts g
               JOIN luminix.clinic_clients c
                 ON c.clinic_id = g.clinic_id AND c.id = g.buyer_client_id
              WHERE g.clinic_id = $1 AND g.direct_pix AND g.status = 'awaiting'
                AND g.reported_at IS NOT NULL AND left(g.id::text, 8) = $2
              LIMIT 2`,
            [tenant.clinicId, action.code],
          )
        ).rows
        if (gifts.length !== 1) return null
        const gift = gifts[0]!
        const who = `${gift.client} → ${gift.recipient_name}`
        if (action.kind === 'received') {
          await conn.query('SELECT luminix.staff_confirm_gift_pix($1, $2)', [
            tenant.clinicId,
            gift.id,
          ])
          return { reply: `✅ Presente confirmado e link liberado.\n${who}` }
        }
        await conn.query('SELECT luminix.staff_refuse_gift_pix($1, $2, $3)', [
          tenant.clinicId,
          gift.id,
          action.kind === 'release',
        ])
        return {
          reply:
            action.kind === 'release'
              ? `❌ Presente cancelado.\n${who}`
              : `⏳ Nada foi cancelado: o pedido de presente continua aberto.\n${who}\n\nSe o Pix aparecer, responda *RECEBI ${action.code}*. Para cancelar, responda *CANCELAR ${action.code}*.`,
        }
      }
      // Without a code, answer only when there is no doubt about which visit it is.
      if (rows.length !== 1) return null
      const row = rows[0]!
      const label = `${row.service} · ${row.start}`
      if (action.kind === 'received') {
        await conn.query('SELECT luminix.staff_confirm_deposit($1, $2)', [tenant.clinicId, row.id])
        return { reply: `✅ Sinal de ${row.client} confirmado.\n${label}` }
      }
      if (action.kind === 'missing') {
        // Never cancels on the first answer: a Pix can take long or be looked up wrong.
        await conn.query('SELECT luminix.staff_dispute_deposit($1, $2)', [tenant.clinicId, row.id])
        return {
          reply: `⏳ Nada foi cancelado: o horário de ${row.client} continua reservado.\n${label}\n\nSe o Pix aparecer, responda *RECEBI ${action.code}*. Para liberar o horário, responda *CANCELAR ${action.code}*.`,
        }
      }
      if (action.kind === 'release') {
        await conn.query('SELECT luminix.cancel_appointment($1, $2, $3)', [
          tenant.clinicId,
          row.id,
          'Pagamento do sinal não localizado',
        ])
        return {
          reply: `❌ Horário de ${row.client} cancelado.\n${label}`,
          also: {
            number: String(row.contact_phone ?? '').slice(1),
            text: `😕 Não localizamos o pagamento do sinal, e o horário de ${row.start} (${row.service}) foi cancelado. Se você pagou, fale com o espaço e envie o comprovante.`,
          },
        }
      }
      if (action.kind === 'yes') {
        await conn.query('SELECT luminix.whatsapp_confirm_presence($1, $2, $3)', [
          tenant.clinicId,
          row.id,
          phone,
        ])
        return { reply: `✅ Presença confirmada!\n📅 ${label}\nTe esperamos 💕` }
      }
      return {
        reply: '🔁 Certo! Vamos avisar o espaço para combinar um novo horário com você.',
        also: owner
          ? {
              number: String(owner).slice(1),
              text: `🔁 *${row.client}* quer remarcar:\n${label}`,
            }
          : undefined,
      }
    },
  )
}
