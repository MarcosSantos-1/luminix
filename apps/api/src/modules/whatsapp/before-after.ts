import { randomUUID } from 'node:crypto'
import sharp, { type OverlayOptions } from 'sharp'
import type { FastifyBaseLogger } from 'fastify'
import type { SqlConnection } from '../../shared/database/migrations.js'
import { withClinicTransaction, type TenantPool } from '../../shared/tenant/clinic-transaction.js'
import { uploadMediaVariant } from '../clinics/media-storage.js'
import { businessContext } from '../marketing/context.js'
import type { MarketingConfig } from '../marketing/engine/config.js'
import { createPiece } from '../marketing/requests.js'
import { font, textPath, textWidth } from '../marketing/engine/fonts.js'
import { mix, paletteOf } from '../marketing/engine/identity.js'
import type { MarketingStorage } from '../marketing/engine/storage.js'
import { recordPhone } from './booking-chat.js'
import type { OwnerSpace } from './owner-art.js'
import { digest, type Message } from './provider.js'

// Antes e depois pelo WhatsApp (ADR-051): a dona manda duas fotos para o número de suporte e
// recebe a montagem lado a lado com a marca do espaço. Montagem por código: as fotos reais não
// passam por IA nem são retocadas (antes e depois alterado seria propaganda enganosa).

export type BeforeAfterDeps = {
  db: SqlConnection
  pool: TenantPool
  storage: MarketingStorage
  log: FastifyBaseLogger
  /** Sends one message under a claim key; anything but 'accepted' means someone else did it. */
  send: (key: string, message: Message | (() => Promise<Message>)) => Promise<string>
  /** Read, "digitando…" and a pause sized to the text, like a person (support number pace). */
  pace: (text: string) => Promise<void>
  download: (url: string) => Promise<Buffer>
  /** Time for a second photo sent together with the first to arrive (on any machine). */
  settle?: number
  sleep: (ms: number) => Promise<void>
  /** The creative engine: with it, an AI piece with the two photos follows the montage. */
  marketing?: MarketingConfig
  /** Saves the pair in the library and asks for the piece (tests pass their own). */
  art?: (space: OwnerSpace, before: Buffer, after: Buffer, caption: string) => Promise<void>
  /** The space's name, colors and logo (tests pass a fixed one). */
  brand?: (space: OwnerSpace) => Promise<Brand>
}

export type Photo = { id: string; number: string; url: string; caption: string; sentAt: Date }

export const WAIT_TEXT =
  'Recebi as duas fotos! 📸 Aguarde só um segundinho que vou montar o antes e depois pra você ✨'
export const FIRST_TEXT =
  'Recebi sua foto! 📸 Se for um *antes e depois*, me manda agora a foto do *depois* que eu monto pra você.\n\nSe for outra coisa, me conta por texto o que você precisa 😊'
export const DONE_TEXT =
  'Prontinho! ✨ Aqui está o seu antes e depois.\n\nSe as fotos ficaram trocadas, é só mandar de novo: primeiro a do *antes*, depois a do *depois*.'
export const ART_TEXT =
  'E já estou criando com IA uma arte completa para o Instagram com essas fotos 🎨 Leva uns minutinhos, te mando aqui quando ficar pronta.'
export const ART_FAILED_TEXT =
  'Não consegui começar a arte com IA agora 😕 Você pode criar em *Marketing* no painel, com as fotos que já ficaram na pasta *Antes e depois*.'
export const FAILED_TEXT =
  'Não consegui abrir essa foto 😕 Pode mandar de novo? Se puder, envie como foto (não como documento).'

/** Photos sent further apart than this are not one before/after. */
const PAIR_WINDOW = 5 * 60_000

const chatOf = (number: string) => digest('before-after:' + recordPhone(number)).toString('hex')

/** Phone photos come in any size and orientation: upright, at most 1600 px, JPEG. */
export async function normalized(bytes: Buffer) {
  return sharp(bytes, { failOn: 'error', limitInputPixels: 80_000_000 })
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer()
}

