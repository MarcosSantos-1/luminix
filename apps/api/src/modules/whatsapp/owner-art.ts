import { randomUUID } from 'node:crypto'
import type { FastifyBaseLogger } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import { invalidatePublicClinic } from '../clinics/public-cache.js'
import type { MarketingConfig } from '../marketing/engine/config.js'
import type { MarketingStorage } from '../marketing/engine/storage.js'
import { createPiece, createRentalBanner, remakeWhatsappArt } from '../marketing/requests.js'
import { artFeedback } from './art-feedback.js'
import { recordPhone } from './booking-chat.js'
import type { Notice } from './notices.js'
import { digest, type Message } from './provider.js'

// A dona do espaço pede arte e banner pela conversa (ADR-052 §8). Fixed short questions; the
// creative engine does the art. Only the phone in the space's own profile, on a channel
// configured for that space, reaches this: the same rule as the deposit replies.

export type OwnerSpace = { clinicId: string; identityId: string }

export type OwnerArtDeps = {
  db: SqlConnection
  pool: TenantPool
  config: MarketingConfig
  storage: MarketingStorage
  enabled: boolean
  log: FastifyBaseLogger
}

export type OwnerArtInput = {
  spaces: OwnerSpace[]
  number: string
  text: string
  messageId: string
}

type Kind = 'portrait' | 'story' | 'banner'
type Step = 'art_space' | 'art_about' | 'art_rental'
type Owned = OwnerSpace & { name: string }
type Rental = { id: string; label: string }
type State = {
  clinicId: string | null
  step: Step
  data: {
    spaces?: { id: string; name: string }[]
    kind?: Kind
    about?: string
    rentals?: Rental[]
    rental?: Rental
    receivingAt?: number
    changes?: string[]
    photos?: { before: string; after: string }
    last?: string
  }
}

// A bare "arte"/"banner", or a verb of asking or making followed closely by one of those words.
// How-to questions and "see/send me the art" stay with support.
const NOUN = '(arte|artes|banner|story|stories|post|imagem|flyer|panfleto|montagem)'
const ASK =
  '(?:criar?|crie|fazer?|faz|faca|gerar?|gera|gere|montar?|monta|monte|quero|queria|preciso|gostaria)'
const BARE = new RegExp(`^(?:(?:oi|ola)[, ]+)?(?:uma?\\s+)?${NOUN}\\b`)
const REQUEST = new RegExp(`\\b${ASK}\\b(?:\\s+\\S+){0,4}?\\s+${NOUN}\\b`)
const NOT_A_REQUEST =
  /^(como|onde|quanto|qual|o que|por ?que)\b|\b(ver|receber|enviar|envia|cade|nao)\b/

const MESSAGE =
  /(?:\b(?:criar?|crie|fazer?|faz|faca|gerar?|gera|gere|montar?|monta|monte|quero|queria|manda|envia)\s+(?:so\s+|apenas\s+)?(?:uma?\s+)?|^(?:uma?\s+)?)(mensagem|frase|versiculo)\s+(?:biblic[ao]|da biblia|do dia|motivacional|inspiradora|de (?:bom dia|boa tarde|boa noite|natal|ano novo|pascoa|aniversario|motivacao|fe|carinho|gratidao)|para (?:o |a )?(?:natal|ano novo|pascoa|dia)|sobre)/

export function artRequest(text: string) {
  // Photo comparisons have their own conversation before the general art menu.
  if (/antes\s*e\s*depois/.test(text) || /montagem.*\bfotos?\b/.test(text)) return null
  const asked =
    BARE.exec(text) ?? MESSAGE.exec(text) ?? (NOT_A_REQUEST.test(text) ? null : REQUEST.exec(text))
  return asked?.[1] ?? null
}

