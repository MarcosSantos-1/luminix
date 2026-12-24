import type { SqlConnection } from '../../shared/database/migrations.js'
import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import { r2MarketingStorage } from '../marketing/engine/storage.js'
import { allows, phoneFilter, type Channel, type Message } from './provider.js'
import { newLinkToken, visitLinkToken } from '../client/appointment-links.js'
import { newGiftToken } from '../client/gifts.js'
import { missingKeys } from '../client/routes.js'
import { inviteLinkUrl } from '../client/invites.js'
import { paymentLinkUrl } from '../client/payment-links.js'
import { formatClinicGeocodeAddress } from '../auth/geocode.js'
import { distanceMeters, geocodeAddress } from '../../shared/integrations/maps.js'
import {
  automaticVoucher,
  clientTemplatesReady,
  voucherDetail,
  voucherLine,
} from '../notifications/vouchers.js'

// Scheduled WhatsApp notices (ADR-051), derived from stored state. The dispatch key makes each
// one go out once, so no booking or payment flow has to call WhatsApp.
export type Notice = {
  key: string
  message: Message | (() => Promise<Message>)
  /** Free text for the support number, when the official template is not approved yet. */
  /** Runs only when the provider accepted the message (the panel shows it as sent). */
  sent?: () => Promise<void>
}

const zone = 'America/Sao_Paulo'
const when = (value: unknown) =>
  new Date(String(value)).toLocaleString('pt-BR', {
    timeZone: zone,
    dateStyle: 'short',
    timeStyle: 'short',
  })
const money = (cents: unknown) =>
  (Number(cents ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** "🌸 Amélia dos bolos" → "Amélia": how an invite greets, never the owner's private note. */
export const inviteFirstName = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}]+|[^\p{L}.]+$/gu, ''))
    .find(Boolean) ?? ''

/**
 * A notice to the space's client. The official number always has the button: a space without a
 * public site opens the client area (`/c/_area` redirects there; "_" never appears in a slug).
 */
function spaceMessage(
  channel: Channel,
  slug: string | undefined,
  number: string,
  text: string,
  name: string,
  params: string[],
  buttons?: Message['buttons'],
  /** Opens the confirmation screen instead of the space's site. */
  confirmToken?: string,
): Message {
  const site = slug ? `https://luminix.beauty/c/${encodeURIComponent(slug)}` : undefined
  const linked =
    linkedTemplates.has(name) &&
    (Boolean(confirmToken) || Boolean(site) || (channel.official && linkTemplatesReady()))
  const footer = confirmToken
    ? `\n\n✅ Confirme ou remarque: https://luminix.beauty/confirmar/${confirmToken}`
    : site && linked
      ? `\n\n🔗 Seu espaço: ${site}`
      : ''
  return {
    number,
    text: `${text}${footer}`,
    ...(buttons && { buttons }),
    ...(channel.official && {
      template:
        linked && linkTemplatesReady()
          ? {
              name: `${name}_link`,
              params,
              // "/c/_ok-<token>" redirects to the confirmation screen: the approved button
              // always starts at "/c/".
              url: confirmToken ? `_ok-${confirmToken}` : (slug ?? '_area'),
            }
          : { name, params },
    }),
  }
}

/** Stores the visit's confirmation link and returns its token; none if it cannot be issued. */
export async function issueConfirmToken(
  pool: TenantPool,
  clinicId: string,
  identityId: string,
  appointmentId: string,
  startsAt: unknown,
) {
  const { token, hash } = visitLinkToken(appointmentId, startsAt)
  try {
    await withClinicTransaction(pool, identityId, clinicId, 'agenda:manage', (conn, tenant) =>
      conn.query('SELECT luminix.staff_issue_appointment_link($1::uuid, $2::uuid, $3)', [
        tenant.clinicId,
        appointmentId,
        hash,
      ]),
    )
    return token
  } catch {
    return undefined
  }
}

export type VisitMessageKind = 'confirm' | 'reminder'

/** "Você vem?" (answered with SIM or REMARCAR) or the plain reminder of one visit. */
export function visitMessage(
  channel: Channel,
  kind: VisitMessageKind,
  visit: {
    id: string
    phone: string
    space: string
    slug?: string
    service: string
    startsAt: unknown
  },
  confirmToken?: string,
): Message {
  const { space, service, slug } = visit
  const number = visit.phone.slice(1)
  const start = when(visit.startsAt)
  const code = visit.id.slice(0, 8)
  const send = (text: string, name: string, params: string[], buttons?: Message['buttons']) =>
    spaceMessage(channel, slug, number, text, name, params, buttons, confirmToken)
  if (kind === 'reminder')
    return send(
      `⏰ *${space}*\n\nLembrete do seu atendimento:\n\n💆 ${service}\n📅 ${start}\n\nAté já! 💕`,
      'lembrete_atendimento',
      [space, service, start],
    )
  const text = `⏰ *${space}*\n\nVocê vem? Confirme seu horário:\n\n💆 ${service}\n📅 ${start}\n\nResponda *SIM ${code}* para confirmar ou *REMARCAR ${code}*.`
  // On the official number only a template with a link button opens the confirmation screen.
  if (channel.official && confirmToken && linkTemplatesReady())
    return send(text, 'lembrete_atendimento', [space, service, start])
  return send(
    text,
    'confirme_presenca',
    [space, service, start, code],
    [
      { id: `sim ${code}`, label: 'Vou, sim ✅' },
      { id: `remarcar ${code}`, label: 'Quero remarcar' },
    ],
  )
}

/** Records that the message left, so the panel shows it. */
export async function markVisitMessage(
  pool: TenantPool,
  clinicId: string,
  identityId: string,
  appointmentId: string,
  kind: VisitMessageKind,
) {
  await withClinicTransaction(pool, identityId, clinicId, 'agenda:manage', (conn, tenant) =>
    conn.query('SELECT luminix.mark_appointment_whatsapp($1, $2, $3)', [
      tenant.clinicId,
      appointmentId,
      kind,
    ]),
  )
}

