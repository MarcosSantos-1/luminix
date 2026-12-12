import type { SqlConnection } from '../../shared/database/migrations.js'
import { newLinkToken } from '../client/appointment-links.js'
import { paymentLinkUrl } from '../client/payment-links.js'
import { zonedLocalToUtc } from '../operations/routes.js'
import { digest, type Message } from './provider.js'

// Agendamento pela conversa (ADR-052 §6): espaço → serviço → dia → horário → confirmar.
// Only a person with an active record in the space under the same phone books here. Free times
// are the public ones of the site (same rules); the booking goes through
// luminix.whatsapp_book_appointment (same lock and conflict check as the site). Menus are
// numbered in the text, so they work on any provider; the official number also gets lists.

const zone = 'America/Sao_Paulo'
const MAX = 10

type Step = 'space' | 'service' | 'day' | 'time' | 'confirm'
type Service = {
  id: string
  name: string
  priceCents: number | null
  priceType: string
  promoPriceCents: number | null
}
type State = {
  clinicId: string | null
  step: Step
  data: {
    spaces?: { id: string; name: string }[]
    services?: Service[]
    service?: Service
    days?: { date: string; count: number }[]
    date?: string
    times?: string[]
    time?: string
    /** Last inbound message handled: providers deliver the same event again. */
    last?: string
  }
}
type Availability = {
  durationMinutes: number
  lastDate: string | null
  slots: Record<string, string[]>
  ends?: Record<string, Record<string, string>>
}

export type BookingChatDeps = {
  db: SqlConnection
  /** GET on the API itself (public catalog and free times), with the chat's own rate budget. */
  get: (url: string, query: Record<string, string>, chat: string) => Promise<unknown | null>
  now?: () => Date
}

export type BookingChatInput = {
  /** The spaces this channel books for: its own, or those configured on the shared number. */
  clinics: string[]
  /** Shared number: the person picks among her spaces; a space's own number: that one only. */
  shared: boolean
  number: string
  text: string
  /** Provider id of the inbound message. */
  messageId: string
}

const START =
  /^(oi|ola|olá|bom dia|boa tarde|boa noite|agendar|marcar|agendamento|quero agendar|quero marcar|horario|horário|menu)\b/
const EXIT = /^(sair|cancelar|parar|encerrar)$/

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[*.!?]/g, '')
    .trim()

/** Brazilian mobiles may arrive without the ninth digit; records keep it. */
export function recordPhone(number: string) {
  return '+' + number.replace(/^55(\d{2})([6-9]\d{7})$/, '55$19$2')
}

export const chatKey = (input: Pick<BookingChatInput, 'shared' | 'clinics' | 'number'>) =>
  digest(
    'booking:' + (input.shared ? 'shared' : input.clinics[0]) + ':' + recordPhone(input.number),
  ).toString('hex')

const money = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const priceLabel = (s: Service) =>
  s.priceType === 'quote' || s.priceCents == null
    ? 'a combinar'
    : (s.priceType === 'from' ? 'a partir de ' : '') + money(s.promoPriceCents ?? s.priceCents)

function dayLabel(date: string) {
  const at = new Date(`${date}T12:00:00Z`)
  const week = at
    .toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' })
    .replace('.', '')
  return `${week} ${date.slice(8, 10)}/${date.slice(5, 7)}`
}

function localToday(now: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(now)
}

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

/** Numbered menu in the text, plus the same options as a pick list. */
function menu(
  number: string,
  intro: string,
  rows: { title: string; description?: string }[],
  button: string,
  outro = 'Responda com o número. Para sair, escreva *sair*.',
): Message {
  const shown = rows.slice(0, MAX)
  return {
    number,
    text: `${intro}\n\n${shown.map((row, i) => `*${i + 1}.* ${row.title}${row.description ? ` · ${row.description}` : ''}`).join('\n')}\n\n${outro}`,
    list: {
      button,
      rows: shown.map((row, i) => ({
        id: String(i + 1),
        title: row.title,
        ...(row.description && { description: row.description }),
      })),
    },
  }
}