// What is left of a request once the asking is taken away. Nothing left: there is no subject yet.
const FILLER = new RegExp(
  `\\b(?:oi|ola|bom dia|boa tarde|boa noite|lu|por favor|pfv|pra mim|para mim|voce|pode|poderia|me|eu|${ASK}|${NOUN}|uma?|o|a|de|do|da|pro|para|pra|no|na|whats|whatsapp|zap|feed|story|stories|status|nova|novo|agora|hoje|ai)\\b`,
  'g',
)
export const hasSubject = (text: string) =>
  plain(text)
    .replace(FILLER, ' ')
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim().length >= 3
const EXIT = /^(sair|cancelar|parar|encerrar)$/
const DECIDE = /^(publicar|descartar) ([a-f0-9]{8})$/

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[*.!?]/g, '')
    .trim()

const day = (date: unknown) => {
  const iso = date instanceof Date ? date.toISOString() : String(date)
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
}

const choose = (number: string, intro: string, options: string[], button: string): Message => ({
  number,
  text: `${intro}\n\n${options.map((o, i) => `*${i + 1}.* ${o}`).join('\n')}\n\nResponda com o número. Para sair, escreva *sair*.`,
  list: { button, rows: options.map((title, i) => ({ id: String(i + 1), title })) },
})

const picked = (text: string, size: number) => {
  const n = /^(\d{1,2})$/.exec(text)?.[1]
  const index = n ? Number(n) - 1 : -1
  return index >= 0 && index < size ? index : -1
}

/** The spaces whose profile phone is this sender, among those the channel is configured for. */
export async function ownedSpaces(pool: TenantPool, spaces: OwnerSpace[], number: string) {
  const phone = recordPhone(number)
  const owned: Owned[] = []
  for (const space of spaces) {
    try {
      const row = await withClinicTransaction(
        pool,
        space.identityId,
        space.clinicId,
        'marketing:manage',
        async (conn, tenant) =>
          (
            await conn.query(
              `SELECT c.name, coalesce(p.whatsapp_phone, p.contact_phone) AS phone
                 FROM luminix.clinics c JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
                WHERE c.id = $1`,
              [tenant.clinicId],
            )
          ).rows[0],
      )
      if (row?.phone === phone) owned.push({ ...space, name: String(row.name) })
    } catch {
      // The configured identity cannot manage marketing there: the space is simply not offered.
    }
  }
  return owned
}

export const ownerArtKey = (number: string) =>
  digest('owner-art:' + recordPhone(number)).toString('hex')

const photoGuide =
  'Me manda primeiro a foto do *antes* e depois a do *depois*. Vou juntar as duas em *uma imagem* e perguntar o título antes de criar 😊'

/** The literal title in "troque o título por X" (or in quotes); empty when none was given. */
const titleIn = (raw: string) =>
  (
    /\b(?:texto|título|titulo|frase)\b.*?(?:\bpor\b|\bpara\b|\bpra\b|:)\s*(.+)$/i.exec(raw)?.[1] ??
    /["“]([^"”]+)["”]/.exec(raw)?.[1] ??
    ''
  )
    .trim()
    .replace(/^["“]|["”][.!]?$/g, '')
    .trim()

/** A change to the latest art, when the conversation no longer holds it. Null: nothing to change. */
export async function adjustArt(
  deps: OwnerArtDeps,
  input: OwnerArtInput,
  change: string,
  title: string,
): Promise<Message | null> {
  if (!deps.enabled) return null
  const number = input.number
  for (const space of await ownedSpaces(deps.pool, input.spaces, number)) {
    const ref = digest(JSON.stringify(['art-adjust', number, input.messageId])).toString('hex')
    try {
      const made = await withClinicTransaction(
        deps.pool,
        space.identityId,
        space.clinicId,
        'marketing:manage',
        async (conn, tenant) => {
          const piece = await remakeWhatsappArt(
            conn,
            tenant.clinicId,
            change.slice(0, 600),
            title.slice(0, 60),
            deps.config,
          )
          if (!piece) return null
          const claim = await conn.query('SELECT luminix.claim_whatsapp_dispatch($1) AS claimed', [
            ref,
          ])
          if (!claim.rows[0]?.claimed) throw new Error('repeated')
          await conn.query('SELECT luminix.request_whatsapp_art($1, $2)', [
            tenant.clinicId,
            piece.generationId,
          ])
          return piece
        },
        { guardWrites: true },
      )
      if (made)
        return { number, text: 'Vou refazer a sua arte com esse ajuste e já te mando aqui 🎨' }
    } catch (error) {
      const code = (error as { code?: string }).code
      if ((error as Error).message === 'repeated')
        return { number, text: 'Já recebi esse pedido 😊' }
      deps.log.warn({ event: 'whatsapp_art_adjust_failed', code })
      return {
        number,
        text:
          code === '55000'
            ? 'Você atingiu o limite de artes deste mês.'
            : 'Não consegui refazer agora. Pode tentar de novo em instantes?',
      }
    }
  }
  return null
}