/** Server-side issue of the deposit's payment link; false when nothing is owed anymore. */
async function issuePaymentLink(
  pool: TenantPool,
  clinicId: string,
  appointmentId: string,
  hash: Buffer,
) {
  const connection = await pool.connect()
  try {
    const result = await connection.query(
      'SELECT luminix.issue_payment_link($1, $2, $3) AS issued',
      [clinicId, appointmentId, hash],
    )
    return result.rows[0]?.issued === true
  } finally {
    connection.release()
  }
}

// The `_link` templates (button to the space's site) exist on Meta only after review; the flag is
// switched on once they are approved. Until then the official number sends the old ones.
const linkTemplatesReady = () => process.env.WHATSAPP_LINK_TEMPLATES === '1'

const linkedTemplates = new Set([
  'agendamento_marcado',
  'lembrete_atendimento',
  'horario_remarcado',
  'horario_cancelado',
  'domicilio_aprovado',
  'sinal_confirmado',
])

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
          `SELECT a.id, a.starts_at, c.contact_phone, cl.name AS space,
             CASE WHEN pr.public_enabled THEN cl.slug END AS slug, a.deposit_cents, a.deposit_due_at,
             a.deposit_status = 'awaiting' AND a.deposit_due_at > now() AS deposit_pending,
             a.deposit_status = 'confirmed' AND a.deposit_confirmed_at > now() - interval '24 hours' AS deposit_paid,
             a.deposit_status IS NULL AND a.booking_source <> 'import'
               AND a.created_at > now() - interval '24 hours'
               -- A home visit the client asked for waits for the space: it gets "aprovado" instead.
               AND NOT (a.at_home AND a.booking_source = 'client' AND a.status = 'scheduled')
               -- "Cliente pede, você confirma": nothing is "marked" before the approval below.
               AND NOT (s.booking_mode = 'request' AND a.booking_source = 'client' AND NOT a.at_home) AS just_booked,
             s.booking_mode = 'request' AND a.booking_source = 'client' AND NOT a.at_home
               AND a.status = 'confirmed' AND a.updated_at > now() - interval '24 hours' AS request_approved,
             a.status = 'canceled' AS canceled,
             a.previous_starts_at,
             a.previous_starts_at IS NOT NULL
               AND a.rescheduled_at > now() - interval '24 hours' AS just_rescheduled,
             a.at_home AND a.booking_source = 'client' AND a.status = 'confirmed'
               AND a.updated_at > now() - interval '24 hours' AS home_approved,
             a.proposed_starts_at,
             s.name AS service, c.display_name AS client,
             (a.booking_source = 'manager' OR a.reconfirm_starts_at = a.starts_at)
               AND a.client_confirmed_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM luminix.appointment_links l WHERE l.clinic_id = a.clinic_id
                 AND l.appointment_id = a.id AND l.answer = 'confirmed') AS unconfirmed,
             a.created_at < now() - interval '2 hours'
               AND a.starts_at BETWEEN now() + interval '15 minutes' AND now() + interval '24 hours'
               AND NOT (s.booking_mode = 'request' AND a.booking_source = 'client' AND NOT a.at_home
                 AND a.status = 'scheduled' AND a.reconfirm_starts_at IS DISTINCT FROM a.starts_at)
                 AS due_reminder,
             s.booking_mode = 'request' AND a.booking_source = 'client' AND NOT a.at_home
               AND a.status = 'scheduled' AS request_pending
           FROM luminix.appointments a
           JOIN luminix.clinics cl ON cl.id = a.clinic_id
           LEFT JOIN luminix.clinic_profiles pr ON pr.clinic_id = a.clinic_id
           JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
           JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
           WHERE a.clinic_id = $1 AND c.status = 'active' AND c.contact_phone IS NOT NULL
             -- Messages about her own visit go to every registered client (no marketing opt-in).
             AND ($2::text[] IS NULL OR c.contact_phone = ANY($2::text[]))
             AND a.starts_at > now()
             -- Canceled by the space or automatically (never by the client herself), in the last day.
             AND (a.status IN ('scheduled', 'confirmed')
               OR (a.status = 'canceled' AND a.cancellation_origin IS NOT NULL
                 AND a.canceled_at > now() - interval '24 hours'))
           ORDER BY a.starts_at`,
          [tenant.clinicId, phoneFilter(channel)],
        )
      ).rows,
    { guardWrites: true },
  )
  return rows.flatMap((row) => {
    const number = String(row.contact_phone).slice(1)
    const space = String(row.space)
    const start = when(row.starts_at)
    const id = `${row.id}:${new Date(String(row.starts_at)).toISOString()}`
    const service = String(row.service)
    // Notices that carry the link to the space's site (follow and book by herself). The official
    // number uses the `_link` version of the template, whose button ends in the space's slug.
    const slug = row.slug ? String(row.slug) : undefined
    const confirmToken = () =>
      row.unconfirmed
        ? issueConfirmToken(pool, clinicId, identityId, String(row.id), row.starts_at)
        : Promise.resolve(undefined)
    const notice = (
      key: string,
      text: string,
      name: string,
      params: string[],
      buttons?: Message['buttons'],
    ): Notice => ({
      key: `${key}:${id}`,
      message: spaceMessage(channel, slug, number, text, name, params, buttons),
    })
    // Built only when it is going to be sent (after the dispatch claim).
    const confirmable = (key: string, text: string, name: string, params: string[]): Notice => ({
      key: `${key}:${id}`,
      message: async () =>
        spaceMessage(channel, slug, number, text, name, params, undefined, await confirmToken()),
    })
    const list: Notice[] = []
    if (row.canceled) {
      list.push(
        notice(
          'canceled',
          `❌ *${space}*\n\nSeu horário foi cancelado:\n\n💆 ${service}\n📅 ${start}\n\nPara marcar outro, é só responder esta mensagem ou acessar https://luminix.beauty/cliente`,
          'horario_cancelado',
          [space, service, start],
        ),
      )
      return list
    }
    if (row.just_rescheduled) {
      const before = when(row.previous_starts_at)
      list.push(
        confirmable(
          'rescheduled',
          `🔁 *${space}*\n\nSeu horário foi remarcado:\n\n💆 ${service}\n📅 Novo horário: ${start}\n🕘 Antes: ${before}\n\nSe o novo horário não servir, fale com o espaço.`,
          'horario_remarcado',
          [space, service, start, before],
        ),
      )
    }
    // Once per visit: a later reschedule of the approved visit has its own notice.
    if (row.home_approved)
      list.push({
        ...notice(
          'home-approved',
          `🏠 *${space}*\n\nSeu atendimento em casa foi aprovado!\n\n💆 ${service}\n📅 ${start}`,
          'domicilio_aprovado',
          [space, service, start],
        ),
        key: `home-approved:${row.id}`,
      })
    // Once per visit, with the same approved template of a visit that was just marked.
    if (row.request_approved)
      list.push({
        ...notice(
          'approved',
          `✨ *${space}*\n\nSeu horário está marcado!\n\n💆 ${service}\n📅 ${start}`,
          'agendamento_marcado',
          [space, service, start],
        ),
        key: `approved:${row.id}`,
      })
    if (row.proposed_starts_at) {
      const proposed = when(row.proposed_starts_at)
      list.push({
        key: `home-proposal:${row.id}:${new Date(String(row.proposed_starts_at)).toISOString()}`,
        message: {
          number,
          text: `🏠 *${space}*\n\nO espaço propôs outro horário para seu atendimento em casa:\n\n💆 ${service}\n📅 ${proposed}\n\nPara aceitar ou recusar: https://luminix.beauty/cliente/agenda`,
          ...(channel.official && {
            template: { name: 'proposta_de_horario', params: [space, service, proposed] },
          }),
        },
      })
    }
    if (row.deposit_pending) {
      const value = money(row.deposit_cents)
      // The link is issued only when the message goes out (after the dispatch claim): issuing
      // it on every pass would replace the token of a link already sent.
      list.push({
        key: `deposit-due:${id}`,
        message: async () => {
          const { token, hash } = newLinkToken()
          const issued = await issuePaymentLink(pool, clinicId, String(row.id), hash)
          const url = issued ? paymentLinkUrl(token) : null
          const params = [space, service, start, value]
          return {
            number,
            text: `💳 *${space}*\n\nPara garantir seu horário, falta o sinal.\n\n✨ ${service}\n📅 ${start}\n💰 ${value}\n\nPague aqui: ${url ?? 'https://luminix.beauty/cliente'}`,
            ...(channel.official && {
              template: url
                ? { name: 'pagamento_do_sinal', params, url: token }
                : { name: 'pedido_de_sinal', params },
            }),
          }
        },
      })
    } else if (row.deposit_paid && !row.request_pending)
      // A request not approved yet is not "garantido": the approval message comes later.
      list.push(
        notice(
          'deposit-paid',
          `💖 *${space}*\n\nSinal de ${money(row.deposit_cents)} recebido!\n📅 ${start} está garantido. Até lá!`,
          'sinal_confirmado',
          [space, money(row.deposit_cents), start],
        ),
      )
    else if (row.just_booked)
      list.push(
        confirmable(
          'booked',
          `✨ *${space}*\n\nSeu horário está marcado!\n\n💆 ${service}\n📅 ${start}`,
          'agendamento_marcado',
          [space, service, start],
        ),
      )
    if (row.due_reminder) {
      const kind: VisitMessageKind = row.unconfirmed ? 'confirm' : 'reminder'
      list.push({
        key: `reminder:${id}`,
        message: async () =>
          visitMessage(
            channel,
            kind,
            {
              id: String(row.id),
              phone: String(row.contact_phone),
              space,
              slug,
              service,
              startsAt: row.starts_at,
            },
            await confirmToken(),
          ),
        sent: () => markVisitMessage(pool, clinicId, identityId, String(row.id), kind),
      })
    }
    return list
  })
}

