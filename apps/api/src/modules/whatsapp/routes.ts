import type { FastifyInstance, FastifyReply } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import {
  createAuthorizedRoute,
  clinicRefParams,
  type Authenticate,
} from '../../shared/tenant/authorized-route.js'
import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import { uuidSchema } from '../../shared/tenant/route-helpers.js'
import { r2MarketingStorage } from '../marketing/engine/storage.js'
import { cloud, cloudWebhook, phoneKey } from './cloud.js'
import {
  clientChip,
  fromZapster,
  mediaFromZapster,
  shapeOf,
  zapster,
  type ZapsterEvent,
} from './zapster.js'
import { ownerPhoto, type Photo } from './before-after.js'
import { parseAction, runAction } from './actions.js'
import { agendaNotices, ownerAgenda } from './agenda.js'
import {
  artNotices,
  clientNotices,
  completedNotices,
  depositChecks,
  giftChecks,
  depositMissing,
  giftMissing,
  depositReturns,
  homeRequests,
  reportNotices,
  welcomeNotices,
  birthdayNotices,
  voucherNotices,
  winbackNotices,
  maintenanceNotices,
  markVisitMessage,
  visitMessage,
  issueConfirmToken,
  type VisitMessageKind,
} from './notices.js'
import { supportAi, type SupportAnswer } from './support-ai.js'
import { humanPace, sleep } from './human.js'
import { bookingChat, type BookingChatDeps } from './booking-chat.js'
import {
  artDeliveries,
  ownedSpaces,
  adjustArt,
  ownerArt,
  ownerArtKey,
  type OwnerArtDeps,
  type OwnerSpace,
} from './owner-art.js'
import { marketingConfig } from '../marketing/engine/config.js'
import { platformAlertEmail } from '../platform/alert-email.js'
import { createResendMailer } from '../../shared/integrations/email/mailer.js'
import {
  allows,
  channels,
  digest,
  matches,
  TemplateUnavailable,
  type Channel,
  type Message,
} from './provider.js'

async function dispatch(
  db: SqlConnection,
  channel: Channel,
  key: string,
  message: Message | (() => Promise<Message>),
) {
  const reference = digest(JSON.stringify([channel.clinicId ?? 'support', key])).toString('hex')
  const result = await db.query('SELECT luminix.claim_whatsapp_dispatch($1) AS claimed', [
    reference,
  ])
  if (!result.rows[0]?.claimed) return 'already_claimed'
  let sentId: string | void
  let first: Message
  try {
    first = typeof message === 'function' ? await message() : message
    sentId = await channel.send(first, reference)
  } catch (error) {
    if (!(error instanceof TemplateUnavailable)) throw error
    await db.query('SELECT luminix.release_whatsapp_dispatch($1)', [reference])
    return 'template_unavailable'
  }
  await db.query('SELECT luminix.accept_whatsapp_dispatch($1)', [reference])
  if (sentId) await db.query('SELECT luminix.note_whatsapp_message($1, $2)', [reference, sentId])
  for (const next of first.then ?? []) {
    // A short pause keeps them in order on the phone.
    await new Promise((resolve) => setTimeout(resolve, 700))
    try {
      await channel.send(next, reference)
    } catch {
      console.warn(JSON.stringify({ event: 'whatsapp_follow_up_failed' }))
      break
    }
  }
  return 'accepted'
}

type Event = {
  token?: string
  EventType?: string
  message?: {
    id?: string
    chatid?: string
    fromMe?: boolean
    isGroup?: boolean
    wasSentByApi?: boolean
    text?: string
  }
}

export function incoming(event: Event) {
  const m = event?.message
  if (
    event?.EventType !== 'messages' ||
    m?.fromMe !== false ||
    m.isGroup ||
    m.wasSentByApi ||
    typeof m.id !== 'string' ||
    !m.id ||
    typeof m.text !== 'string' ||
    !m.text.trim()
  )
    return null
  const number = /^([1-9]\d{7,14})@s\.whatsapp\.net$/.exec(m.chatid ?? '')?.[1]
  return number ? { number, id: m.id, text: m.text.toLowerCase(), raw: m.text } : null
}

// A message typed on the phone itself (not sent by the API): a person took over the chat.
export function takenOver(event: Event) {
  const m = event?.message
  if (event?.EventType !== 'messages' || m?.fromMe !== true || m.wasSentByApi || m.isGroup)
    return null
  return /^([1-9]\d{7,14})@s\.whatsapp\.net$/.exec(m.chatid ?? '')?.[1] ?? null
}

/** Silence after the AI hands a chat to the team; a person typing on the phone keeps 12 hours. */
export const HANDOFF_MINUTES = 30

/** The owner's personal WhatsApp, warned with the e-mail whenever the AI calls the team. */
export const SUPPORT_ALERT_WHATSAPP = (
  process.env.SUPPORT_ALERT_WHATSAPP ?? '5511993005062'
).replace(/\D/g, '')

const chatKey = (number: string) => digest('support-chat:' + number).toString('hex')