export async function ownerArt(deps: OwnerArtDeps, input: OwnerArtInput): Promise<Message | null> {
  const { db, pool } = deps
  const number = input.number
  const text = plain(input.text)
  const key = ownerArtKey(number)
  const state = (await db.query('SELECT luminix.read_whatsapp_chat($1) AS chat', [key])).rows[0]
    ?.chat as State | null
  const decision = DECIDE.exec(text)
  const trigger = artRequest(text)
  const comparison = /\bantes\s*(?:e|x|\/)\s*depois\b/.test(text)
  const edit =
    /\b(?:substitu\w*|troqu\w*|troc\w*|mud\w*|alter\w*|corrij\w*)\b.{0,40}\b(?:texto|titulo|frase)\b/.test(
      text,
    )
  if (state?.data.last === input.messageId)
    return state.data.photos ? { number, text: 'Já recebi esse pedido 😊' } : null
  const photos = state?.data.photos
  const visual =
    /\b(tire|tira|retire|retira|remova|remove|reduza|aumente|diminua|deixe|deixa|refaz|refaca|refazer|inverta|ajuste|mude|troque|coloque|sem a mulher|so as duas fotos)\b/.test(
      text,
    )
  if (
    photos &&
    state.data.about &&
    /^(obrigad[oa]|ok|valeu|perfeito|ficou (legal|lindo|otimo))$/.test(text)
  )
    return null
  // Cheap exit before touching any space.
  if (
    !state &&
    !decision &&
    !trigger &&
    !comparison &&
    !edit &&
    !(visual && /\b(fotos?|imagens?|artes?|mulher da frente|montagem)\b/.test(text))
  )
    return null
  const owned = await ownedSpaces(pool, input.spaces, number)
  if (!owned.length) return null

  const save = (clinicId: string | null, step: Step, data: State['data']) =>
    db.query('SELECT luminix.save_whatsapp_chat($1, $2, $3, $4)', [
      key,
      clinicId,
      step,
      JSON.stringify({ ...data, last: input.messageId }),
    ])
  const clear = () => db.query('SELECT luminix.clear_whatsapp_chat($1)', [key])
  const say = (message: string): Message => ({ number, text: message })

  if (decision) return decide(deps, owned, number, decision[1] === 'publicar', decision[2]!)
  if (EXIT.test(text)) {
    await clear()
    return say('Tudo bem! Quando quiser criar, é só escrever *arte* ou *banner*. 🎨')
  }
  if (!deps.enabled) {
    await clear()
    return say('A criação de artes está indisponível agora. Tente pelo painel mais tarde.')
  }

  if (state?.data.receivingAt && !comparison && !trigger) {
    if (
      Date.now() - state.data.receivingAt > 300000 ||
      /\b(suporte|atendente|humano|conta|pagamento|plano)\b/.test(text)
    )
      return null
    return say('Estou esperando as duas fotos. Assim que chegarem, vou pedir o título 😊')
  }
  if (comparison && !edit && !(photos && visual)) {
    if (photos && !state?.data.about)
      return say('Já tenho as duas fotos. Qual título você quer na imagem?')
    await clear()
    return say(photoGuide)
  }
  if (
    !photos &&
    visual &&
    /\b(fotos?|imagens?|artes?|mulher da frente|montagem)\b/.test(text) &&
    !trigger
  )
    return (
      (await adjustArt(deps, input, input.text.trim(), titleIn(input.text.trim()))) ??
      say('Pode reenviar as duas fotos na ordem? Assim consigo aplicar o ajuste à montagem certa.')
    )
  if (edit && !photos && !titleIn(input.text.trim()))
    return say('Qual título devo colocar? Escreva assim: *troque o título por* e o texto.')
  if (edit && !photos)
    return (
      (await adjustArt(deps, input, input.text.trim(), titleIn(input.text.trim()))) ??
      say(
        'Não encontrei as fotos dessa arte na conversa recente. Se for um antes e depois, pode reenviar as duas na ordem?',
      )
    )
  if (photos && (!trigger || edit || visual)) {
    const space = owned.find((s) => s.clinicId === state?.clinicId)
    if (!space) return null
    if (/\b(suporte|atendente|humano)\b/.test(text)) return null
    const raw = input.text.trim()
    const previous = state?.data.about
    let change = ''
    let replacement = ''
    if (previous && !edit) {
      if (raw === previous) return say('Já recebi esse título 😊 Quer ajustar algo na imagem?')
      if (/\b(plano|cobranca|senha|fatura|assinatura)\b/.test(text)) return null
      if (visual && !/\b(titulo|texto|frase)\b/.test(text)) change = raw.slice(0, 600)
      else {
        const feedback = await artFeedback(deps.config, previous, raw)
        if (feedback?.action === 'other') return null
        if (feedback?.action !== 'revise')
          return say(
            'O que você quer mudar na montagem? Posso ajustar o fundo, a posição das fotos ou o título.',
          )
        change = feedback.change.slice(0, 600)
        replacement = feedback.title.trim()
        if (replacement && !raw.toLowerCase().includes(replacement.toLowerCase()))
          return say('Qual é o título exato que você quer na arte?')
      }
    }
    if (
      change &&
      /\b(inverta|inverte|inverter|troque|troca)\b/.test(text) &&
      /\b(ordem|posicao das fotos|antes pelo depois|fotos de lugar)\b/.test(text)
    ) {
      const original = photos.before
      photos.before = photos.after
      photos.after = original
    }
    const changes = [...(state?.data.changes ?? []), ...(change ? [change] : [])].slice(-4)
    const title = (edit ? titleIn(raw) : replacement || previous || raw)
      .trim()
      .replace(/^["“]|["”][.!]?$/g, '')
      .trim()
    if (
      !title ||
      title.length > 60 ||
      !/\p{L}/u.test(title) ||
      /[?\n]/.test(title) ||
      /^(sim|ok|oi|obrigad[oa]|antes|depois|pode criar)$/i.test(title)
    ) {
      await save(space.clinicId, 'art_about', { photos, changes })
      return say('Qual título devo colocar? Mande só a frase, com até 60 caracteres.')
    }
    const ref = digest(JSON.stringify(['ba-title', key, input.messageId])).toString('hex')
    const claim = await db.query('SELECT luminix.claim_whatsapp_dispatch($1) AS claimed', [ref])
    if (!claim.rows[0]?.claimed) return say('Já recebi esse pedido 😊')
    try {
      await withClinicTransaction(
        pool,
        space.identityId,
        space.clinicId,
        'marketing:manage',
        async (conn, tenant) => {
          const piece = await createPiece(
            conn,
            tenant.clinicId,
            randomUUID(),
            {
              objective: 'service',
              formats: ['portrait'],
              family: 'auto',
              mode: 'auto',
              instructions: JSON.stringify({ titulo: title, ajustesEmOrdem: changes }),
              exactHeadline: title,
              beforePhotoId: photos.before,
              afterPhotoId: photos.after,
            },
            deps.config,
          )
          await conn.query('SELECT luminix.request_whatsapp_art($1, $2)', [
            tenant.clinicId,
            piece.generationId,
          ])
        },
        { guardWrites: true },
      )
    } catch (error) {
      deps.log.warn({
        event: 'whatsapp_before_after_request_failed',
        code: (error as { code?: string }).code,
      })
      return say(
        (error as { code?: string }).code === '55000'
          ? 'Você atingiu o limite de artes deste mês.'
          : 'Não consegui iniciar a criação. Pode tentar de novo em instantes?',
      )
    }
    await save(space.clinicId, 'art_about', { photos, about: title, changes })
    if (previous)
      return say(
        `Vou refazer com as mesmas duas fotos e o título “${title}”. ${/mulher|pessoa|modelo/.test(text) ? 'Sem ninguém na frente das fotos. ' : ''}Te mando uma imagem assim que ficar pronta 😊`,
      )
    return say(
      `Vou criar *uma imagem* com as duas fotos e o título “${title}”. Te mando aqui assim que ficar pronta 😊`,
    )
  }

  /** Feed/WhatsApp unless asked otherwise; with a subject it is made right away. */
  async function start(space: Owned, kind: Kind = 'portrait', about?: string): Promise<Message> {
    if (kind === 'banner') return askRental(space)
    if (about) return create(space, { kind, about })
    await save(space.clinicId, 'art_about', { kind })
    return say(
      'Sobre o que é a arte? ✨ Escreva do seu jeito.\nEx.: _20% em design de sobrancelhas até sexta_',
    )
  }

  async function askRental(space: Owned): Promise<Message> {
    const rows = await withClinicTransaction(
      pool,
      space.identityId,
      space.clinicId,
      'marketing:manage',
      async (conn, tenant) =>
        (
          await conn.query(
            `SELECT r.id, e.name, r.starts_on, r.ends_on
               FROM luminix.resource_rentals r
               JOIN luminix.resources e ON e.clinic_id = r.clinic_id AND e.id = r.resource_id
              WHERE r.clinic_id = $1 AND r.available AND r.ends_on >= luminix.clinic_today()
              ORDER BY r.starts_on LIMIT 8`,
            [tenant.clinicId],
          )
        ).rows,
    )
    if (!rows.length) {
      await clear()
      return say(
        'O banner do app anuncia um atendimento especial, e não há nenhuma data liberada. Libere o dia do aparelho no painel (Aparelhos) e peça o *banner* de novo.',
      )
    }
    const rentals = rows.map((r) => ({
      id: String(r.id),
      label: `${String(r.name).slice(0, 30)} ${day(r.starts_on)}${String(r.starts_on) === String(r.ends_on) ? '' : ` a ${day(r.ends_on)}`}`,
    }))
    if (rentals.length === 1) return create(space, { kind: 'banner', rental: rentals[0]! })
    await save(space.clinicId, 'art_rental', { kind: 'banner', rentals })
    return choose(
      number,
      'Banner de qual atendimento especial?',
      rentals.map((r) => r.label),
      'Ver datas',
    )
  }

  async function create(space: Owned, data: State['data']): Promise<Message> {
    await clear()
    // A repeated webhook must not draw (and charge) the same request twice.
    const ref = digest(JSON.stringify(['art-new', number, input.messageId])).toString('hex')
    const claim = await db.query('SELECT luminix.claim_whatsapp_dispatch($1) AS claimed', [ref])
    if (!claim.rows[0]?.claimed) return say('Já recebi esse pedido 😊')
    try {
      const made = await withClinicTransaction(
        pool,
        space.identityId,
        space.clinicId,
        'marketing:manage',
        async (conn, tenant) => {
          const requestKey = randomUUID()
          let piece: { generationId: string } | null
          if (data.kind === 'banner')
            piece = await createRentalBanner(
              conn,
              tenant.clinicId,
              data.rental!.id,
              requestKey,
              deps.config,
            )
          else {
            const services = (
              await conn.query(
                "SELECT id, name FROM luminix.services WHERE clinic_id = $1 AND status = 'active'",
                [tenant.clinicId],
              )
            ).rows
            const about = plain(data.about!)
            const service = services
              .filter((s) => about.includes(plain(String(s.name))))
              .sort((a, b) => String(b.name).length - String(a.name).length)[0]
            piece = await createPiece(
              conn,
              tenant.clinicId,
              requestKey,
              {
                objective: /promo|desconto|%/.test(about) ? 'promotion' : 'booking',
                formats: [data.kind!],
                family: 'auto',
                mode: 'auto',
                instructions: data.about,
                serviceId: service ? String(service.id) : null,
              },
              deps.config,
            )
          }
          if (piece)
            await conn.query('SELECT luminix.request_whatsapp_art($1, $2)', [
              tenant.clinicId,
              piece.generationId,
            ])
          return piece
        },
        { guardWrites: true },
      )
      if (!made)
        return say(
          'Esse atendimento já tem um banner. Veja em *Marketing* no painel para publicar ou refazer.',
        )
      return say(
        data.kind === 'portrait'
          ? 'Já estou criando a sua arte para o feed e WhatsApp 🎨 Te mando assim que ficar pronta. Se quiser em story, é só pedir.'
          : 'Pedido feito! 🎨 Vou criar uma imagem e te mando assim que ficar pronta.',
      )
    } catch (error) {
      const failure = error as { code?: string; statusCode?: number; message?: string }
      if (failure.statusCode === 402)
        return say('Seu plano está em modo leitura. Regularize no painel para criar artes.')
      if (failure.code === '55000')
        return say('O limite de artes deste mês foi atingido. Veja em *Marketing* no painel.')
      deps.log.warn({
        event: 'whatsapp_art_failed',
        code: failure.code,
        status: failure.statusCode,
      })
      return say('Não consegui criar agora. Tente de novo em instantes ou crie pelo painel.')
    }
  }

  const spaceOf = (id: string | null) => owned.find((s) => s.clinicId === id)

  if (trigger) {
    const word = trigger
    const kind: Kind =
      word === 'banner' ? 'banner' : /\b(story|stories|status)\b/.test(text) ? 'story' : 'portrait'
    // The whole message is the subject, as typed: "faça uma arte para o natal".
    const about = hasSubject(input.text) ? input.text.trim().slice(0, 300) : undefined
    if (owned.length > 1) {
      await save(null, 'art_space', {
        spaces: owned.map((s) => ({ id: s.clinicId, name: s.name })),
        kind,
        about,
      })
      return choose(
        number,
        'Para qual espaço?',
        owned.map((s) => s.name),
        'Ver espaços',
      )
    }
    return start(owned[0]!, kind, about)
  }

  const data = state!.data
  if (state!.step === 'art_space') {
    const index = picked(text, data.spaces?.length ?? 0)
    const space = index >= 0 ? spaceOf(data.spaces![index]!.id) : undefined
    if (!space)
      return choose(
        number,
        'Para qual espaço?',
        (data.spaces ?? []).map((s) => s.name),
        'Ver espaços',
      )
    return start(space, data.kind, data.about)
  }
  const space = spaceOf(state!.clinicId)
  if (!space) return null
  switch (state!.step) {
    case 'art_about': {
      const about = input.text.trim().slice(0, 300)
      if (about.length < 4) return start(space, data.kind)
      return create(space, { kind: data.kind, about })
    }
    case 'art_rental': {
      const index = picked(text, data.rentals?.length ?? 0)
      if (index < 0) return askRental(space)
      return create(space, { kind: 'banner', rental: data.rentals![index]! })
    }
    default:
      return null
  }
}