export type Brand = {
  name: string
  primary: string
  dark: string
  light: string
  logo: Buffer | null
}

/** 1080×1350 (feed 4:5): two photos of the same size side by side, labels and the space's mark. */
export async function montage(before: Buffer, after: Buffer, brand: Brand) {
  const W = 1080
  const H = 1350
  const pad = 36
  const gap = 14
  const footer = 190
  const pw = Math.floor((W - pad * 2 - gap) / 2)
  const ph = H - pad - footer
  const panel = (bytes: Buffer) =>
    sharp(bytes)
      .resize(pw, ph, { fit: 'cover', position: sharp.strategy.attention })
      .jpeg({ quality: 92 })
      .toBuffer()
  const [left, right] = await Promise.all([panel(before), panel(after)])
  const strong = font(['manrope', 800])
  const label = (text: string, x: number) => {
    const size = 30
    const tracking = 0.12
    const w = Math.ceil(textWidth(strong, text, size, tracking)) + 48
    return `<rect x="${x + 20}" y="${pad + 20}" width="${w}" height="56" rx="28" fill="${brand.primary}"/>
      <path d="${textPath(strong, text, size, x + 44, pad + 59, tracking)}" fill="#ffffff"/>`
  }
  // The name of the space, shrunk to fit beside the logo.
  const nameFace = font(['manrope', 800])
  const logoBox = brand.logo ? 120 : 0
  const room = W - pad * 2 - (logoBox ? logoBox + 28 : 0)
  let size = 46
  while (size > 24 && textWidth(nameFace, brand.name, size) > room) size -= 2
  const nameWidth = Math.min(room, textWidth(nameFace, brand.name, size))
  const block = (logoBox ? logoBox + 28 : 0) + nameWidth
  const startX = Math.round((W - block) / 2)
  const nameX = startX + (logoBox ? logoBox + 28 : 0)
  const footY = H - footer
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    ${label('ANTES', pad)}
    ${label('DEPOIS', pad + pw + gap)}
    <path d="${textPath(nameFace, brand.name, size, nameX, footY + footer / 2 + size * 0.36)}" fill="${brand.dark}"/>
  </svg>`
  const base = sharp({
    create: { width: W, height: H, channels: 3, background: brand.light },
  })
  const layers: OverlayOptions[] = [
    { input: left, left: pad, top: pad },
    { input: right, left: pad + pw + gap, top: pad },
    // Labels and the name, as vector paths over the photos.
    { input: Buffer.from(svg), left: 0, top: 0 },
  ]
  if (brand.logo) {
    const logo = await sharp(brand.logo)
      .resize(logoBox, logoBox, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer()
      .catch(() => null)
    if (logo)
      layers.push({ input: logo, left: startX, top: footY + Math.round((footer - logoBox) / 2) })
  }
  return base.composite(layers).jpeg({ quality: 90 }).toBuffer()
}

/** A library photo needs its two webp sizes (480 and 1600 on the longest side). */
async function libraryPhoto(
  conn: Parameters<Parameters<typeof withClinicTransaction>[4]>[0],
  clinicId: string,
  bytes: Buffer,
  title: string,
) {
  const folder = async () =>
    (
      await conn.query(
        "SELECT id FROM luminix.media_folders WHERE clinic_id = $1 AND system_key = 'before_after' AND status = 'active' LIMIT 1",
        [clinicId],
      )
    ).rows[0]?.id
  let folderId = await folder()
  if (!folderId) {
    // Reading the library creates the standard folders of a space that never opened it.
    await conn.query('SELECT luminix.read_media_library($1::uuid)', [clinicId])
    folderId = await folder()
  }
  const asset = (
    await conn.query('SELECT * FROM luminix.begin_media_upload($1::uuid, $2::text, $3::uuid)', [
      clinicId,
      'library_photo',
      folderId,
    ])
  ).rows[0]
  const assetId = String(asset.asset_id)
  const variant = async (variant: 'small' | 'large', side: number) =>
    uploadMediaVariant({
      clinicId,
      assetId,
      kind: 'library_photo',
      subjectRef: null,
      variant,
      body: await sharp(bytes)
        .resize(side, side, { fit: 'inside' })
        .webp({ quality: 86 })
        .toBuffer(),
    })
  const small = await variant('small', 480)
  const large = await variant('large', 1600)
  await conn.query(
    'SELECT * FROM luminix.complete_media_upload($1::uuid, $2::uuid, $3::integer, $4::integer)',
    [clinicId, assetId, small.bytes, large.bytes],
  )
  return String(
    (
      await conn.query(
        'SELECT luminix.add_media_item($1::uuid, $2::uuid, $3::uuid, $4::text) AS id',
        [clinicId, folderId, assetId, title],
      )
    ).rows[0]!.id,
  )
}

/** The pair goes to the "Antes e depois" folder and the engine makes a feed piece with it. */
export async function requestArt(
  deps: BeforeAfterDeps & { marketing: MarketingConfig },
  space: OwnerSpace,
  before: Buffer,
  after: Buffer,
  caption: string,
) {
  const day = new Date().toISOString().slice(0, 10)
  const ids = await withClinicTransaction(
    deps.pool,
    space.identityId,
    space.clinicId,
    'media:manage',
    async (conn, tenant) => ({
      before: await libraryPhoto(conn, tenant.clinicId, before, `Antes (WhatsApp ${day})`),
      after: await libraryPhoto(conn, tenant.clinicId, after, `Depois (WhatsApp ${day})`),
    }),
    { guardWrites: true },
  )
  await withClinicTransaction(
    deps.pool,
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
          instructions: [
            'Arte de antes e depois do tratamento com as fotos enviadas.',
            caption ? 'A dona escreveu: ' + caption.slice(0, 300) : '',
          ]
            .filter(Boolean)
            .join(' '),
          serviceId: null,
          beforePhotoId: ids.before,
          afterPhotoId: ids.after,
        },
        deps.marketing,
      )
      // Delivered by the notices cycle when it is ready, like any art asked by WhatsApp.
      await conn.query('SELECT luminix.request_whatsapp_art($1, $2)', [
        tenant.clinicId,
        piece.generationId,
      ])
    },
    { guardWrites: true },
  )
}

async function brandOf(deps: BeforeAfterDeps, space: OwnerSpace): Promise<Brand> {
  const context = await withClinicTransaction(
    deps.pool,
    space.identityId,
    space.clinicId,
    'marketing:manage',
    (conn, tenant) => businessContext(conn, tenant.clinicId),
  )
  const palette = paletteOf(context.identity)
  const logo = context.logoKey
    ? await deps.storage.get(context.logoKey, !context.logoPrivate).catch(() => null)
    : null
  return {
    name: context.business.name.slice(0, 60),
    primary: palette.primary,
    dark: palette.dark,
    light: mix(palette.light, '#ffffff', 0.4),
    logo,
  }
}

/**
 * A photo from a space owner on the support number. Saved, then after a short wait whoever sees
 * two photos waiting (and wins the claim) answers and builds the montage; a lone photo gets the
 * question for the second one.
 */
export async function ownerPhoto(deps: BeforeAfterDeps, space: OwnerSpace, photo: Photo) {
  const chat = chatOf(photo.number)
  let bytes: Buffer
  try {
    bytes = await normalized(await deps.download(photo.url))
  } catch (error) {
    deps.log.warn({ event: 'whatsapp_photo_unreadable', error: (error as Error).message })
    await deps.pace(FAILED_TEXT)
    await deps.send('ba-failed:' + photo.id, { number: photo.number, text: FAILED_TEXT })
    return
  }
  const key = `${space.clinicId}/whatsapp/before-after/${randomUUID()}.jpg`
  await deps.storage.put(key, bytes, 'image/jpeg')
  await deps.db.query('SELECT luminix.add_whatsapp_photo($1, $2, $3, $4, $5)', [
    chat,
    photo.id,
    space.clinicId,
    key,
    photo.sentAt.toISOString(),
  ])
  await deps.sleep(deps.settle ?? 4000)
  const pending = (await deps.db.query('SELECT * FROM luminix.pending_whatsapp_photos($1)', [chat]))
    .rows as { message_id: string; clinic_id: string; object_key: string; sent_at: unknown }[]
  if (!pending.some((p) => p.message_id === photo.id)) return
  // Only photos sent close to this one pair with it: a lone photo of an earlier try is dropped.
  const near = (p: (typeof pending)[0]) =>
    Math.abs(new Date(String(p.sent_at)).getTime() - photo.sentAt.getTime()) <= PAIR_WINDOW
  const stale = pending.filter((p) => !near(p))
  if (stale.length) {
    await deps.db.query('SELECT luminix.use_whatsapp_photos($1, $2)', [
      chat,
      stale.map((p) => p.message_id),
    ])
    await deps.storage.remove(stale.map((p) => p.object_key)).catch(() => undefined)
  }
  const fresh = pending.filter(near)
  if (fresh.length < 2) {
    await deps.pace(FIRST_TEXT)
    await deps.send('ba-first:' + photo.id, { number: photo.number, text: FIRST_TEXT })
    return
  }
  // The last two sent: a third photo in the burst means the first one was a mistake.
  const [before, after] = fresh.slice(-2) as [(typeof fresh)[0], (typeof fresh)[0]]
  const extra = fresh.slice(0, -2)
  if (photo.id !== before.message_id && photo.id !== after.message_id) return
  const pair = before.message_id + '+' + after.message_id
  await deps.pace(WAIT_TEXT)
  const status = await deps.send('ba-wait:' + pair, { number: photo.number, text: WAIT_TEXT })
  if (status !== 'accepted') return
  await deps.db.query('SELECT luminix.use_whatsapp_photos($1, $2)', [
    chat,
    [...extra, before, after].map((p) => p.message_id),
  ])
  try {
    const brand = await (deps.brand ?? ((s) => brandOf(deps, s)))(space)
    const beforeBytes = await deps.storage.get(before.object_key)
    const afterBytes = await deps.storage.get(after.object_key)
    const result = await montage(beforeBytes, afterBytes, brand)
    const final = `${space.clinicId}/whatsapp/before-after/${randomUUID()}-final.jpg`
    await deps.storage.put(final, result, 'image/jpeg')
    const status = await deps.send('ba-done:' + pair, async () => ({
      number: photo.number,
      text: DONE_TEXT,
      imageUrl: await deps.storage.url(final),
    }))
    const art =
      deps.art ??
      (deps.marketing
        ? (s: OwnerSpace, b: Buffer, a: Buffer, c: string) =>
            requestArt({ ...deps, marketing: deps.marketing! }, s, b, a, c)
        : null)
    if (status === 'accepted' && art) {
      try {
        await art(space, beforeBytes, afterBytes, photo.caption)
        await deps.pace(ART_TEXT)
        await deps.send('ba-art:' + pair, { number: photo.number, text: ART_TEXT })
      } catch (error) {
        deps.log.warn({
          event: 'whatsapp_before_after_art_failed',
          error: (error as Error).message,
        })
        await deps.pace(ART_FAILED_TEXT)
        await deps.send('ba-art-failed:' + pair, { number: photo.number, text: ART_FAILED_TEXT })
      }
    }
  } catch (error) {
    deps.log.warn({ event: 'whatsapp_before_after_failed', error: (error as Error).message })
    await deps.send('ba-error:' + pair, {
      number: photo.number,
      text: 'Tive um probleminha para montar agora 😕 Pode mandar as duas fotos de novo?',
    })
  } finally {
    // The originals are client photos: only the montage stays.
    await deps.storage
      .remove([...extra, before, after].map((p) => p.object_key))
      .catch(() => undefined)
  }
}