export function whatsappRoutes(
  app: FastifyInstance,
  db: SqlConnection,
  pool: TenantPool | undefined,
  authenticate: Authenticate,
) {
  const official = cloud()
  const unofficial = channels()
  const zap = zapster()
  const configured = [...unofficial, ...zap, ...(official?.channels ?? [])]
  if (
    configured.some(
      (c, i) => c.clinicId && configured.findIndex((o) => o.clinicId === c.clinicId) !== i,
    )
  )
    throw new Error('Clinic configured on two WhatsApp providers')
  const chip = clientChip()
  if (chip && zap.some((c) => c.hook === chip.hook))
    throw new Error('WhatsApp client chip reuses a Zapster webhook')
  if (!pool || (!official && !chip && !configured.length)) return
  // With the second chip, no other number talks to clients: only the support one stays.
  if (chip) {
    for (let i = configured.length - 1; i >= 0; i--)
      if (configured[i]!.clinicId) configured.splice(i, 1)
    official?.channels.splice(0)
  }
  const sharedNumber = chip ?? official
  const chipSpaces: Channel[] = []
  // Spaces on the shared number come from the database (on by default, the manager switches it
  // off in the panel): no secret and no restart per space. Entries of the secret and spaces on
  // another provider keep precedence.
  const fixed = new Set(configured.flatMap((c) => (c.clinicId ? [c.clinicId] : [])))
  const dynamic = new Set<Channel>()
  async function syncOfficial() {
    if (!sharedNumber) return
    try {
      const rows = (
        await db.query('SELECT clinic_id, identity_id FROM luminix.whatsapp_enabled_clinics()')
      ).rows as { clinic_id: string; identity_id: string | null }[]
      const next = rows
        .filter((row) => row.identity_id && !fixed.has(row.clinic_id))
        .map((row) => sharedNumber.channelFor(row.clinic_id, row.identity_id!))
      for (const list of [configured, chip ? chipSpaces : official!.channels]) {
        for (let i = list.length - 1; i >= 0; i--) if (dynamic.has(list[i]!)) list.splice(i, 1)
        list.push(...next)
      }
      dynamic.clear()
      for (const channel of next) dynamic.add(channel)
    } catch {
      app.log.warn({ event: 'whatsapp_spaces_unavailable' })
    }
  }
  void syncOfficial()
  const syncTimer = setInterval(() => void syncOfficial(), 60000)
  syncTimer.unref()
  app.addHook('onClose', async () => clearInterval(syncTimer))
  const authorized = createAuthorizedRoute(authenticate, pool)
  const ai = supportAi(db)
  const pace = humanPace()
  const answering = new Set<string>()
  const mailer = createResendMailer()
  /**
   * The AI handed a chat to the team: an e-mail to the Kommite alert address, with the chat, and a
   * WhatsApp to the owner's personal phone from the support number.
   */
  async function alertTeam(
    channel: Channel,
    m: { number: string; id: string },
    asked: string,
    answered: string[],
  ) {
    const number = m.number
    void alertOwnerPhone(channel, m, asked).catch((error) =>
      app.log.warn({ event: 'whatsapp_handoff_phone_failed', error: (error as Error).message }),
    )
    try {
      const to = (await db.query('SELECT luminix.support_alert_email() AS email')).rows[0]?.email
      if (!mailer || !to) return app.log.warn({ event: 'whatsapp_handoff_no_alert' })
      const phone = number.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3')
      await mailer.send(
        platformAlertEmail({
          to: String(to),
          kind: 'support',
          title: `Alguém precisa de você no WhatsApp: ${phone}`,
          detail: `A Lu passou a conversa para a equipe e fica em silêncio por ${HANDOFF_MINUTES} minutos nesse contato (ou até alguém responder pelo celular).\n\nA pessoa escreveu: “${asked.slice(0, 500)}”\n\nA Lu respondeu: “${answered.join(' ').slice(0, 500)}”`,
          action: { label: 'Responder no WhatsApp', url: 'https://wa.me/' + number },
        }),
      )
      app.log.info({ event: 'whatsapp_handoff_alerted' })
    } catch (error) {
      app.log.warn({ event: 'whatsapp_handoff_alert_failed', error: (error as Error).message })
    }
  }
  /** Handoff on the owner's phone: who asked, what, and a wa.me link to answer. */
  async function alertOwnerPhone(
    channel: Channel,
    m: { number: string; id: string },
    asked: string,
  ) {
    const to = SUPPORT_ALERT_WHATSAPP
    if (!to || phoneKey(to) === phoneKey(m.number)) return
    const phone = m.number.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3')
    const text = [
      `🔔 *Suporte Luminix:* alguém precisa de você`,
      '',
      `📱 ${phone}`,
      `💬 “${asked.replace(/\s+/g, ' ').slice(0, 300)}”`,
      '',
      `A Lu fica em silêncio por ${HANDOFF_MINUTES} min nessa conversa. Responder: https://wa.me/${m.number}`,
    ].join('\n')
    // No "digitando…" here: the number is typing the answer to the person in the other chat.
    await sleep(pace.typing(text))
    await dispatch(db, channel, 'handoff:' + m.id, { number: to, text })
    app.log.info({ event: 'whatsapp_handoff_phoned' })
  }
  /** An art request the fixed commands did not catch, understood by the AI, for a space's owner. */
  async function artFromAnswer(
    channel: Channel,
    m: { number: string; id: string; raw: string },
    art: NonNullable<SupportAnswer['art']>,
  ) {
    const input = {
      spaces: supportSpaces(channel, m.number),
      number: m.number,
      messageId: m.id,
      text: m.raw,
    }
    const made =
      art.kind === 'adjust'
        ? await adjustArt(artDeps, input, art.request, art.title)
        : await ownerArt(artDeps, { ...input, text: `arte sobre ${art.request.slice(0, 300)}` })
    if (made) return made
    // Never let the AI's "I will change it" go out when nothing was queued.
    const owner = (await ownedSpaces(pool!, input.spaces, m.number))[0]
    return {
      number: m.number,
      text: owner
        ? 'Não achei uma arte recente para ajustar. Me manda as fotos de novo, ou escreva *arte* para criar uma nova 😊'
        : 'A criação de artes funciona só pelo WhatsApp cadastrado do espaço (Configurações > Contato).',
    }
  }
  /** Support AI answer: read, "digitando…", then 1–3 short messages with a pause between them. */
  async function supportReply(
    channel: Channel,
    m: { number: string; id: string; raw: string },
    chat: string,
    fallback: string,
    /** The chat waits for the team: only art is still answered. */
    paused = false,
  ) {
    // Paused chats stay unread for the team unless the message turns out to be about art.
    if (!paused) {
      await sleep(pace.read())
      await channel.markRead?.(m.id).catch(() => undefined)
      await channel.typing?.(m.number).catch(() => undefined)
    }
    // A title can arrive while a different machine is importing the two photos.
    if (artDeps.enabled && channel.download && !m.raw.startsWith('[A pessoa enviou')) {
      const current = (
        await db.query('SELECT luminix.read_whatsapp_chat($1) AS chat', [ownerArtKey(m.number)])
      ).rows[0]?.chat as { data: { photos?: unknown; about?: string; receivingAt?: number } } | null
      if (current?.data.receivingAt || (current?.data.photos && !current.data.about)) {
        const art = await ownerArt(artDeps, {
          spaces: supportSpaces(channel, m.number),
          number: m.number,
          text: m.raw,
          messageId: m.id,
        })
        if (art) {
          await dispatch(db, channel, 'in:' + m.id, art)
          return
        }
      }
    }
    const started = Date.now()
    let parts: string[]
    try {
      const answer = await ai!(chat, m.raw, paused)
      parts = answer.messages
      const art =
        answer.art &&
        answer.art.kind !== 'clarify' &&
        !channel.clinicId &&
        (await artFromAnswer(channel, m, answer.art))
      if (art) {
        await dispatch(db, channel, 'in:' + m.id, art)
        return
      }
      if (paused && answer.art?.kind !== 'clarify') return
      if (answer.capped) await db.query('SELECT luminix.pause_whatsapp_chat($1, $2)', [chat, 30])
      if (answer.handoff) {
        await db.query('SELECT luminix.pause_whatsapp_chat($1, $2)', [chat, HANDOFF_MINUTES])
        void alertTeam(channel, m, m.raw, answer.messages)
      }
    } catch {
      if (paused) return
      app.log.warn({ event: 'whatsapp_support_ai_unavailable' })
      parts = [fallback]
    }
    for (const [index, part] of parts.entries()) {
      if (index) {
        await sleep(pace.between())
        await channel.typing?.(m.number).catch(() => undefined)
      }
      // The first message already "typed" while the AI was thinking.
      await sleep(pace.typing(part) - (index ? 0 : Date.now() - started))
      const key = 'in:' + m.id + (index ? ':' + index : '')
      const status = await dispatch(db, channel, key, { number: m.number, text: part })
      if (status !== 'accepted') return
    }
  }
  // Booking by chat reads the public catalog and free times like the site, each conversation
  // with its own rate budget.
  const marketing = marketingConfig()
  const artDeps: OwnerArtDeps = {
    db,
    pool,
    config: marketing,
    storage: r2MarketingStorage,
    enabled: Boolean(marketing.apiKey) && r2MarketingStorage.ready(),
    log: app.log,
  }
  /** Spaces configured for this sender; the owner check happens against each profile. */
  const spacesFor = (number: string, list: Channel[]): OwnerSpace[] =>
    list.flatMap((c) =>
      c.clinicId && c.identityId && c.phones.some((p) => phoneKey(p) === phoneKey(number))
        ? [{ clinicId: c.clinicId, identityId: c.identityId }]
        : [],
    )
  // On the open support number any space may be the sender's: agenda and art then keep only the
  // ones whose profile has this phone.
  const supportSpaces = (channel: Channel, number: string): OwnerSpace[] =>
    channel.open
      ? configured.flatMap((c) =>
          c.clinicId && c.identityId ? [{ clinicId: c.clinicId, identityId: c.identityId }] : [],
        )
      : spacesFor(number, configured)
  const chatDeps: BookingChatDeps = {
    db,
    get: async (url, query, chat) => {
      const response = await app.inject({
        method: 'GET',
        url,
        query,
        remoteAddress: 'whatsapp-' + chat.slice(0, 16),
      })
      return response.statusCode === 200 ? response.json() : null
    },
  }
  /**
   * A photo or other media on the support number. A space owner's photos become a before/after
   * montage; anything else goes to the support AI as a note, so nobody is left without an answer.
   */
  const handleMedia = async (
    channel: Channel,
    media: Omit<Photo, 'url'> & { url: string | null },
    reply: FastifyReply,
  ) => {
    if (channel.clinicId || !allows(channel, media.number)) return reply.code(204).send()
    const chat = chatKey(media.number)
    const state = await db.query('SELECT luminix.whatsapp_chat_paused($1) AS paused', [chat])
    const owned =
      media.url && artDeps.enabled && channel.download
        ? await ownedSpaces(pool, supportSpaces(channel, media.number), media.number)
        : []
    if (owned[0] && media.url) {
      const photo = { ...media, url: media.url }
      await db.query('SELECT luminix.save_whatsapp_chat($1,$2,$3,$4)', [
        ownerArtKey(media.number),
        owned[0].clinicId,
        'art_about',
        JSON.stringify({ receivingAt: Date.now() }),
      ])
      void ownerPhoto(
        {
          db,
          pool,
          storage: r2MarketingStorage,
          log: app.log,
          download: channel.download!,
          marketing: artDeps.config,
          sleep,
          send: (key, message) => dispatch(db, channel, key, message),
          pace: async (text) => {
            await sleep(pace.read())
            await channel.markRead?.(media.id).catch(() => undefined)
            await channel.typing?.(media.number).catch(() => undefined)
            await sleep(pace.typing(text))
          },
        },
        owned[0],
        photo,
      ).catch((error) =>
        app.log.warn({ event: 'whatsapp_photo_failed', error: (error as Error).message }),
      )
      return reply.code(204).send()
    }
    if (state.rows[0]?.paused) return reply.code(204).send()
    const what = media.url ? 'uma foto' : 'um áudio, figurinha, documento ou outro arquivo'
    const note = `[A pessoa enviou ${what}${media.caption ? ', com a legenda: ' + media.caption.slice(0, 500) : ''}]`
    const fallback =
      'Recebi sua mensagem! Por aqui eu consigo ler só texto: me conta por escrito o que você precisa 😊'
    if (ai && !answering.has(media.id)) {
      answering.add(media.id)
      if (answering.size > 1000) answering.clear()
      void supportReply(
        channel,
        { number: media.number, id: media.id, raw: note },
        chat,
        fallback,
      ).catch((error) =>
        app.log.warn({ event: 'whatsapp_support_reply_failed', error: (error as Error).message }),
      )
    } else if (!ai)
      await dispatch(db, channel, 'in:' + media.id, { number: media.number, text: fallback })
    return reply.code(204).send()
  }
  const handle = async (channel: Channel, event: Event, reply: FastifyReply) => {
    const human = !channel.clinicId && takenOver(event)
    if (human) await db.query('SELECT luminix.pause_whatsapp_chat($1)', [chatKey(human)])
    const m = incoming(event)
    if (!m || !allows(channel, m.number)) return reply.code(204).send()
    const action = parseAction(m.text)
    if (action) {
      for (const space of configured) {
        if (!space.clinicId || !space.identityId || !allows(space, m.number)) continue
        const outcome = await runAction(pool, space.clinicId, space.identityId, m.number, action)
        if (!outcome) continue
        await dispatch(db, channel, 'in:' + m.id, { number: m.number, text: outcome.reply })
        const also = outcome.also
        if (also && allows(space, also.number)) await dispatch(db, space, 'also:' + m.id, also)
        // What the answer changed (a Pix not found) reaches the client right away.
        if (space.clinicId) void noticesNow(space.clinicId)
        return reply.code(204).send()
      }
    }
    // The support number: the space's owner asks for the agenda, art and banners.
    if (!channel.clinicId) {
      const agenda = await ownerAgenda(pool, supportSpaces(channel, m.number), {
        number: m.number,
        text: m.raw,
      })
      if (agenda) {
        await dispatch(db, channel, 'in:' + m.id, agenda)
        return reply.code(204).send()
      }
      if (artDeps.enabled && channel.download && ai) {
        const pending = (
          await db.query('SELECT luminix.read_whatsapp_chat($1) AS chat', [ownerArtKey(m.number)])
        ).rows[0]?.chat as { data: { receivingAt?: number } } | null
        if (
          pending?.data.receivingAt &&
          Date.now() - pending.data.receivingAt < 25000 &&
          !/^(cancelar|sair|parar|encerrar)$|\b(suporte|atendente|humano|conta|pagamento|plano)\b/i.test(
            m.text,
          )
        ) {
          void (async () => {
            for (let i = 0; i < 15; i++) {
              await sleep(1000)
              const current = (
                await db.query('SELECT luminix.read_whatsapp_chat($1) AS chat', [
                  ownerArtKey(m.number),
                ])
              ).rows[0]?.chat as { data: { receivingAt?: number } } | null
              if (!current?.data.receivingAt) break
            }
            const art = await ownerArt(artDeps, {
              spaces: supportSpaces(channel, m.number),
              number: m.number,
              text: m.raw,
              messageId: m.id,
            })
            if (art) await dispatch(db, channel, 'in:' + m.id, art)
          })().catch(() => app.log.warn({ event: 'whatsapp_pending_title_failed' }))
          return reply.code(204).send()
        }
      }
      const art = await ownerArt(artDeps, {
        spaces: supportSpaces(channel, m.number),
        number: m.number,
        text: m.raw,
        messageId: m.id,
      })
      if (art) {
        await dispatch(db, channel, 'in:' + m.id, art)
        return reply.code(204).send()
      }
    }
    // A space's own number: a person with a record there books in the conversation.
    if (channel.clinicId) {
      const chat = await bookingChat(chatDeps, {
        clinics: [channel.clinicId],
        shared: false,
        number: m.number,
        text: m.text,
        messageId: m.id,
      })
      if (chat) {
        await dispatch(db, channel, 'in:' + m.id, chat)
        return reply.code(204).send()
      }
    }
    let text = /stripe|pagamento|sinal/.test(m.text)
      ? 'No painel do Luminix, abra Pagamentos para consultar a situação da conta Stripe e as pendências do cadastro.'
      : 'Olá! Sou o suporte automático do Luminix. Para configurar recebimentos, escreva “Stripe”. Para consultar atendimentos, abra Agenda no painel. Para falar com a equipe, descreva sua dúvida nesta conversa.'
    if (channel.clinicId && channel.identityId) {
      const slug = await withClinicTransaction(
        pool,
        channel.identityId,
        channel.clinicId,
        'client:read',
        async (conn, tenant) => {
          const result = await conn.query(
            'SELECT c.slug FROM luminix.clinics c JOIN luminix.clinic_profiles p ON p.clinic_id=c.id WHERE c.id=$1 AND p.public_enabled',
            [tenant.clinicId],
          )
          return result.rows[0]?.slug
        },
      )
      text = slug
        ? `Olá! Consulte os serviços e horários e conclua sua reserva na página do espaço: https://luminix.beauty/c/${encodeURIComponent(String(slug))}/servicos`
        : 'Olá! O agendamento online deste espaço está indisponível. Escreva aqui o serviço e o dia que procura para a equipe atender.'
      if (slug) {
        const path = encodeURIComponent(String(slug))
        const catalog = await app.inject({ method: 'GET', url: '/public/clinics/' + path })
        if (catalog.statusCode === 200) {
          const services = (catalog.json().clinic?.services ?? []) as { id: string; name: string }[]
          const menu = services.slice(0, 10)
          const choice = /^(\d{1,2})\s+(\d{2})\/(\d{2})\/(\d{4})$/.exec(m.text.trim())
          const service = choice && menu[Number(choice[1]) - 1]
          if (choice && service) {
            const date = choice[4] + '-' + choice[3] + '-' + choice[2]
            const available = await app.inject({
              method: 'GET',
              url: '/client/public/' + path + '/availability',
              query: { serviceId: service.id, date },
            })
            const times =
              available.statusCode === 200
                ? [...new Set(Object.values(available.json().slots ?? {}).flat())]
                    .sort()
                    .slice(0, 12)
                : []
            text =
              (times.length
                ? service.name +
                  ' em ' +
                  choice[2] +
                  '/' +
                  choice[3] +
                  ': ' +
                  times.join(', ') +
                  '. '
                : 'Nenhum horário encontrado para essa consulta. ') + text
          } else if (menu.length) {
            text +=
              '\n' +
              menu.map((s, i) => i + 1 + '. ' + s.name).join('\n') +
              '\nPara consultar horários aqui, envie o número do serviço e a data no formato 1 DD/MM/AAAA.'
          }
        }
      }
    }
    if (!channel.clinicId && ai) {
      const chat = chatKey(m.number)
      const state = await db.query('SELECT luminix.whatsapp_chat_paused($1) AS paused', [chat])
      const paused = Boolean(state.rows[0]?.paused)
      // While the team has the chat, only a space's owner is still heard, and only about art.
      if (
        paused &&
        !(
          artDeps.enabled &&
          (await ownedSpaces(pool, supportSpaces(channel, m.number), m.number))[0]
        )
      )
        return reply.code(204).send()
      // The provider gets its answer now; the reply follows at a person's pace (it can take
      // 10–30 s). A retried webhook on this machine is ignored; on another one the claim of
      // each message still keeps it to one.
      if (!answering.has(m.id)) {
        answering.add(m.id)
        if (answering.size > 1000) answering.clear()
        void supportReply(channel, m, chat, text, paused).catch((error) =>
          app.log.warn({ event: 'whatsapp_support_reply_failed', error: (error as Error).message }),
        )
      }
      return reply.code(204).send()
    }
    await dispatch(db, channel, 'in:' + m.id, { number: m.number, text })
    return reply.code(204).send()
  }
  /** A client wrote to the number shared by every space (official or the second chip). */
  async function answerShared(
    m: { id: string; number: string; text: string; raw: string },
    spaces: Channel[],
    send: (message: Message) => Promise<unknown>,
  ) {
    const allowed = spaces.filter(
      (c) => c.open || c.phones.some((p) => phoneKey(p) === phoneKey(m.number)),
    )
    if (!allowed.length) return
    const answerOnce = async (message: Message) => {
      const ref = digest(JSON.stringify(['agenda', 'in:' + m.id])).toString('hex')
      const claimed = await db.query('SELECT luminix.claim_whatsapp_dispatch($1) AS claimed', [ref])
      if (!claimed.rows[0]?.claimed) return
      await send(message)
      await db.query('SELECT luminix.accept_whatsapp_dispatch($1)', [ref])
    }
    // Replies to notices (SIM, REMARCAR, RECEBI): before anything that would start a menu.
    const action = parseAction(m.text)
    if (action) {
      for (const space of allowed) {
        if (!space.clinicId || !space.identityId) continue
        const outcome = await runAction(pool!, space.clinicId, space.identityId, m.number, action)
        if (!outcome) continue
        await answerOnce({ number: m.number, text: outcome.reply })
        const also = outcome.also
        if (also && allows(space, also.number)) await dispatch(db, space, 'also:' + m.id, also)
        // What the answer changed (a Pix not found) reaches the client right away.
        if (space.clinicId) void noticesNow(space.clinicId)
        return
      }
    }
    const art = await ownerArt(artDeps, {
      spaces: spacesFor(m.number, spaces),
      number: m.number,
      text: m.raw,
      messageId: m.id,
    })
    if (art) return answerOnce(art)
    // Booking by chat: the spaces where this phone has a record with WhatsApp consent.
    const chat = await bookingChat(chatDeps, {
      clinics: spaces.flatMap((c) => (c.clinicId ? [c.clinicId] : [])),
      shared: true,
      number: m.number,
      text: m.text,
      messageId: m.id,
    })
    if (chat) return answerOnce(chat)
    // The shared number never picks a space from the sender's phone: the message must name it.
    let text =
      'Olá! Este é o número de agendamentos do Luminix. Envie o link da página do espaço onde você quer ser atendida.'
    const slug = /luminix\.beauty\/c\/([a-z0-9-]+)/.exec(m.text)?.[1]
    if (slug) {
      const catalog = await app.inject({ method: 'GET', url: '/public/clinics/' + slug })
      if (catalog.statusCode === 200)
        text = `Veja os serviços e horários e conclua sua reserva: https://luminix.beauty/c/${slug}/servicos`
    }
    await answerOnce({ number: m.number, text })
  }
  app.post<{ Body: Event }>('/webhooks/uazapi', { bodyLimit: 256000 }, async (req, reply) => {
    const channel = unofficial.find((c) => matches(c.token!, req.body?.token))
    return channel ? handle(channel, req.body, reply) : reply.code(401).send()
  })
  app.post<{ Params: { hook: string }; Body: ZapsterEvent }>(
    '/webhooks/zapster/:hook',
    // The path is the credential: keep it out of the request log.
    { bodyLimit: 256000, logLevel: 'silent' },
    async (req, reply) => {
      if (chip && matches(chip.hook!, req.params.hook)) {
        const event = fromZapster(req.body ?? {}, [])
        const m = event && incoming(event)
        if (m)
          try {
            await answerShared(m, chipSpaces, (message) => chip.send(message, 'in:' + m.id))
          } catch (error) {
            app.log.warn({ event: 'whatsapp_reply_failed', error: (error as Error).message })
            throw error
          }
        return reply.code(204).send()
      }
      const channel = zap.find((c) => matches(c.hook!, req.params.hook))
      if (!channel) return reply.code(401).send()
      const media = mediaFromZapster(req.body ?? {}, channel.phones)
      if (media)
        // Masked layout only (keys, types, hosts): Zapster documents no media format.
        app.log.info({
          event: 'whatsapp_media_received',
          photo: Boolean(media.url),
          shape: shapeOf(req.body?.data),
        })
      const event = media ? null : fromZapster(req.body ?? {}, channel.phones)
      if (!media && !event) return reply.code(204).send()
      try {
        if (media) return await handleMedia(channel, media, reply)
        return await handle(channel, event!, reply)
      } catch (error) {
        // The route's own log is silent (the URL is a secret): say here that a reply failed.
        app.log.warn({ event: 'whatsapp_reply_failed', error: (error as Error).message })
        throw error
      }
    },
  )
  if (official)
    cloudWebhook(
      app,
      official,
      (m) => answerShared(m, official.channels, (message) => official.reply(message)),
      async ({ id, status, code }) => {
        if (id)
          await db.query('SELECT luminix.note_whatsapp_status($1, $2, $3)', [id, status, code])
      },
    )
  // "Pedir confirmação" and "Enviar lembrete" of the appointment sheet: sent right away by the
  // space's WhatsApp channel. The client's SIM comes back through the webhook.
  app.post<{
    Params: { clinicId: string; appointmentId: string }
    Body: { kind: VisitMessageKind }
  }>(
    '/clinics/:clinicId/appointments/:appointmentId/whatsapp',
    {
      bodyLimit: 128,
      schema: {
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['clinicId', 'appointmentId'],
          properties: { ...clinicRefParams.properties, appointmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['kind'],
          properties: { kind: { type: 'string', enum: ['confirm', 'reminder'] } },
        },
      },
    },
    async (request, reply) => {
      const { appointmentId } = request.params
      const { kind } = request.body
      let delivery:
        | {
            channel: Channel
            clinicId: string
            identityId: string
            visit: Parameters<typeof visitMessage>[2]
          }
        | undefined
      const result = await authorized(request, reply, 'agenda:manage', async (conn, tenant) => {
        const channel = configured.find((c) => c.clinicId === tenant.clinicId)
        if (!channel?.identityId) return { status: 'unavailable' }
        const row = (
          await conn.query(
            `SELECT a.starts_at, c.contact_phone, cl.name AS space,
                    CASE WHEN p.public_enabled THEN cl.slug END AS slug, s.name AS service
               FROM luminix.appointments a
               JOIN luminix.clinics cl ON cl.id = a.clinic_id
               LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = a.clinic_id
               JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
               JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
              WHERE a.clinic_id = $1 AND a.id = $2 AND c.status = 'active'
                AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()`,
            [tenant.clinicId, appointmentId],
          )
        ).rows[0]
        if (!row) return { status: 'closed' }
        const phone = String(row.contact_phone ?? '')
        if (!phone) return { status: 'no_phone' }
        if (!allows(channel, phone.slice(1))) return { status: 'unavailable' }
        delivery = {
          channel,
          clinicId: tenant.clinicId,
          identityId: channel.identityId,
          visit: {
            id: appointmentId,
            phone,
            space: String(row.space),
            slug: row.slug ? String(row.slug) : undefined,
            service: String(row.service),
            startsAt: row.starts_at,
          },
        }
        return null
      })
      if (!delivery || reply.sent) return result
      const { channel, clinicId, identityId, visit } = delivery
      try {
        const token = await issueConfirmToken(
          pool,
          clinicId,
          identityId,
          appointmentId,
          visit.startsAt,
        )
        const message = visitMessage(channel, kind, visit, token)
        // One per minute: a double click does not send twice.
        const minute = Math.floor(Date.now() / 60000)
        const status = await dispatch(
          db,
          channel,
          `manual-${kind}:${appointmentId}:${minute}`,
          message,
        )
        if (status === 'accepted')
          await markVisitMessage(pool, clinicId, identityId, appointmentId, kind)
        return { status }
      } catch (error) {
        app.log.warn({ event: 'whatsapp_manual_failed', error: (error as Error).message })
        return { status: 'failed' }
      }
    },
  )
  // The manager's switch (on by default for every space).
  app.get<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/whatsapp/settings',
    { schema: { params: clinicRefParams } },
    async (req, reply) =>
      authorized(req, reply, 'marketing:manage', async (conn, tenant) => ({
        enabled: Boolean(
          (
            await conn.query('SELECT luminix.read_whatsapp_enabled($1::uuid) AS enabled', [
              tenant.clinicId,
            ])
          ).rows[0]?.enabled,
        ),
        shared: Boolean(sharedNumber),
      })),
  )
  app.put<{ Params: { clinicId: string }; Body: { enabled: boolean } }>(
    '/clinics/:clinicId/whatsapp/settings',
    {
      schema: {
        params: clinicRefParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enabled'],
          properties: { enabled: { type: 'boolean' } },
        },
      },
    },
    async (req, reply) =>
      authorized(req, reply, 'marketing:manage', async (conn, tenant) => {
        await conn.query('SELECT luminix.save_whatsapp_enabled($1::uuid, $2)', [
          tenant.clinicId,
          req.body.enabled,
        ])
        return { enabled: req.body.enabled }
      }),
  )
  app.post<{
    Params: { clinicId: string }
    Body: { clientId: string; generationId: string; requestKey: string }
  }>(
    '/clinics/:clinicId/whatsapp/creative',
    {
      schema: {
        params: clinicRefParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['clientId', 'generationId', 'requestKey'],
          properties: { clientId: uuidSchema, generationId: uuidSchema, requestKey: uuidSchema },
        },
      },
    },
    async (req, reply) => {
      let delivery: { channel: Channel; message: Message } | undefined
      const result = await authorized(req, reply, 'marketing:manage', async (conn, tenant) => {
        const channel = configured.find((c) => c.clinicId === tenant.clinicId)
        const row = (
          await conn.query(
            `SELECT c.contact_phone,g.final_key,art.caption,cl.name AS space FROM luminix.clinic_clients c
          JOIN luminix.clinics cl ON cl.id=c.clinic_id
          JOIN luminix.marketing_generations g ON g.clinic_id=c.clinic_id
          JOIN luminix.marketing_creatives art ON art.clinic_id=g.clinic_id AND art.id=g.creative_id AND art.status<>'archived'
          WHERE c.clinic_id=$1 AND c.id=$2 AND c.status='active' AND c.marketing_opt_in
          AND g.id=$3 AND g.status='ready'`,
            [tenant.clinicId, req.body.clientId, req.body.generationId],
          )
        ).rows[0]
        const number = String(row?.contact_phone ?? '').replace(/^\+/, '')
        const key = String(row?.final_key ?? '')
        const reachable = channel?.shared || channel?.phones.includes(number)
        if (!channel || !reachable || !key.startsWith(tenant.clinicId + '/marketing/'))
          throw Object.assign(new Error('Cliente ou criativo indisponível para envio'), {
            statusCode: 409,
          })
        delivery = {
          channel,
          message: {
            number,
            text:
              String(row?.caption ?? '').slice(0, 1000) ||
              'Uma novidade do nosso espaço para você.',
            imageUrl: await r2MarketingStorage.url(key),
            ...(channel.official && {
              template: {
                name: 'novidade_do_espaco',
                params: [
                  String(row?.space),
                  String(row?.caption || 'Uma novidade para você.').slice(0, 600),
                ],
              },
            }),
          },
        }
        return null
      })
      if (!delivery || reply.sent) return result
      return {
        status: await dispatch(
          db,
          delivery.channel,
          'creative:' + req.body.requestKey,
          delivery.message,
        ),
      }
    },
  )
  // "Enviar para o WhatsApp": the art goes to the space's own phone, to post or forward from there.
  app.post<{
    Params: { clinicId: string }
    Body: { generationId: string; requestKey: string }
  }>(
    '/clinics/:clinicId/whatsapp/creative-to-space',
    {
      schema: {
        params: clinicRefParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['generationId', 'requestKey'],
          properties: { generationId: uuidSchema, requestKey: uuidSchema },
        },
      },
    },
    async (req, reply) => {
      let delivery: { channel: Channel; message: Message; phone: string } | undefined
      const result = await authorized(req, reply, 'marketing:manage', async (conn, tenant) => {
        // Only numbers that send free text with a picture; the official one would need a template.
        const channel =
          configured.find((c) => c.clinicId === tenant.clinicId && !c.official && !c.shared) ??
          configured.find((c) => !c.clinicId && !c.official)
        if (!channel) return { status: 'unavailable' }
        const row = (
          await conn.query(
            `SELECT g.final_key, art.caption,
                    coalesce(p.whatsapp_phone, p.contact_phone) AS phone
               FROM luminix.marketing_generations g
               LEFT JOIN luminix.marketing_creatives art
                 ON art.clinic_id = g.clinic_id AND art.id = g.creative_id
               LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = g.clinic_id
              WHERE g.clinic_id = $1 AND g.id = $2 AND g.hidden_at IS NULL`,
            [tenant.clinicId, req.body.generationId],
          )
        ).rows[0]
        const key = String(row?.final_key ?? '')
        if (!key.startsWith(tenant.clinicId + '/marketing/'))
          throw Object.assign(new Error('Art unavailable'), { statusCode: 409 })
        const number = String(row?.phone ?? '').replace(/^\+/, '')
        if (!number || !allows(channel, number)) return { status: 'unavailable' }
        delivery = {
          channel,
          phone: number,
          message: {
            number,
            text: 'Sua arte do Marketing 🎨',
            imageUrl: await r2MarketingStorage.url(key),
            // The caption goes alone, to paste or forward as it is.
            then: row?.caption ? [{ number, text: String(row.caption).slice(0, 2000) }] : undefined,
          },
        }
        return null
      })
      if (!delivery || reply.sent) return result
      return {
        status: await dispatch(
          db,
          delivery.channel,
          'self-art:' + req.body.requestKey,
          delivery.message,
        ),
        phone: delivery.phone.slice(-4),
      }
    },
  )
  // "Receber o link no meu WhatsApp": the new site and a ready text to forward to her clients.
  app.post<{ Params: { clinicId: string } }>(
    '/clinics/:clinicId/whatsapp/site-link',
    { schema: { params: clinicRefParams } },
    async (req, reply) => {
      let delivery: { channel: Channel; message: Message; clinicId: string } | undefined
      const result = await authorized(req, reply, 'settings:manage', async (conn, tenant) => {
        // The support number: free text, so never the official one.
        const channel = configured.find((c) => !c.clinicId && !c.official)
        if (!channel) return { status: 'unavailable' }
        const row = (
          await conn.query(
            `SELECT c.name, c.slug, p.public_enabled,
                    coalesce(p.whatsapp_phone, p.contact_phone) AS phone
               FROM luminix.clinics c
               JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
              WHERE c.id = $1 AND c.status = 'active'`,
            [tenant.clinicId],
          )
        ).rows[0]
        const number = String(row?.phone ?? '').replace(/^\+/, '')
        if (!row?.public_enabled || !number || !allows(channel, number))
          return { status: 'unavailable' }
        const site = `${(process.env.PUBLIC_CLINIC_WEB_ORIGIN || 'https://luminix.beauty').replace(/\/$/, '')}/c/${row.slug}`
        const share = `✨ *${row.name}* agora tem site! Confira nossos tratamentos, valores e novidades, entre na sua área de cliente e marque seu horário:\n${site}`
        delivery = {
          channel,
          clinicId: tenant.clinicId,
          message: {
            number,
            text: `💖 *Boas-vindas à Luminix!*\n\nQue alegria ter o *${row.name}* por aqui. É por este número que chegam seus avisos e artes, e é aqui que você pede ajuda.`,
            then: [
              {
                number,
                text: `🎉 *Seu site está no ar!*\n${site}\n\nEncaminhe a mensagem abaixo para suas clientes 👇`,
                copy: share,
              },
              // Alone, so it can be forwarded as it is.
              { number, text: share },
              {
                number,
                text: '🎨 Depois de configurar sua marca em *Marketing*, no painel, você pode criar imagens por aqui: é só escrever *arte* ou *banner*.\n\n📅 Escreva *agenda* para ver seus horários.\n\n💬 Dúvidas sobre o Luminix? Pergunte aqui mesmo que o suporte ajuda.',
              },
            ],
          },
        }
        return null
      })
      if (!delivery || reply.sent) return result
      return {
        status: await dispatch(
          db,
          delivery.channel,
          'site-link:' + delivery.clinicId,
          delivery.message,
        ),
      }
    },
  )
  // Returns how many messages the provider accepted. Safe to run twice: each notice is claimed.
  // Messages to the owner she can switch off in Configurações → Contato (0188). Art she asks
  // for on WhatsApp is an answer, not a notice, so it always goes.
  const ownerKind = new Map<typeof clientNotices, string>([
    [agendaNotices, 'agenda'],
    [reportNotices, 'report'],
    [depositChecks, 'payments'],
    [giftChecks, 'payments'],
    [depositReturns, 'payments'],
    [artNotices, 'art'],
  ])
  async function sendNotices(
    via: Channel,
    build: typeof clientNotices,
    clinicId: string,
    identityId: string,
  ) {
    let accepted = 0
    if (!pool || (!via.open && !via.phones.length)) return accepted
    try {
      const kind = ownerKind.get(build)
      if (
        kind &&
        (
          await db.query('SELECT luminix.owner_whatsapp_muted($1::uuid, $2) AS muted', [
            clinicId,
            kind,
          ])
        ).rows[0]?.muted === true
      )
        return accepted
      for (const notice of await build(pool, via, clinicId, identityId)) {
        const status = await dispatch(db, via, notice.key, notice.message)
        if (status !== 'accepted') continue
        await notice.sent?.()
        accepted++
      }
    } catch (error) {
      app.log.warn({
        event: 'whatsapp_notices_unavailable',
        clinicId,
        job: build.name,
        error: (error as Error).message,
      })
    }
    return accepted
  }
  // What the space's owner has to act on (a Pix to check or to send back) leaves from the
  // support number, the Luminix contact with the space. The official number only talks to
  // clients, so without a support number these go out only from the space's own unofficial one.
  const ownerNotices = new Set<typeof clientNotices>([
    depositChecks,
    giftChecks,
    depositReturns,
    homeRequests,
  ])
  const senderOf = (build: typeof clientNotices, channel: Channel) =>
    ownerNotices.has(build)
      ? (configured.find((c) => !c.clinicId && !c.official) ??
        (channel.official || channel.shared ? undefined : channel))
      : channel
  // Booking, rescheduling and canceling go out right after the request that did it; the minute
  // timer stays for reminders and as the retry. One clinic at a time, repeated writes coalesce.
  const queued = new Set<string>()
  let draining = false
  async function noticesNow(clinicId: string) {
    queued.add(clinicId)
    if (draining) return
    draining = true
    try {
      for (const next of queued) {
        queued.delete(next)
        const channel = configured.find((c) => c.clinicId === next)
        if (!channel?.identityId) {
          app.log.info({ event: 'whatsapp_now_no_channel', clinicId: next })
          continue
        }
        const started = Date.now()
        let sent = 0
        for (const build of [
          clientNotices,
          completedNotices,
          depositChecks,
          giftChecks,
          depositMissing,
          giftMissing,
          depositReturns,
          homeRequests,
          welcomeNotices,
          // A voucher issued by hand leaves right away (8h–20h).
          voucherNotices,
        ]) {
          const via = senderOf(build, channel)
          if (via) sent += await sendNotices(via, build, next, channel.identityId)
        }
        app.log.info({ event: 'whatsapp_now', clinicId: next, sent, ms: Date.now() - started })
      }
    } finally {
      draining = false
    }
  }
  app.addHook('onResponse', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'OPTIONS' || reply.statusCode >= 400) return
    const url = req.routeOptions.url ?? ''
    // Any route that knows the space marks it (staff routes, links, invites); the client area
    // by the space's public code in the address.
    let clinicId = req.noticeClinic
    const slug =
      req.noticeSlug ??
      (url.startsWith('/client/spaces/:slug/') ? (req.params as { slug: string }).slug : null)
    try {
      if (!clinicId && slug)
        clinicId = ((await db.query('SELECT luminix.public_booking_clinic($1) AS id', [slug]))
          .rows[0]?.id ?? null) as string | null
    } catch {
      app.log.warn({ event: 'whatsapp_notices_unavailable' })
    }
    // Not awaited: the response is gone and the provider may take seconds.
    if (clinicId) void noticesNow(clinicId)
    else if (url.startsWith('/clinics/:clinicId/'))
      app.log.info({ event: 'whatsapp_now_skipped', url, method: req.method })
  })
  let running = false
  async function reminders() {
    if (running || !pool) return
    running = true
    try {
      const support = configured.find((c) => !c.clinicId)
      // Even after the machine was off, good mornings leave a few per pass, never all at once.
      let mornings = 0
      for (const channel of configured) {
        const { clinicId, identityId } = channel
        if (!identityId || !clinicId) continue
        const jobs = [
          { via: channel, build: clientNotices },
          { via: channel, build: completedNotices },
          { via: channel, build: depositChecks },
          { via: channel, build: giftChecks },
          { via: channel, build: depositMissing },
          { via: channel, build: giftMissing },
          { via: channel, build: depositReturns },
          { via: channel, build: homeRequests },
          { via: channel, build: welcomeNotices },
          { via: channel, build: birthdayNotices },
          { via: channel, build: winbackNotices },
          { via: channel, build: maintenanceNotices },
          // After the greetings: the voucher goes in its own message.
          { via: channel, build: voucherNotices },
        ]
        if (support && mornings < 8) jobs.push({ via: support, build: agendaNotices })
        if (support)
          jobs.push(
            { via: support, build: artNotices },
            { via: support, build: reportNotices },
            {
              via: support,
              build: (p, c, clinic, identity) =>
                artDeliveries(p, r2MarketingStorage, c, clinic, identity),
            },
          )
        for (const job of jobs) {
          const build = job.build
          const via = senderOf(build, job.via)
          if (!via) continue
          const accepted = await sendNotices(via, build, clinicId, identityId)
          if (build === agendaNotices) mornings += accepted
        }
      }
    } finally {
      running = false
    }
  }
  const tick = () =>
    void reminders().catch(() => app.log.warn({ event: 'whatsapp_reminders_unavailable' }))
  app.post('/internal/whatsapp/reminders', async (req, reply) => {
    const secret = process.env.WHATSAPP_TIMER_SECRET
    if (!secret || secret.length < 32 || !matches('Bearer ' + secret, req.headers.authorization))
      return reply.code(403).send()
    await reminders()
    return reply.code(204).send()
  })
  // On Fly only the `worker` group runs the minute timer; `app` machines just serve requests.
  if (process.env.FLY_PROCESS_GROUP === 'app') return
  // Actions send right away (noticesNow); this sweep is the safety net and the clock for
  // reminders, birthdays and retries. A minute is enough and keeps the database quiet at scale.
  const every = Math.max(10_000, Number(process.env.WHATSAPP_TICK_MS) || 60_000)
  const timer = setInterval(tick, every)
  timer.unref()
  app.addHook('onClose', async () => clearInterval(timer))
}