/** PUBLICAR / DESCARTAR <referência>: the owner decides the banner clients will see. */
async function decide(
  deps: OwnerArtDeps,
  owned: Owned[],
  number: string,
  publish: boolean,
  code: string,
): Promise<Message | null> {
  for (const space of owned) {
    const banner = await withClinicTransaction(
      deps.pool,
      space.identityId,
      space.clinicId,
      'marketing:manage',
      async (conn, tenant) =>
        (
          await conn.query(
            `SELECT b.generation_id, g.final_key, c.slug
               FROM luminix.marketing_app_banners b
               JOIN luminix.marketing_generations g
                 ON g.clinic_id = b.clinic_id AND g.id = b.generation_id
               JOIN luminix.clinics c ON c.id = b.clinic_id
              WHERE b.clinic_id = $1 AND b.status = 'pending' AND g.final_key IS NOT NULL
                AND left(b.generation_id::text, 8) = $2`,
            [tenant.clinicId, code],
          )
        ).rows[0],
    )
    if (!banner) continue
    const generation = String(banner.generation_id)
    let publicKey: string | null = null
    if (publish) {
      publicKey = `${space.clinicId}/marketing-banners/${generation}-${randomUUID().slice(0, 8)}.jpg`
      await deps.storage.publish(
        publicKey,
        await deps.storage.get(String(banner.final_key)),
        'image/jpeg',
      )
    }
    await withClinicTransaction(
      deps.pool,
      space.identityId,
      space.clinicId,
      'marketing:manage',
      async (conn, tenant) =>
        conn.query('SELECT luminix.decide_marketing_app_banner($1, $2, $3, $4)', [
          tenant.clinicId,
          generation,
          publish ? 'approved' : 'removed',
          publicKey,
        ]),
      { guardWrites: true },
    )
    if (publish && banner.slug) await invalidatePublicClinic(String(banner.slug), deps.log)
    return {
      number,
      text: publish
        ? 'Publicado! 🎉 O banner já aparece no app e na área da cliente.'
        : 'Descartado. Se quiser outro, escreva *banner*.',
    }
  }
  return { number, text: 'Não encontrei um banner esperando essa resposta.' }
}