const pick = (text: string, size: number) => {
  const n = /^(\d{1,2})$/.exec(text)?.[1]
  const index = n ? Number(n) - 1 : -1
  return index >= 0 && index < size ? index : -1
}

export async function bookingChat(
  deps: BookingChatDeps,
  input: BookingChatInput,
): Promise<Message | null> {
  if (!input.clinics.length) return null
  const { db } = deps
  const now = deps.now?.() ?? new Date()
  const number = input.number
  const phone = recordPhone(number)
  const key = chatKey(input)
  const text = plain(input.text)

  const save = (clinicId: string | null, step: Step, data: State['data']) =>
    db.query('SELECT luminix.save_whatsapp_chat($1, $2, $3, $4)', [
      key,
      clinicId,
      step,
      JSON.stringify({ ...data, last: input.messageId }),
    ])
  const clear = () => db.query('SELECT luminix.clear_whatsapp_chat($1)', [key])
  const record = async (clinicId: string) =>
    (await db.query('SELECT * FROM luminix.whatsapp_client_record($1, $2)', [clinicId, phone]))
      .rows[0] as
      | {
          client_id: string
          first_name: string
          clinic_name: string
          slug: string | null
          paused: boolean
        }
      | undefined

  const state = (await db.query('SELECT luminix.read_whatsapp_chat($1) AS chat', [key])).rows[0]
    ?.chat as State | null

  if (state?.data.last === input.messageId) return null

  if (EXIT.test(text)) {
    if (!state) return null
    await clear()
    return {
      number,
      text: 'Tudo bem! Quando quiser agendar, é só mandar uma mensagem por aqui. 💕',
    }
  }

  // Services of one space (first step once the space is known).
  async function services(clinicId: string): Promise<Message> {
    const found = await record(clinicId)
    if (!found) {
      await clear()
      return {
        number,
        text: 'Não encontrei seu cadastro nesse espaço. Fale com a equipe para agendar.',
      }
    }
    if (found.paused || !found.slug) {
      await clear()
      return {
        number,
        text: `O agendamento online do *${found.clinic_name}* está indisponível agora. Escreva aqui o serviço e o dia que você procura para a equipe atender.`,
      }
    }
    const catalog = (await deps.get(
      `/public/clinics/${encodeURIComponent(found.slug)}`,
      {},
      key,
    )) as {
      clinic?: { services?: Service[] }
    } | null
    const list = (catalog?.clinic?.services ?? []).slice(0, MAX)
    if (!list.length) {
      await clear()
      return { number, text: 'Este espaço ainda não tem serviços para agendar por aqui.' }
    }
    await save(clinicId, 'service', { services: list })
    return menu(
      number,
      `Oi, ${found.first_name}! ✨ Qual serviço você quer agendar no *${found.clinic_name}*?`,
      list.map((s) => ({ title: s.name, description: priceLabel(s) })),
      'Ver serviços',
    )
  }

  // Next days with free times (up to 7, within three weeks and the booking window).
  async function days(clinicId: string, service: Service): Promise<Message> {
    const found = await record(clinicId)
    if (!found?.slug) return services(clinicId)
    const open: { date: string; count: number }[] = []
    const today = localToday(now)
    for (let i = 0; i < 21 && open.length < 7; i += 1) {
      const date = addDays(today, i)
      const free = (await deps.get(
        `/client/public/${encodeURIComponent(found.slug)}/availability`,
        { serviceId: service.id, date },
        key,
      )) as Availability | null
      if (!free) break
      const count = new Set(Object.values(free.slots ?? {}).flat()).size
      if (count) open.push({ date, count })
      if (free.lastDate && date >= free.lastDate) break
    }
    if (!open.length) {
      await save(clinicId, 'service', { services: (state?.data.services ?? []) as Service[] })
      return {
        number,
        text: `Não encontrei horários livres para *${service.name}* nas próximas semanas. Escolha outro serviço (responda com o número) ou escreva *sair*.`,
      }
    }
    await save(clinicId, 'day', { service, days: open })
    return menu(
      number,
      `*${service.name}* 💆 Qual dia fica melhor?`,
      open.map((d) => ({
        title: dayLabel(d.date),
        description: d.count === 1 ? '1 horário' : `${d.count} horários`,
      })),
      'Ver dias',
    )
  }

  async function availability(clinicId: string, service: Service, date: string) {
    const found = await record(clinicId)
    if (!found?.slug) return null
    return (await deps.get(
      `/client/public/${encodeURIComponent(found.slug)}/availability`,
      { serviceId: service.id, date },
      key,
    )) as Availability | null
  }

  async function times(clinicId: string, service: Service, date: string): Promise<Message> {
    const free = await availability(clinicId, service, date)
    const all = [...new Set(Object.values(free?.slots ?? {}).flat())].sort()
    if (!all.length) return days(clinicId, service)
    // More than ten: spread over the day so mornings and evenings both show up.
    const shown =
      all.length <= MAX
        ? all
        : Array.from(
            { length: MAX },
            (_, i) => all[Math.round((i * (all.length - 1)) / (MAX - 1))]!,
          )
    await save(clinicId, 'time', { service, date, times: all })
    return menu(
      number,
      `${dayLabel(date)} · *${service.name}*\nEscolha o horário:`,
      shown.map((time) => ({ title: time })),
      'Ver horários',
      `Responda com o número${all.length > MAX ? ' ou digite outro horário livre (ex.: 15:30)' : ''}. Para sair, escreva *sair*.`,
    )
  }

  async function confirm(
    clinicId: string,
    service: Service,
    date: string,
    time: string,
  ): Promise<Message> {
    const found = await record(clinicId)
    await save(clinicId, 'confirm', { service, date, time })
    return {
      number,
      text: `Confere? 💖\n\n🏠 ${found?.clinic_name ?? ''}\n💆 ${service.name} · ${priceLabel(service)}\n📅 ${dayLabel(date)} às ${time}\n\nResponda *1* para confirmar ou *2* para escolher outro horário.`,
      buttons: [
        { id: '1', label: 'Confirmar ✅' },
        { id: '2', label: 'Outro horário' },
      ],
    }
  }

  async function book(
    clinicId: string,
    service: Service,
    date: string,
    time: string,
  ): Promise<Message> {
    const found = await record(clinicId)
    const free = await availability(clinicId, service, date)
    const agenda = Object.entries(free?.slots ?? {}).find(([, list]) => list.includes(time))
    if (!found || !free || !agenda) {
      const again = await times(clinicId, service, date)
      return { ...again, text: `Esse horário acabou de ser ocupado. 😕\n\n${again.text}` }
    }
    const [professional] = agenda
    const startsAt = zonedLocalToUtc(`${date}T${time}`, zone)
    const pausedEnd = free.ends?.[professional]?.[time]
    const endsAt = pausedEnd
      ? zonedLocalToUtc(`${date}T${pausedEnd}`, zone)
      : new Date(startsAt.getTime() + Number(free.durationMinutes) * 60_000)
    let booked: { id: string; status: string; depositCents: number | null }
    try {
      booked = (
        await db.query(
          'SELECT luminix.whatsapp_book_appointment($1, $2, $3, $4, $5, $6, $7) AS booked',
          [
            clinicId,
            found.client_id,
            phone,
            service.id,
            professional || null,
            startsAt.toISOString(),
            endsAt.toISOString(),
          ],
        )
      ).rows[0]?.booked as typeof booked
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code === '23P01') {
        const again = await times(clinicId, service, date)
        return { ...again, text: `Esse horário acabou de ser ocupado. 😕\n\n${again.text}` }
      }
      await clear()
      const reason = (error as Error).message
      if (code === '55000' && /Service audience/.test(reason))
        return {
          number,
          text: 'Esse serviço não é realizado para o seu sexo biológico neste espaço. Quer escolher outro?',
        }
      if (code === '55000' && /Client sex/.test(reason))
        return {
          number,
          text: `Para esse serviço precisamos da sua ficha preenchida. Complete em https://luminix.beauty/c/${found.slug}/servicos`,
        }
      if (code === '55000' && /Deposit/.test((error as Error).message))
        return {
          number,
          text: `Esse serviço pede sinal e o espaço ainda não recebe por aqui. Agende pela página: https://luminix.beauty/c/${found.slug}/servicos`,
        }
      if (code === '55000')
        return {
          number,
          text: 'O agendamento online deste espaço está pausado. Fale com a equipe por aqui.',
        }
      throw error
    }
    await clear()
    const when = `${dayLabel(date)} às ${time}`
    if (booked.depositCents) {
      const { token, hash } = newLinkToken()
      const issued = (
        await db.query('SELECT luminix.issue_payment_link($1, $2, $3) AS issued', [
          clinicId,
          booked.id,
          hash,
        ])
      ).rows[0]?.issued
      const url = issued ? paymentLinkUrl(token) : null
      return {
        number,
        text: `Reservado! ✨\n\n💆 ${service.name}\n📅 ${when}\n\nPara garantir o horário, falta o sinal de *${money(booked.depositCents)}*.${url ? `\nPague aqui: ${url}` : ''}`,
      }
    }
    return {
      number,
      text:
        booked.status === 'confirmed'
          ? `Agendado! ✨\n\n💆 ${service.name}\n📅 ${when}\n\nTe esperamos! Se precisar mudar, é só falar por aqui. 💕`
          : `Pedido enviado! ✨\n\n💆 ${service.name}\n📅 ${when}\n\nO espaço vai confirmar e você recebe o aviso por aqui. 💕`,
    }
  }

  // Start: any message from someone with a record (and no conversation going on).
  async function start(): Promise<Message | null> {
    let spaces: { id: string; name: string }[]
    if (input.shared) {
      spaces = (
        await db.query('SELECT * FROM luminix.whatsapp_spaces_for_phone($1, $2::uuid[])', [
          phone,
          input.clinics,
        ])
      ).rows.map((row) => ({ id: String(row.clinic_id), name: String(row.name) }))
    } else {
      const own = await record(input.clinics[0]!)
      spaces = own ? [{ id: input.clinics[0]!, name: own.clinic_name }] : []
    }
    if (!spaces.length) return null
    if (spaces.length === 1) return services(spaces[0]!.id)
    const shown = spaces.slice(0, MAX)
    await save(null, 'space', { spaces: shown })
    return menu(
      number,
      'Oi! ✨ Em qual espaço você quer agendar?',
      shown.map((s) => ({ title: s.name })),
      'Ver espaços',
    )
  }

  if (!state) return text === '' ? null : start()
  if (START.test(text)) return start()

  const data = state.data
  const clinicId = state.clinicId
  switch (state.step) {
    case 'space': {
      const index = pick(text, data.spaces?.length ?? 0)
      if (index < 0) return start()
      return services(data.spaces![index]!.id)
    }
    case 'service': {
      const index = pick(text, data.services?.length ?? 0)
      if (index < 0 || !clinicId) return clinicId ? services(clinicId) : start()
      return days(clinicId, data.services![index]!)
    }
    case 'day': {
      const index = pick(text, data.days?.length ?? 0)
      if (index < 0 || !clinicId || !data.service)
        return clinicId && data.service ? days(clinicId, data.service) : start()
      return times(clinicId, data.service, data.days![index]!.date)
    }
    case 'time': {
      if (!clinicId || !data.service || !data.date) return start()
      const all = data.times ?? []
      const shown =
        all.length <= MAX
          ? all
          : Array.from(
              { length: MAX },
              (_, i) => all[Math.round((i * (all.length - 1)) / (MAX - 1))]!,
            )
      const typed = /^(\d{1,2})[:h](\d{2})$/.exec(text)
      const time = typed
        ? `${typed[1]!.padStart(2, '0')}:${typed[2]}`
        : shown[pick(text, shown.length)]
      if (!time || !all.includes(time)) return times(clinicId, data.service, data.date)
      return confirm(clinicId, data.service, data.date, time)
    }
    case 'confirm': {
      if (!clinicId || !data.service || !data.date || !data.time) return start()
      if (text === '1' || text === 'confirmar' || text === 'sim')
        return book(clinicId, data.service, data.date, data.time)
      return times(clinicId, data.service, data.date)
    }
  }
}