const paidBy: Record<string, string> = {
  pix: ' por Pix',
  cash: ' em dinheiro',
  credit: ' no cartão de crédito',
  debit: ' no cartão de débito',
  transfer: ' por transferência',
}

/**
 * Thank-you and summary once the visit is completed. Only what was actually recorded is said:
 * the amount received and the package session. Neutral wording, so Meta keeps it as "utility".
 */
export async function completedNotices(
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
          `SELECT a.id, a.starts_at, c.contact_phone, cl.name AS space, s.name AS service,
                  luminix.appointment_paid_cents(a.clinic_id, a.id) AS paid_cents,
                  (SELECT e.method FROM luminix.finance_entries e
                    WHERE e.clinic_id = a.clinic_id AND e.appointment_id = a.id
                      AND e.status = 'active' AND e.kind = 'income'
                    ORDER BY e.created_at DESC LIMIT 1) AS paid_method,
                  CASE WHEN cp.kind = 'combo' THEN cp.sessions_total
                    ELSE coalesce(pi.sessions, cp.sessions_total) END AS package_sessions,
                  (SELECT count(*)::integer FROM luminix.appointments v
                    WHERE v.clinic_id = a.clinic_id AND v.client_package_id = a.client_package_id
                      AND (cp.kind = 'combo' OR v.service_id = a.service_id)
                      AND v.status IN ('scheduled', 'confirmed', 'completed', 'no_show')
                      AND (v.starts_at, v.id) <= (a.starts_at, a.id)) AS package_session
             FROM luminix.appointments a
             JOIN luminix.clinics cl ON cl.id = a.clinic_id
             JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
             JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
             LEFT JOIN luminix.client_packages cp
               ON cp.clinic_id = a.clinic_id AND cp.id = a.client_package_id
             LEFT JOIN luminix.client_package_items pi ON pi.clinic_id = cp.clinic_id
               AND pi.client_package_id = cp.id AND pi.service_id = a.service_id
            WHERE a.clinic_id = $1 AND c.status = 'active' AND c.contact_phone IS NOT NULL
              AND ($2::text[] IS NULL OR c.contact_phone = ANY($2::text[]))
              AND a.status = 'completed' AND a.booking_source <> 'import'
              -- Completed now: editing an old visit later does not thank her again.
              AND a.updated_at > now() - interval '24 hours'
              AND a.starts_at > now() - interval '3 days'
            ORDER BY a.starts_at`,
          [tenant.clinicId, phoneFilter(channel)],
        )
      ).rows,
    { guardWrites: true },
  )
  return rows.map((row) => {
    const space = String(row.space)
    const service = String(row.service)
    const start = when(row.starts_at)
    const paid = Number(row.paid_cents ?? 0)
    // One line without breaks: it is also a template variable.
    const summary =
      [
        paid > 0 && `Pagamento de ${money(paid)} recebido${paidBy[String(row.paid_method)] ?? ''}.`,
        row.package_sessions &&
          `Sessão ${row.package_session} de ${row.package_sessions} do pacote.`,
      ]
        .filter(Boolean)
        .join(' ') || 'Registrado no seu histórico.'
    return {
      key: `completed:${row.id}`,
      message: spaceMessage(
        channel,
        undefined,
        String(row.contact_phone).slice(1),
        `✅ *${space}*\n\nSeu atendimento foi concluído.\n\n💆 ${service}\n📅 ${start}\n🧾 ${summary}\n\nObrigada pela visita.`,
        'atendimento_concluido',
        [space, service, start, summary],
      ),
    }
  })
}

