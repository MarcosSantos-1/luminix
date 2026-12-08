import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { marketingConfig } from '../src/modules/marketing/engine/config.js'
import type { MarketingStorage } from '../src/modules/marketing/engine/storage.js'
import {
  artDeliveries,
  artRequest,
  ownerArt,
  type OwnerArtDeps,
} from '../src/modules/whatsapp/owner-art.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// ADR-052 §8: the owner asks for art and the app banner by WhatsApp. No AI call here: the piece
// is only queued; the worker's result is simulated in the database.
const owner = '5511999990000'
let db: PGlite
let connection: SqlConnection
let clinic: string
let identity: string
let rental: string
let deps: OwnerArtDeps
let sequence = 0
const published: string[] = []

const sql = async (text: string, values: unknown[] = []) =>
  (await db.query<Record<string, unknown>>(text, values)).rows
async function asOwner<T>(work: () => Promise<T>) {
  await db.exec('RESET ROLE')
  try {
    return await work()
  } finally {
    await db.exec('SET ROLE luminix_api')
  }
}
const say = (text: string, number = owner) =>
  ownerArt(deps, {
    spaces: [{ clinicId: clinic, identityId: identity }],
    number,
    text,
    messageId: `wamid.${++sequence}`,
  })
const pool = () => ({ connect: async () => ({ ...connection, release: () => {} }) })

beforeAll(async () => {
  db = new PGlite()
  connection = {
    async query(text, values) {
      if (values) return db.query(text, values)
      const results = await db.exec(text)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  identity = String(
    (await sql("SELECT * FROM luminix.resolve_staff_identity('dona-arte')"))[0]!.identity_id,
  )
  clinic = String(
    (
      await sql('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        'Studio Arte',
      ])
    )[0]!.clinic_id,
  )
  await sql("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
  await sql("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  await sql(
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone, public_enabled)
     VALUES ($1, 'Dona', 'dona@example.com', $2, true)`,
    [clinic, '+' + owner],
  )
  await sql(
    `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes)
     VALUES ($1, 'Design de sobrancelhas', 8000, 30)`,
    [clinic],
  )
  const equipment = (
    await sql(
      "INSERT INTO luminix.resources (clinic_id, name, type) VALUES ($1, 'Laser', 'equipment') RETURNING id",
      [clinic],
    )
  )[0]!.id
  rental = String(
    (
      await sql(
        `INSERT INTO luminix.resource_rentals (clinic_id, resource_id, starts_on, ends_on)
         VALUES ($1, $2, luminix.clinic_today() + 3, luminix.clinic_today() + 4) RETURNING id`,
        [clinic, equipment],
      )
    )[0]!.id,
  )
  const storage = {
    ready: () => true,
    url: async (key: string) => `https://media.test/${key}`,
    get: async () => Buffer.from('jpg'),
    publish: async (key: string) => {
      published.push(key)
    },
  } as unknown as MarketingStorage
  deps = {
    db: connection,
    pool: pool(),
    config: { ...marketingConfig({}), clinicMonthlyImages: 10 },
    storage,
    enabled: true,
    log: { warn: () => {}, info: () => {} } as never,
  }
  await db.exec('SET ROLE luminix_api')
})

afterAll(async () => {
  await db.close()
})

/** The engine's result, as the worker would leave it. */
const finish = () =>
  asOwner(async () => {
    await sql(
      `UPDATE luminix.marketing_generations SET status = 'ready',
         final_key = clinic_id::text || '/marketing/' || id::text || '.webp'
       WHERE id IN (SELECT generation_id FROM luminix.whatsapp_art_requests)`,
    )
  })

describe('arte pelo WhatsApp', () => {
  it('understands the usual ways of asking and leaves questions to support', () => {
    for (const text of [
      'criar arte',
      'gera uma imagem pra mim',
      'pode criar uma arte de natal',
      'eu queria um post novo',
      'preciso de um banner',
      'faz um flyer',
      'story',
    ])
      expect(artRequest(text), text).not.toBeNull()
    for (const text of [
      'como faco uma arte',
      'quero ver a arte que gerei',
      'nao recebi a imagem',
      'quanto custa o marketing',
      'oi',
    ])
      expect(artRequest(text), text).toBeNull()
  })

  it('only answers the phone of the space profile, and only to a request', async () => {
    expect(await say('criar arte', '5511888880000')).toBeNull()
    expect(await say('como faço uma arte?')).toBeNull()
    expect(await say('oi')).toBeNull()
  })

  it('asks what and about what, confirms, queues and sends the finished art back', async () => {
    expect((await say('Criar arte'))?.list?.rows.map((r) => r.title)).toEqual([
      'Arte para o feed e WhatsApp',
      'Story',
      'Banner do app',
    ])
    expect((await say('2'))?.text).toContain('Sobre o que é?')
    const summary = await say('20% em Design de Sobrancelhas até sexta')
    expect(summary?.text).toContain('20% em Design de Sobrancelhas até sexta')
    expect(summary?.buttons?.map((b) => b.id)).toEqual(['1', '2'])
    expect((await say('1'))?.text).toContain('Pedido feito')

    const [made] = await asOwner(() =>
      sql(
        `SELECT g.format FROM luminix.whatsapp_art_requests w
           JOIN luminix.marketing_generations g ON g.id = w.generation_id`,
      ),
    )
    expect(made!.format).toBe('story')
    const channel = { phones: [owner] }
    expect(await artDeliveries(pool(), deps.storage, channel, clinic, identity)).toEqual([])
    await finish()
    const [delivery] = await artDeliveries(pool(), deps.storage, channel, clinic, identity)
    if (typeof delivery!.message !== 'function') throw new Error('expected a lazy message')
    const message = await delivery!.message()
    expect(message.imageUrl).toContain(`/${clinic}/marketing/`)
    expect(message.text).toContain('Sua arte ficou pronta')
  })

  it('makes the banner of a released date and publishes it only after the owner says so', async () => {
    const dates = await say('banner')
    expect(dates?.text).toContain('Banner de qual atendimento especial?')
    expect((await say('1'))?.text).toContain('Laser')
    expect((await say('1'))?.text).toContain('Pedido feito')
    await finish()
    const deliveries = await artDeliveries(
      pool(),
      deps.storage,
      { phones: [owner] },
      clinic,
      identity,
    )
    const messages = await Promise.all(
      deliveries.map((d) => (typeof d.message === 'function' ? d.message() : d.message)),
    )
    const code = /PUBLICAR ([a-f0-9]{8})/.exec(messages.map((m) => m.text).join(' '))![1]!
    expect(published).toEqual([])
    expect(await say(`publicar ${code}`, '5511888880000')).toBeNull()
    expect((await say(`PUBLICAR ${code}`))?.text).toContain('Publicado')
    expect(published).toHaveLength(1)
    const [banner] = await asOwner(() =>
      sql('SELECT status FROM luminix.marketing_app_banners WHERE rental_id = $1', [rental]),
    )
    expect(banner!.status).toBe('approved')
    expect((await say(`publicar ${code}`))?.text).toContain('Não encontrei')
    // The same date does not get a second banner.
    await say('banner')
    await say('1')
    expect((await say('1'))?.text).toContain('já tem um banner')
  })

  it('takes the subject from the first message and leaves on "sair"', async () => {
    expect((await say('quero um post sobre Limpeza de pele em dezembro'))?.text).toContain(
      '“Limpeza de pele em dezembro”',
    )
    expect((await say('sair'))?.text).toContain('Tudo bem')
    expect(await say('1')).toBeNull()
  })
})
