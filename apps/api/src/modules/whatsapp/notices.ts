import type { SqlConnection } from '../../shared/database/migrations.js'
import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import { r2MarketingStorage } from '../marketing/engine/storage.js'
import type { Channel, Message } from './provider.js'

// Scheduled WhatsApp notices (ADR-051), derived from stored state. The dispatch key makes each
// one go out once, so no booking or payment flow has to call WhatsApp.
export type Notice = { key: string; message: Message | (() => Promise<Message>) }

const zone = 'America/Sao_Paulo'
const when = (value: unknown) =>
  new Date(String(value)).toLocaleString('pt-BR', {
    timeZone: zone,
    dateStyle: 'short',
    timeStyle: 'short',
  })
const money = (cents: unknown) =>
  (Number(cents ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// To the space's clients, through the agenda number.
export async function clientNotices(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  const rows = await withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'agenda:read',
    async (conn, tenant) =>
      (
        await conn.query(
          `SELECT a.id, a.starts_at, c.contact_phone, cl.name AS space, a.deposit_cents, a.deposit_due_at,
             a.deposit_status = 'awaiting' AND a.deposit_due_at > now() AS deposit_pending,
             a.deposit_status = 'confirmed' AND a.deposit_confirmed_at > now() - interval '24 hours' AS deposit_paid,
             a.deposit_status IS NULL AND a.booking_source <> 'import'
               AND a.created_at > now() - interval '24 hours' AS just_booked,
             a.created_at < now() - interval '2 hours'
               AND a.starts_at BETWEEN now() + interval '15 minutes' AND now() + interval '24 hours' AS due_reminder
           FROM luminix.appointments a
           JOIN luminix.clinics cl ON cl.id = a.clinic_id
           JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
           WHERE a.clinic_id = $1 AND c.status = 'active' AND c.contact_phone = ANY($2::text[])
             AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
           ORDER BY a.starts_at`,
          [tenant.clinicId, channel.phones.map((n) => '+' + n)],
        )
      ).rows,
    { guardWrites: true },
  )
  return rows.flatMap((row) => {
    const number = String(row.contact_phone).slice(1)
    const space = String(row.space)
    const start = when(row.starts_at)
    const id = `${row.id}:${new Date(String(row.starts_at)).toISOString()}`
    const notice = (key: string, text: string, name: string, params: string[]): Notice => ({
      key: `${key}:${id}`,
      message: { number, text, ...(channel.official && { template: { name, params } }) },
    })
    const list: Notice[] = []
    if (row.deposit_pending) {
      const value = money(row.deposit_cents)
      const due = when(row.deposit_due_at)
      list.push(
        notice(
          'deposit-due',
          `${space}: para garantir seu horário de ${start}, pague o sinal de ${value} até ${due}. Veja em https://luminix.beauty/cliente`,
          'pedido_de_sinal',
          [space, start, value, due],
        ),
      )
    } else if (row.deposit_paid)
      list.push(
        notice(
          'deposit-paid',
          `${space}: recebemos seu sinal de ${money(row.deposit_cents)}. Seu horário de ${start} está garantido.`,
          'sinal_recebido',
          [space, money(row.deposit_cents), start],
        ),
      )
    else if (row.just_booked)
      list.push(
        notice(
          'booked',
          `${space}: seu horário foi marcado para ${start}.`,
          'agendamento_marcado',
          [space, start],
        ),
      )
    if (row.due_reminder)
      list.push(
        notice(
          'reminder',
          `${space}: lembrete do seu atendimento em ${start} (horário de Brasília).`,
          'lembrete_atendimento',
          [space, start],
        ),
      )
    return list
  })
}

async function ownerPhone(conn: SqlConnection, clinicId: string, allowed: string[]) {
  const row = (
    await conn.query(
      `SELECT coalesce(whatsapp_phone, contact_phone) AS phone FROM luminix.clinic_profiles
       WHERE clinic_id = $1`,
      [clinicId],
    )
  ).rows[0]
  const number = String(row?.phone ?? '').slice(1)
  return allowed.includes(number) ? number : undefined
}

// Approved art goes to the space owner, through the support number.
export async function artNotices(
  pool: TenantPool,
  support: Channel,
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  return withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'marketing:manage',
    async (conn, tenant) => {
      const number = await ownerPhone(conn, tenant.clinicId, support.phones)
      if (!number) return []
      const rows = (
        await conn.query(
          `SELECT g.id, g.final_key, art.title, art.caption FROM luminix.marketing_creatives art
           JOIN luminix.marketing_generations g ON g.clinic_id = art.clinic_id AND g.creative_id = art.id
           WHERE art.clinic_id = $1 AND art.status = 'approved' AND g.status = 'ready'
             AND art.updated_at > now() - interval '24 hours'`,
          [tenant.clinicId],
        )
      ).rows
      return rows
        .filter((row) => String(row.final_key ?? '').startsWith(tenant.clinicId + '/marketing/'))
        .map((row) => ({
          key: `art:${tenant.clinicId}:${row.id}`,
          message: async () => ({
            number,
            text: `Sua arte "${row.title}" está pronta.\n\n${String(row.caption).slice(0, 900)}`.trim(),
            imageUrl: await r2MarketingStorage.url(String(row.final_key)),
          }),
        }))
    },
  )
}

// Previous month summary to the owner, during the first five days of the month.
export async function reportNotices(
  pool: TenantPool,
  support: Channel,
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  return withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'finance:manage',
    async (conn, tenant) => {
      const number = await ownerPhone(conn, tenant.clinicId, support.phones)
      if (!number) return []
      const row = (
        await conn.query(
          `WITH p AS (
             SELECT (date_trunc('month', luminix.clinic_today()) - interval '1 month')::date AS first,
                    (date_trunc('month', luminix.clinic_today()) - interval '1 day')::date AS last,
                    extract(day FROM luminix.clinic_today()) <= 5 AS due)
           SELECT p.due, to_char(p.first, 'MM/YYYY') AS month, cl.name AS space,
             (SELECT count(*) FROM luminix.appointments a WHERE a.clinic_id = $1 AND a.status = 'completed'
                AND (a.starts_at AT TIME ZONE '${zone}')::date BETWEEN p.first AND p.last) AS completed,
             (SELECT coalesce(sum(amount_cents), 0) FROM luminix.finance_entries e WHERE e.clinic_id = $1
                AND e.status = 'active' AND e.kind = 'income' AND e.occurred_on BETWEEN p.first AND p.last) AS income,
             (SELECT coalesce(sum(amount_cents), 0) FROM luminix.finance_entries e WHERE e.clinic_id = $1
                AND e.status = 'active' AND e.kind = 'expense' AND e.occurred_on BETWEEN p.first AND p.last) AS expense,
             (SELECT count(*) FROM luminix.clinic_clients c WHERE c.clinic_id = $1
                AND (c.created_at AT TIME ZONE '${zone}')::date BETWEEN p.first AND p.last) AS clients
           FROM p JOIN luminix.clinics cl ON cl.id = $1`,
          [tenant.clinicId],
        )
      ).rows[0]
      if (!row?.due) return []
      const text = [
        `${row.space}: resumo de ${row.month}`,
        `Atendimentos concluídos: ${row.completed}`,
        `Entradas: ${money(row.income)}`,
        `Saídas: ${money(row.expense)}`,
        `Resultado: ${money(Number(row.income) - Number(row.expense))}`,
        `Clientes novas: ${row.clients}`,
        'Detalhes em https://app.luminix.beauty',
      ].join('\n')
      return [{ key: `report:${tenant.clinicId}:${row.month}`, message: { number, text } }]
    },
  )
}