async function ownerPhone(conn: SqlConnection, clinicId: string, allowed?: string[]) {
  const row = (
    await conn.query(
      `SELECT coalesce(whatsapp_phone, contact_phone) AS phone FROM luminix.clinic_profiles
       WHERE clinic_id = $1`,
      [clinicId],
    )
  ).rows[0]
  const number = String(row?.phone ?? '').slice(1)
  return number && (!allowed || allowed.includes(number)) ? number : undefined
}

// "Não localizei", from the panel or answered on WhatsApp: the client hears it once per time.
export async function depositMissing(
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
          `SELECT a.id, a.starts_at, a.deposit_disputed_at, c.contact_phone, s.name AS service
             FROM luminix.appointments a
             JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
             JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
            WHERE a.clinic_id = $1 AND c.status = 'active' AND c.contact_phone IS NOT NULL
              AND ($2::text[] IS NULL OR c.contact_phone = ANY($2::text[]))
              AND a.deposit_status = 'awaiting' AND a.status IN ('scheduled', 'confirmed')
              AND a.deposit_disputed_at > now() - interval '24 hours' AND a.starts_at > now()`,
          [tenant.clinicId, phoneFilter(channel)],
        )
      ).rows,
    { guardWrites: true },
  )
  return rows.map((row) => ({
    key: `deposit-missing:${row.id}:${new Date(String(row.deposit_disputed_at)).getTime()}`,
    message: {
      number: String(row.contact_phone).slice(1),
      text: `🔎 O espaço ainda não localizou o Pix do sinal de ${when(row.starts_at)} (${row.service}). Seu horário continua reservado: envie o comprovante para o espaço.`,
    },
  }))
}

// The same for a gift: the buyer hears that the Pix was not found.
export async function giftMissing(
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
          `SELECT g.id, g.disputed_at, g.recipient_name, c.contact_phone
             FROM luminix.package_gifts g
             JOIN luminix.clinic_clients c ON c.clinic_id = g.clinic_id AND c.id = g.buyer_client_id
            WHERE g.clinic_id = $1 AND c.status = 'active' AND c.contact_phone IS NOT NULL
              AND ($2::text[] IS NULL OR c.contact_phone = ANY($2::text[]))
              AND g.direct_pix AND g.status = 'awaiting'
              AND g.disputed_at > now() - interval '24 hours'`,
          [tenant.clinicId, phoneFilter(channel)],
        )
      ).rows,
    { guardWrites: true },
  )
  return rows.map((row) => ({
    key: `gift-missing:${row.id}:${new Date(String(row.disputed_at)).getTime()}`,
    message: {
      number: String(row.contact_phone).slice(1),
      text: `🔎 Presente não confirmado: o espaço ainda não localizou o Pix do presente para ${String(row.recipient_name)}. Entre em contato com a clínica e envie o comprovante.`,
    },
  }))
}

// A manual Pix the client says she paid: the space checks the bank and answers here.
export async function depositChecks(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  return withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'agenda:manage',
    async (conn, tenant) => {
      const number = await ownerPhone(
        conn,
        tenant.clinicId,
        channel.open ? undefined : channel.phones,
      )
      if (!number) return []
      const rows = (
        await conn.query(
          `SELECT a.id, a.starts_at, a.deposit_cents, a.deposit_disputed_at, s.name AS service,
                c.display_name AS client
         FROM luminix.appointments a
         JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
         JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
         WHERE a.clinic_id = $1 AND a.deposit_status = 'reported'
           AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()`,
          [tenant.clinicId],
        )
      ).rows
      return rows.map((row) => {
        const code = String(row.id).slice(0, 8)
        const params = [
          String(row.client),
          String(row.service),
          when(row.starts_at),
          money(row.deposit_cents),
          code,
        ]
        return {
          key: row.deposit_disputed_at
            ? `deposit-reported:${row.id}:${new Date(String(row.deposit_disputed_at)).getTime()}`
            : `deposit-reported:${row.id}`,
          message: {
            number,
            text: `💰 *Novo pagamento informado*\n\n${params[0]} informou o pagamento do sinal.\n\n*Serviço:* ${params[1]}\n*Data:* ${params[2]}\n*Valor do sinal:* ${params[3]}\n\nConfira na sua conta e responda:\n✅ *RECEBI ${code}*\n❌ *NAO RECEBI ${code}* (o horário continua reservado e a cliente é avisada)`,
            buttons: [
              { id: `recebi ${code}`, label: 'Recebi ✅' },
              { id: `nao recebi ${code}`, label: 'Não localizado' },
            ],
          },
        }
      })
    },
  )
}

/** "+5511987654321" → "(11) 98765-4321". */
function brPhone(phone: unknown) {
  const digits = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(String(phone ?? ''))
  return digits ? `(${digits[1]}) ${digits[2]}-${digits[3]}` : String(phone ?? '')
}

function distanceText(meters: number) {
  return meters < 1000
    ? `${Math.round(meters / 10) * 10} m`
    : `${(meters / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`
}

