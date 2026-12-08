import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import type { Message } from './provider.js'

// What a WhatsApp reply may do (ADR-051). The sender's phone must match the record it acts on:
// the space's own phone for deposits, the client's record for presence.
export type Action = { kind: 'received' | 'missing' | 'yes' | 'reschedule'; code?: string }

export function parseAction(text: string): Action | null {
  const clean = text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[*.!]/g, '')
    .trim()
  const deposit = /^(nao recebi|recebi) ([a-f0-9]{8})$/.exec(clean)
  if (deposit) return { kind: deposit[1] === 'recebi' ? 'received' : 'missing', code: deposit[2] }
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
      const deposit = action.kind === 'received' || action.kind === 'missing'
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
               ELSE c.contact_phone = $4 AND a.booking_source = 'manager'
                 AND a.client_confirmed_at IS NULL AND a.starts_at < now() + interval '48 hours' END
         LIMIT 2`,
          [tenant.clinicId, action.code ?? null, deposit, phone],
        )
      ).rows
      // Without a code, answer only when there is no doubt about which visit it is.
      if (rows.length !== 1) return null
      const row = rows[0]!
      const label = `${row.service} · ${row.start}`
      if (action.kind === 'received') {
        await conn.query('SELECT luminix.staff_confirm_deposit($1, $2)', [tenant.clinicId, row.id])
        return { reply: `✅ Sinal de ${row.client} confirmado.\n${label}` }
      }
      if (action.kind === 'missing') {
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
