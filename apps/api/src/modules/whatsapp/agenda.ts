import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import { recordPhone } from './booking-chat.js'
import type { Notice } from './notices.js'
import { allows, digest, type Channel, type Message } from './provider.js'

// The owner's agenda on the Luminix (support) number (ADR-052 §9): a good morning once a day and
// the answer to "agenda". Only the phone in the space's own profile receives it.

export type Period = 'today' | 'tomorrow' | 'week'
type Space = { clinicId: string; identityId: string }

const zone = 'America/Sao_Paulo'
// Many spaces open early: good mornings are spread from 06:00 to 07:59, each space on its own
// minute, never all at once; none after noon.
const FIRST_MINUTE = 6 * 60
const SPREAD_MINUTES = 120
const LAST_MINUTE = 12 * 60

export const morningMinute = (clinicId: string) =>
  FIRST_MINUTE + (digest('agenda-slot:' + clinicId).readUInt32BE(0) % SPREAD_MINUTES)

function localNow(now: Date) {
  const [date, time] = now.toLocaleString('sv-SE', { timeZone: zone }).split(' ') as [
    string,
    string,
  ]
  return { date, minute: Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) }
}

const addDays = (date: string, days: number) =>
  new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)

const label = (date: string) =>
  new Date(date + 'T12:00:00Z').toLocaleDateString('pt-BR', {
    timeZone: 'UTC',
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
  })

const count = (n: number) => (n === 1 ? '1 atendimento' : `${n} atendimentos`)

// Short commands only: "como abro a agenda?" stays with support.
const COMMAND =
  /^(?:(?:oi|ola|bom dia|boa tarde|boa noite)[, ]+)?(?:(?:quais(?: sao)?|qual(?: e)?|como (?:esta|ta)|me (?:manda|mande)|manda|mostra|ver|quero ver)\s+)?(?:(?:a|as|os|o)\s+)?(?:(?:minha|meus|minhas)\s+)?(agenda|agendamentos|atendimentos|clientes|horarios)(?:\s+(?:de|da|do|para|pra|dessa|desta))?(?:\s+(?:essa |esta )?(hoje|dia|amanha|semana))?$/

export function agendaRequest(text: string): Period | null {
  const clean = text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[*.!?]/g, '')
    .trim()
  const match = COMMAND.exec(clean)
  if (!match) return null
  const [, noun, period] = match
  // "clientes" or "horários" alone may be a question about the product.
  if (!period && noun !== 'agenda' && noun !== 'agendamentos') return null
  return period === 'semana' ? 'week' : period === 'amanha' ? 'tomorrow' : 'today'
}

/** The space's visits between two local dates, only for the owner whose phone this is. */
async function readAgenda(
  pool: TenantPool,
  { clinicId, identityId }: Space,
  phone: string,
  first: string,
  last: string,
) {
  return withClinicTransaction(pool, identityId, clinicId, 'agenda:read', async (conn, tenant) => {
    const profile = (
      await conn.query(
        `SELECT c.name, p.owner_name, coalesce(p.whatsapp_phone, p.contact_phone) AS phone
             FROM luminix.clinics c JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
            WHERE c.id = $1`,
        [tenant.clinicId],
      )
    ).rows[0]
    if (profile?.phone !== phone) return null
    const rows = (
      await conn.query(
        `SELECT to_char(a.starts_at AT TIME ZONE '${zone}', 'YYYY-MM-DD') AS day,
                  to_char(a.starts_at AT TIME ZONE '${zone}', 'HH24:MI') AS time,
                  c.display_name AS client, s.name AS service, a.at_home,
                  a.deposit_status = 'awaiting' AS awaiting_deposit,
                  a.status = 'scheduled' AND a.booking_source = 'client' AND NOT a.at_home
                    AND s.booking_mode = 'request'
                    AND a.reconfirm_starts_at IS DISTINCT FROM a.starts_at AS awaiting_approval,
                  -- Named only when more than one person attends there.
                  CASE WHEN (SELECT count(*) FROM luminix.professionals t
                              WHERE t.clinic_id = $1 AND t.status = 'active' AND t.attends) > 1
                       THEN p.display_name END AS professional
             FROM luminix.appointments a
             JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
             JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
            LEFT JOIN luminix.professionals p ON p.clinic_id = a.clinic_id AND p.id = a.professional_id
            WHERE a.clinic_id = $1 AND a.status IN ('scheduled', 'confirmed', 'completed')
              AND a.starts_at >= $2::date::timestamp AT TIME ZONE '${zone}'
              AND a.starts_at < ($3::date + 1)::timestamp AT TIME ZONE '${zone}'
            ORDER BY a.starts_at`,
        [tenant.clinicId, first, last],
      )
    ).rows
    return {
      space: String(profile.name),
      owner: String(profile.owner_name ?? '')
        .trim()
        .split(/\s+/)[0],
      rows,
    }
  })
}

type Row = Record<string, unknown>

const line = (row: Row) =>
  `• *${row.time}* ${row.client} · ${row.service}${row.professional ? ' · com ' + row.professional : ''}${row.at_home ? ' 🏠' : ''}${
    row.awaiting_deposit
      ? ' (aguardando sinal)'
      : row.awaiting_approval
        ? ' (aguardando sua aprovação)'
        : ''
  }`

/** One line per visit, grouped by day when it is the week; long agendas are cut for WhatsApp. */
function list(rows: Row[], byDay: boolean) {
  const lines: string[] = []
  let day = ''
  for (const [index, row] of rows.entries()) {
    if (lines.join('\n').length > 3000) {
      lines.push(`… e mais ${count(rows.length - index)} no painel.`)
      break
    }
    if (byDay && row.day !== day) {
      day = String(row.day)
      lines.push(`${lines.length ? '\n' : ''}📅 *${label(day)}*`)
    }
    lines.push(line(row))
  }
  return lines.join('\n')
}