// A home visit the client asked for (0096): the owner gets everything to decide on WhatsApp and
// answers ACEITO / RECUSO, or opens the panel. Built only when it goes out (one geocode then).
export async function homeRequests(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  return withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'agenda:manage',
    async (conn, tenant) => {
      const number = await ownerPhone(
        conn,
        tenant.clinicId,
        channel.open ? undefined : channel.phones,
      )
      if (!number) return []
      const rows = (
        await conn.query(
          `SELECT a.id, a.starts_at, a.ends_at, a.price_cents, a.home_fee_cents, a.home_address,
                  a.home_lat, a.home_lng, s.name AS service, s.price_type,
                  c.display_name AS client, c.contact_phone, p.display_name AS professional,
                  k.share_code, l.address_line, l.address_number, l.district, l.city, l.state,
                  l.postal_code
             FROM luminix.appointments a
             JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
             JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
             JOIN luminix.clinics k ON k.id = a.clinic_id
             LEFT JOIN luminix.professionals p ON p.clinic_id = a.clinic_id AND p.id = a.professional_id
             LEFT JOIN luminix.locations l ON l.clinic_id = a.clinic_id AND l.is_primary
            WHERE a.clinic_id = $1 AND a.at_home AND a.status = 'scheduled'
              AND a.booking_source = 'client' AND a.starts_at > now()
              AND a.created_at > now() - interval '2 days'`,
          [tenant.clinicId],
        )
      ).rows
      return rows.map((row) => ({
        key: `home-request:${row.id}`,
        message: async () => {
          const code = String(row.id).slice(0, 8)
          const address = String(row.home_address ?? '')
          const point =
            row.home_lat != null && row.home_lng != null
              ? { lat: Number(row.home_lat), lng: Number(row.home_lng) }
              : null
          // Straight line from the studio, when the space has one (none when home-only).
          let distance: number | null = null
          if (point && row.address_line) {
            const origin = await geocodeAddress(
              formatClinicGeocodeAddress({
                line: String(row.address_line),
                number: row.address_number ? String(row.address_number) : undefined,
                district: row.district ? String(row.district) : undefined,
                city: row.city ? String(row.city) : undefined,
                state: row.state ? String(row.state) : undefined,
                postalCode: row.postal_code ? String(row.postal_code) : undefined,
              }),
            ).catch(() => null)
            if (origin) distance = distanceMeters(origin, point)
          }
          const map = point
            ? `https://maps.google.com/?q=${point.lat},${point.lng}`
            : `https://maps.google.com/?q=${encodeURIComponent(address)}`
          const fee = Number(row.home_fee_cents ?? 0)
          const price =
            row.price_type === 'quote'
              ? `A combinar${fee ? ` + deslocamento ${money(fee)}` : ''}`
              : `${money(row.price_cents)}${fee ? ` (já com ${money(fee)} de deslocamento)` : ''}`
          const panel = row.share_code
            ? `https://app.luminix.beauty/c/${encodeURIComponent(String(row.share_code))}`
            : 'https://app.luminix.beauty'
          const lines = [
            `🏠 *Novo pedido de atendimento em domicílio*`,
            '',
            `👤 *Cliente:* ${row.client}`,
            ...(row.contact_phone ? [`📞 *WhatsApp:* ${brPhone(row.contact_phone)}`] : []),
            `💆 *Serviço:* ${row.service}`,
            `📅 *Quando:* ${when(row.starts_at)}`,
            ...(row.professional ? [`👩‍⚕️ *Com:* ${row.professional}`] : []),
            `💰 *Valor:* ${price}`,
            '',
            `📍 *Endereço:* ${address}`,
            ...(distance != null
              ? [`🧭 *Distância:* ${distanceText(distance)} do espaço (em linha reta)`]
              : []),
            `🗺️ *Mapa:* ${map}`,
            '',
            'Responda aqui:',
            `✅ *ACEITO ${code}* para aprovar (a cliente é avisada)`,
            `❌ *RECUSO ${code}* para recusar`,
            '',
            `Ou abra o painel: ${panel}`,
          ]
          return {
            number,
            text: lines.join('\n'),
            buttons: [
              { id: `aceito ${code}`, label: 'Aceitar ✅' },
              { id: `recuso ${code}`, label: 'Recusar ❌' },
            ],
          }
        },
      }))
    },
  )
}

// A gift paid by the space's own Pix (ADR-049): the owner checks the bank and answers here.
export async function giftChecks(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  return withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'agenda:manage',
    async (conn, tenant) => {
      const owner = await ownerPhone(conn, tenant.clinicId)
      if (!owner) return []
      const rows = (
        await conn.query(
          `SELECT g.id, g.amount_cents, g.recipient_name, g.reported_at,
                  c.display_name AS buyer, coalesce(p.name, s.name) AS item
             FROM luminix.package_gifts g
             JOIN luminix.clinic_clients c ON c.clinic_id = g.clinic_id AND c.id = g.buyer_client_id
             LEFT JOIN luminix.service_packages p
               ON p.clinic_id = g.clinic_id AND p.id = g.package_id
             LEFT JOIN luminix.services s ON s.clinic_id = g.clinic_id AND s.id = g.service_id
            WHERE g.clinic_id = $1 AND g.direct_pix AND g.status = 'awaiting'
              AND g.reported_at IS NOT NULL AND g.disputed_at IS NULL`,
          [tenant.clinicId],
        )
      ).rows
      return rows.map((row) => {
        const code = String(row.id).slice(0, 8)
        const params = [
          String(row.buyer),
          String(row.item),
          String(row.recipient_name),
          money(row.amount_cents),
          code,
        ]
        const message: Message = {
          number: owner,
          text: `🎁 *Presente pago por Pix*\n\n${params[0]} informou o pagamento de um presente.\n\n*Presente:* ${params[1]}\n*Para:* ${params[2]}\n*Valor:* ${params[3]}\n\nConfira na sua conta e responda:\n✅ *RECEBI ${code}* (o link do presente é liberado)\n❌ *NAO RECEBI ${code}*`,
          buttons: [
            { id: `recebi ${code}`, label: 'Recebi ✅' },
            { id: `nao recebi ${code}`, label: 'Não localizado' },
          ],
        }
        return {
          // A new report after "não localizei" warns again.
          key: `gift-reported:${row.id}:${new Date(String(row.reported_at)).getTime()}`,
          message,
        }
      })
    },
  )
}