/** Pieces asked by WhatsApp that finished: sent back once (the dispatch key). */
export async function artDeliveries(
  pool: TenantPool,
  storage: MarketingStorage,
  channel: { phones: string[]; open?: boolean },
  clinicId: string,
  identityId: string,
): Promise<Notice[]> {
  return withClinicTransaction(
    pool,
    identityId,
    clinicId,
    'marketing:manage',
    async (conn, tenant) => {
      const profile = (
        await conn.query(
          'SELECT coalesce(whatsapp_phone, contact_phone) AS phone FROM luminix.clinic_profiles WHERE clinic_id = $1',
          [tenant.clinicId],
        )
      ).rows[0]
      const number = channel.open
        ? String(profile?.phone ?? '').slice(1)
        : channel.phones.find((p) => recordPhone(p) === profile?.phone)
      if (!number) return []
      const rows = (
        await conn.query(
          `SELECT g.id, g.status, g.final_key, art.caption, b.generation_id IS NOT NULL AS banner
             FROM luminix.whatsapp_art_requests w
             JOIN luminix.marketing_generations g
               ON g.clinic_id = w.clinic_id AND g.id = w.generation_id
             LEFT JOIN luminix.marketing_app_banners b
               ON b.clinic_id = g.clinic_id AND b.generation_id = g.id
             LEFT JOIN luminix.marketing_creatives art
               ON art.clinic_id = g.clinic_id AND art.id = g.creative_id
            WHERE w.clinic_id = $1 AND g.status IN ('ready', 'attention', 'failed')
              AND w.created_at > now() - interval '24 hours'`,
          [tenant.clinicId],
        )
      ).rows
      return rows.map((row): Notice => {
        const key = `art-request:${row.id}`
        const final = String(row.final_key ?? '')
        if (row.status === 'failed' || !final.startsWith(tenant.clinicId + '/marketing/'))
          return {
            key,
            message: {
              number,
              text: 'Não consegui criar a sua arte desta vez. 😕 Tente pedir de novo ou crie pelo painel.',
            },
          }
        const code = String(row.id).slice(0, 8)
        const check = row.status === 'attention' ? '\n\n⚠️ Confira o texto antes de usar.' : ''
        return {
          key,
          message: async () => ({
            number,
            imageUrl: await storage.url(final),
            text: row.banner
              ? `Seu banner ficou pronto! 🎨${check}\n\nResponda *PUBLICAR ${code}* para aparecer no app e na área da cliente, ou *DESCARTAR ${code}*.`
              : `Sua arte ficou pronta! 🎨${check}\n\nEla também está em *Marketing* no painel.`,
            then:
              !row.banner && row.caption
                ? [{ number, text: String(row.caption).slice(0, 2000) }]
                : undefined,
          }),
        }
      })
    },
  )
}