export async function ownerAgenda(
  pool: TenantPool,
  spaces: Space[],
  input: { number: string; text: string },
  now = new Date(),
): Promise<Message | null> {
  const period = agendaRequest(input.text)
  if (!period) return null
  const { date: today } = localNow(now)
  const first = period === 'tomorrow' ? addDays(today, 1) : today
  const last = period === 'week' ? addDays(today, 6) : first
  const day = period === 'tomorrow' ? 'Amanhã' : 'Hoje'
  const found: NonNullable<Awaited<ReturnType<typeof readAgenda>>>[] = []
  for (const space of spaces) {
    try {
      const agenda = await readAgenda(pool, space, recordPhone(input.number), first, last)
      if (agenda) found.push(agenda)
    } catch {
      // The configured identity cannot read that agenda: the space is simply not offered.
    }
  }
  if (!found.length) return null
  // One space (the usual case): a plain greeting. More than one: a block for each.
  const single = found.length === 1
  const parts = found.map((agenda) => {
    const total = agenda.rows.length
    const when = period === 'week' ? 'Nos próximos 7 dias' : `${day}, ${label(first)},`
    const space = single ? `o *${agenda.space}*` : `🗓️ *${agenda.space}*:`
    return total
      ? `${when} ${single ? space + ' tem' : 'em ' + space} ${count(total)}:\n\n${list(agenda.rows, period === 'week')}`
      : `${when} ${single ? space + ' não tem' : 'em ' + space + ' não há'} atendimentos marcados.`
  })
  const owner = found[0]!.owner
  return {
    number: input.number,
    text: `Olá${owner ? ', ' + owner : ''}! ${parts.join('\n\n———\n\n')}`,
  }
}

/** Monday (1) to Sunday (0) of the local date, as in the weekly hours. */
const weekdayOf = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay()

/**
 * Whether the space opens on that local date: the day's own setting (gear of the day, holiday)
 * wins over the week; a closure of the whole space (vacation, mourning) closes it. Same rule as
 * the free times of the site.
 */
const OPEN_SQL = `SELECT coalesce(
    (SELECT is_available AND periods <> '[]'::jsonb FROM luminix.schedule_overrides
      WHERE clinic_id = $1 AND local_date = $2::date),
    (SELECT is_available AND periods <> '[]'::jsonb FROM luminix.weekly_availability
      WHERE clinic_id = $1 AND weekday = $3),
    false)
  AND NOT EXISTS (SELECT 1 FROM luminix.schedule_closures
      WHERE clinic_id = $1 AND professional_id IS NULL AND $2::date BETWEEN starts_on AND ends_on)
  AS open`

/**
 * The owner's good morning, from the space's own minute until noon, once a day (dispatch key).
 * Monday brings the whole week (Monday to Sunday). On the other days it only goes out when the
 * space opens that day, or when a visit was booked on a closed day anyway.
 */
export async function agendaNotices(
  pool: TenantPool,
  support: Channel,
  clinicId: string,
  identityId: string,
  now = new Date(),
): Promise<Notice[]> {
  const { date, minute } = localNow(now)
  if (minute < morningMinute(clinicId) || minute >= LAST_MINUTE) return []
  const monday = weekdayOf(date) === 1
  const state = await withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'agenda:read',
    async (conn, tenant) => {
      const phone = String(
        (
          await conn.query(
            `SELECT coalesce(whatsapp_phone, contact_phone) AS phone FROM luminix.clinic_profiles
              WHERE clinic_id = $1`,
            [tenant.clinicId],
          )
        ).rows[0]?.phone ?? '',
      )
      if (monday) return { phone, due: true }
      const open = (await conn.query(OPEN_SQL, [tenant.clinicId, date, weekdayOf(date)])).rows[0]
        ?.open
      if (open) return { phone, due: true }
      const visits = await conn.query(
        `SELECT 1 FROM luminix.appointments
          WHERE clinic_id = $1 AND status IN ('scheduled', 'confirmed')
            AND starts_at >= $2::date::timestamp AT TIME ZONE '${zone}'
            AND starts_at < ($2::date + 1)::timestamp AT TIME ZONE '${zone}'
          LIMIT 1`,
        [tenant.clinicId, date],
      )
      return { phone, due: visits.rows.length > 0 }
    },
  )
  if (!state.due) return []
  const { phone } = state
  const number = phone.slice(1)
  if (!number || !allows(support, number)) return []
  return [
    {
      key: `agenda:${clinicId}:${date}`,
      // Read only when it is really going out, with the agenda of that moment.
      message: async () => {
        const last = monday ? addDays(date, 6) : date
        const agenda = await readAgenda(pool, { clinicId, identityId }, phone, date, last)
        if (!agenda) throw new Error('Owner phone changed')
        const hello = `☀️ Bom dia${agenda.owner ? ', ' + agenda.owner : ''}!`
        const total = agenda.rows.length
        const body = monday
          ? total
            ? `Esta semana, de ${label(date)} a ${label(last)}, o *${agenda.space}* tem ${count(total)}:\n\n${list(agenda.rows, true)}`
            : `Esta semana o *${agenda.space}* ainda não tem atendimentos marcados. Que tal mandar o link do site para as clientes? 💕`
          : total
            ? `Hoje, ${label(date)}, o *${agenda.space}* tem ${count(total)}:\n\n${list(agenda.rows, false)}`
            : `Hoje, ${label(date)}, a agenda do *${agenda.space}* está livre. 💕`
        return {
          number,
          text: `${hello}\n\n${body}\n\nQuando quiser, escreva *agenda*, *agenda amanhã* ou *agenda da semana*.`,
        }
      },
    },
  ]
}