// The rule says a Pix deposit goes back, and only the space can send it. Free text: not for the
// official number, which needs an approved template (the panel always shows it).
export async function depositReturns(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  if (channel.official) return []
  return withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'agenda:manage',
    async (conn, tenant) => {
      const number = await ownerPhone(
        conn,
        tenant.clinicId,
        channel.open ? undefined : channel.phones,
      )
      if (!number) return []
      const rows = (
        await conn.query(
          `SELECT a.id, a.starts_at, a.deposit_return_cents, s.name AS service,
                  c.display_name AS client
             FROM luminix.appointments a
             JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
             JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
            WHERE a.clinic_id = $1 AND a.deposit_return_cents IS NOT NULL
              AND a.deposit_returned_at IS NULL AND a.updated_at > now() - interval '3 days'`,
          [tenant.clinicId],
        )
      ).rows
      return rows.map((row) => ({
        key: `deposit-return:${row.id}`,
        message: {
          number,
          text: `↩️ *Devolver sinal*\n\nPela sua regra, ${money(row.deposit_return_cents)} voltam para ${row.client}.\n${row.service} · ${when(row.starts_at)}\n\nFaça o Pix e marque “Já devolvi” no Início do painel.`,
        },
      }))
    },
  )
}

// Art made in the panel goes to the space owner as soon as it is ready, through the support
// number. Sending it to her is not publishing it: approval stays in the panel.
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
      const number = await ownerPhone(
        conn,
        tenant.clinicId,
        support.open ? undefined : support.phones,
      )
      if (!number) return []
      const rows = (
        await conn.query(
          `SELECT g.id, g.final_key, art.title, art.caption FROM luminix.marketing_creatives art
           JOIN luminix.marketing_generations g ON g.clinic_id = art.clinic_id AND g.creative_id = art.id
           WHERE art.clinic_id = $1 AND art.status <> 'archived' AND g.status IN ('ready', 'attention')
             AND g.updated_at > now() - interval '24 hours'
             -- Asked by WhatsApp: it already came back there.
             AND NOT EXISTS (SELECT 1 FROM luminix.whatsapp_art_requests w
               WHERE w.clinic_id = g.clinic_id AND w.generation_id = g.id)`,
          [tenant.clinicId],
        )
      ).rows
      return rows
        .filter((row) => String(row.final_key ?? '').startsWith(tenant.clinicId + '/marketing/'))
        .map((row) => ({
          key: `art:${tenant.clinicId}:${row.id}`,
          message: async () => ({
            number,
            text: `🎨 Sua arte "${row.title}" está pronta!\n\nAjuste ou aprove em Marketing no painel.`,
            imageUrl: await r2MarketingStorage.url(String(row.final_key)),
            // The caption goes alone, to paste or forward as it is.
            then: row.caption ? [{ number, text: String(row.caption).slice(0, 2000) }] : undefined,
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
      const number = await ownerPhone(
        conn,
        tenant.clinicId,
        support.open ? undefined : support.phones,
      )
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
        `📊 *${row.space}* · resumo de ${row.month}`,
        `✅ Atendimentos concluídos: ${row.completed}`,
        `📈 Entradas: ${money(row.income)}`,
        `📉 Saídas: ${money(row.expense)}`,
        `💰 Resultado: ${money(Number(row.income) - Number(row.expense))}`,
        `💕 Clientes novas: ${row.clients}`,
        'Detalhes em https://app.luminix.beauty',
      ].join('\n')
      return [{ key: `report:${tenant.clinicId}:${row.month}`, message: { number, text } }]
    },
  )
}

// Boas-vindas (ADR-052 §6): a record the team created in the last day, with the client's WhatsApp
// consent and not linked to an account yet. The invite link (ADR-050) is created only when the
// message goes out; the same record always gets the same link.
export async function welcomeNotices(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  const rows = await withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'client:read',
    async (conn, tenant) =>
      (
        await conn.query(
          `SELECT c.id, c.contact_phone, c.display_name, cl.name AS space,
             c.client_profile_id IS NULL AS invite,
             CASE WHEN pr.public_enabled THEN cl.slug END AS slug
           FROM luminix.clinic_clients c
           JOIN luminix.clinics cl ON cl.id = c.clinic_id
           LEFT JOIN luminix.clinic_profiles pr ON pr.clinic_id = c.clinic_id
           WHERE c.clinic_id = $1 AND c.status = 'active'
             -- A record the team created (invite link) or the client's own sign-up at the space.
             AND (c.client_profile_id IS NULL OR c.source = 'client_app')
             AND c.client_removed_at IS NULL
             AND c.whatsapp_opt_in_at > now() - interval '24 hours'
             AND (CASE WHEN $2::text[] IS NULL THEN c.whatsapp_opt_in_at IS NOT NULL ELSE c.contact_phone = ANY($2::text[]) END)`,
          [tenant.clinicId, phoneFilter(channel)],
        )
      ).rows,
    { guardWrites: true },
  )
  return rows
    .filter((row) => row.invite || !channel.official || linkTemplatesReady())
    .map((row) => ({
      key: `welcome:${clinicId}:${row.id}`,
      message: async () => {
        if (!row.invite) {
          // She signed up herself: no invite to issue, only the way to follow and book at the space.
          const space = String(row.space)
          const slug = row.slug ? String(row.slug) : undefined
          if (channel.official && !slug) throw new Error('Space site unavailable')
          const site = slug
            ? `https://luminix.beauty/c/${encodeURIComponent(slug)}`
            : 'https://luminix.beauty/cliente'
          return {
            number: String(row.contact_phone).slice(1),
            text: `✨ *${space}*\n\nSeu cadastro foi concluído!\n\nPelo site do espaço você acompanha seus agendamentos e agenda novos horários:\n${site}\n\nPara agendar por aqui, é só responder esta mensagem.`,
            ...(channel.official && {
              template: { name: 'boas_vindas_cadastro', params: [space], url: slug ?? '' },
            }),
          }
        }
        const { token, record, level, hidden } = await withClinicTransaction(
          pool,
          identityId,
          clinicId,
          'client:manage',
          async (conn, tenant) => {
            const invite = String(
              (
                await conn.query('SELECT luminix.staff_invite_client($1, $2, $3) AS token', [
                  tenant.clinicId,
                  row.id,
                  newGiftToken(),
                ])
              ).rows[0]?.token,
            )
            // What the team already recorded decides what the message promises.
            const known = (
              await conn.query(
                `SELECT luminix.staff_client_anamnesis($1, $2) AS record,
                        luminix.clinic_anamnesis_level($1) AS level,
                        luminix.clinic_anamnesis_settings($1) AS settings`,
                [tenant.clinicId, row.id],
              )
            ).rows[0] as {
              record: { answers?: Record<string, unknown> } | null
              level: number
              settings: { hidden?: string[] } | null
            }
            return {
              token: invite,
              record: known.record,
              level: Number(known.level ?? 1),
              hidden: known.settings?.hidden ?? [],
            }
          },
        )
        const url = inviteLinkUrl(token)
        if (!url) throw new Error('Invite link unavailable')
        const space = String(row.space)
        // First name only: the record may say "Amélia dos bolos", as saved on the owner's phone.
        const first = inviteFirstName(String(row.display_name))
        const missing = record ? missingKeys(level, record.answers ?? {}, hidden).length : null
        const intro =
          missing === null
            ? 'Na sua área você acompanha seus horários e preenche sua ficha:'
            : missing === 0
              ? 'Sua ficha já foi preenchida com a nossa equipe ✅\n\nConfirme seu cadastro e acesse sua área, onde você acompanha seus horários (se faltar algo, como a foto, você completa por lá):'
              : 'Sua ficha foi começada com a nossa equipe. Confirme seu cadastro e complete o que falta na sua área, onde você também acompanha seus horários:'
        return {
          number: String(row.contact_phone).slice(1),
          text: `✨ *${space}*\n\n${first ? `Oi, ${first}! ` : ''}Seu cadastro foi criado!\n\n${intro}\n${url}\n\nPara agendar por aqui, é só responder esta mensagem.`,
          ...(channel.official && {
            template: { name: 'boas_vindas_espaco', params: [space], url: token },
          }),
        }
      },
    }))
}

/** Happy birthday on the day, for clients who accepted messages (the space switched it on). */
export async function birthdayNotices(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
): Promise<Notice[]> {
  const rows = await query(pool, 'SELECT * FROM luminix.birthday_due() WHERE clinic_id = $1', [
    clinicId,
  ])
  return rows
    .filter((row) => row.send_whatsapp && allows(channel, String(row.phone).slice(1)))
    .map((row) => {
      const space = String(row.clinic_name)
      const first = String(row.client_name).trim().split(/\s+/)[0]!
      // Where the voucher can leave on its own, the greeting is only a greeting.
      const apart = !channel.official || clientTemplatesReady()
      return {
        key: `birthday:${clinicId}:${row.client_id}:${new Date().getFullYear()}`,
        // The voucher is only issued when the message is actually going out.
        message: async () => {
          const voucher = await automaticVoucher(pool, clinicId, String(row.client_id), 'birthday')
          const gift = voucher ? voucherLine(voucher) : 'Um carinho do nosso espaço para você.'
          return {
            number: String(row.phone).slice(1),
            text: `🎂 *${space}*\n\nOi, ${first}! Hoje o dia é todo seu: a equipe *${space}* te deseja um feliz aniversário e um dia repleto de amor, carinho e boas surpresas. 💕`,
            ...(channel.official && {
              template: apart
                ? { name: 'parabens_cliente', params: [first, space] }
                : { name: 'feliz_aniversario', params: [space, first, gift] },
            }),
          }
        },
        sent: async () => {
          await query(pool, 'SELECT luminix.claim_birthday_greeting($1, $2, $3)', [
            clinicId,
            row.client_id,
            'whatsapp',
          ])
        },
      }
    })
}

async function query(pool: TenantPool, sql: string, values: unknown[] = []) {
  const connection = await pool.connect()
  try {
    return (await connection.query(sql, values)).rows
  } finally {
    connection.release()
  }
}

// A few per pass, so a space never fires a burst of messages Meta would read as spam.
const perPass = 3

/** "Sentimos sua falta" to who stopped coming. */
export async function winbackNotices(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
): Promise<Notice[]> {
  if (channel.official && !clientTemplatesReady()) return []
  const rows = await query(pool, 'SELECT * FROM luminix.winback_due() WHERE clinic_id = $1', [
    clinicId,
  ])
  return rows
    .filter((row) => row.send_whatsapp && allows(channel, String(row.phone).slice(1)))
    .slice(0, perPass)
    .map((row) => {
      const space = String(row.clinic_name)
      const first = String(row.client_name).trim().split(/\s+/)[0]!
      const site =
        row.public_enabled && row.slug ? `https://luminix.beauty/c/${String(row.slug)}` : null
      return {
        key: `winback:${clinicId}:${row.client_id}:${new Date().toISOString().slice(0, 7)}`,
        message: async () => {
          await automaticVoucher(pool, clinicId, String(row.client_id), 'winback')
          return {
            number: String(row.phone).slice(1),
            text: [
              `💕 *${space}*`,
              `Oi, ${first}! Faz um tempinho que a gente não se vê e bateu saudade. Que tal reservar um momento só seu?`,
              site ?? 'É só responder esta mensagem.',
            ].join('\n\n'),
            ...(channel.official && {
              template: { name: 'saudade_cliente', params: [first, space] },
            }),
          }
        },
        sent: async () => {
          await query(pool, 'SELECT luminix.claim_winback_message($1, $2, $3)', [
            clinicId,
            row.client_id,
            'whatsapp',
          ])
        },
      }
    })
}

/** The voucher in a message of its own, right after the greeting (or when issued by hand). */
export async function voucherNotices(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  if (channel.official && !clientTemplatesReady()) return []
  const rows = await query(pool, 'SELECT * FROM luminix.voucher_messages_due($1)', [clinicId])
  if (!rows.length) return []
  // The space's public site; without one the button opens the client area.
  const slug = await withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'client:read',
    async (conn, tenant) => {
      const row = (
        await conn.query(
          `SELECT cl.slug FROM luminix.clinics cl
             JOIN luminix.clinic_profiles pr ON pr.clinic_id = cl.id AND pr.public_enabled
            WHERE cl.id = $1`,
          [tenant.clinicId],
        )
      ).rows[0]
      return row?.slug ? String(row.slug) : undefined
    },
  )
  const site = slug
    ? `https://luminix.beauty/c/${encodeURIComponent(slug)}`
    : 'https://luminix.beauty/cliente'
  return rows
    .filter((row) => allows(channel, String(row.phone).slice(1)))
    .slice(0, perPass)
    .map((row) => {
      const space = String(row.clinic_name)
      const first = String(row.client_name).trim().split(/\s+/)[0]!
      const detail = voucherDetail({
        type: row.discount_type as 'percent' | 'fixed' | 'service',
        value: Number(row.discount_value),
        serviceName: row.service_name ? String(row.service_name) : null,
        expiresOn:
          row.expires_on instanceof Date
            ? row.expires_on.toISOString().slice(0, 10)
            : String(row.expires_on),
      })
      const note = String(row.note ?? '').trim()
      return {
        key: `voucher:${row.voucher_id}`,
        message: {
          number: String(row.phone).slice(1),
          text: [
            `🎁 *${space}*`,
            `${first}, você recebeu um voucher: *${detail}*.`,
            note,
            `Escolha seu horário e use seu voucher: ${site}`,
          ]
            .filter(Boolean)
            .join('\n\n'),
          ...(channel.official && {
            template: {
              // The version with the button, once the `_link` templates are switched on.
              name: linkTemplatesReady() ? 'voucher_cliente_link' : 'voucher_cliente',
              params: [first, space, detail, note || 'Esperamos você!'],
              ...(linkTemplatesReady() && { url: slug ?? '_area' }),
            },
          }),
        },
      }
    })
}

/**
 * The opening line of the maintenance reminder, by kind of service (same groups as
 * luminix.default_maintenance_days). It is a variable of the `lembrete_manutencao` template.
 */
export function maintenanceLine(service: string): string {
  const n = service.toLowerCase()
  if (/lifting|permanente de c[ií]lio/.test(n))
    return 'Seu lash lifting já está pedindo renovação. 👁️'
  if (/unha|manicure|pedicure|esmalta|alongamento|fibra de vidro|blindagem|nail|gel/.test(n))
    return 'Suas unhas já estão pedindo manutenção. 💅'
  if (/c[ií]lio|lash|fio a fio|volume russo/.test(n))
    return 'Seus cílios já estão prontos para a manutenção. 👁️'
  if (/sobrancelha|brow|henna/.test(n))
    return 'Suas sobrancelhas já estão pedindo um novo design. ✨'
  if (/laser/.test(n)) return 'Chegou a hora da próxima sessão de laser. ✨'
  if (/depila|cera|virilha|bu[çc]o|axila|perna/.test(n))
    return 'Chegou a hora de renovar a depilação. ✨'
  if (/barba/.test(n)) return 'Sua barba já está pedindo um trato. 💈'
  if (/progressiva|alisamento|selagem|botox capilar|relaxamento/.test(n))
    return 'Seu cabelo já está pedindo um novo tratamento. 💆‍♀️'
  if (/mecha|luzes|balayage|iluminad|platinad/.test(n))
    return 'Suas mechas já estão pedindo um retoque. 💇‍♀️'
  if (/colora[çc][ãa]o|tintura|raiz|retoque|tonaliza/.test(n))
    return 'Sua raiz já está pedindo retoque. 💇‍♀️'
  if (/corte|degrad|fade/.test(n)) return 'Seu corte já está pedindo manutenção. ✂️'
  if (/limpeza de pele/.test(n)) return 'Sua pele já está pronta para uma nova limpeza. 🧖‍♀️'
  return 'Chegou a hora da sua manutenção. ✨'
}

// The official number is shared by every space and has a low daily limit: a ceiling for all of
// them together, on top of the 10 per space in luminix.maintenance_due.
const maintenanceDailyLimit = () =>
  Math.max(0, Number(process.env.WHATSAPP_MAINTENANCE_DAILY_LIMIT ?? 40) || 0)

/** "Hora da manutenção": X days after the last visit of a service, with no booking ahead. */
export async function maintenanceNotices(
  pool: TenantPool,
  channel: Channel,
  clinicId: string,
): Promise<Notice[]> {
  const limit = maintenanceDailyLimit()
  if (!limit) return []
  const rows = await query(pool, 'SELECT * FROM luminix.maintenance_due($1, $2)', [clinicId, limit])
  return rows
    .filter((row) => allows(channel, String(row.phone).slice(1)))
    .slice(0, perPass)
    .map((row) => {
      const space = String(row.clinic_name)
      const first = String(row.client_name).trim().split(/\s+/)[0]!
      const service = String(row.service_name)
      const days = String(row.days)
      const line = maintenanceLine(service)
      // The button opens the space's site; without one, the client area.
      const slug = row.public_enabled && row.slug ? String(row.slug) : undefined
      const site = slug
        ? `https://luminix.beauty/c/${encodeURIComponent(slug)}`
        : 'https://luminix.beauty/cliente'
      return {
        key: `maintenance:${row.appointment_id}`,
        message: {
          number: String(row.phone).slice(1),
          text: [
            `✨ *${space}*`,
            `Oi, ${first}! ${line}`,
            `Já faz ${days} dias desde o seu atendimento de ${service}. Que tal garantir o próximo horário?`,
            `📅 Agende aqui: ${site}`,
          ].join('\n\n'),
          ...(channel.official && {
            template: {
              name: 'lembrete_manutencao',
              params: [first, line, days, service, space],
              url: slug ?? '_area',
            },
          }),
        },
        sent: async () => {
          await query(pool, 'SELECT luminix.claim_maintenance_message($1, $2, $3, $4)', [
            clinicId,
            row.client_id,
            row.appointment_id,
            'whatsapp',
          ])
        },
      }
    })
}
