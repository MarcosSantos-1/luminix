import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { marketingConfig } from '../src/modules/marketing/engine/config.js'
import type { MarketingStorage } from '../src/modules/marketing/engine/storage.js'
import {
  artDeliveries,
  adjustArt,
  artRequest,
  ownerArt,
  ownerArtKey,
  type OwnerArtDeps,
} from '../src/modules/whatsapp/owner-art.js'
import { supportAi } from '../src/modules/whatsapp/support-ai.js'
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
      'ola, faca uma arte para o natal',
      'entao faca uma montagem do dia das mulheres',
      'faca uma mensagem biblica do dia',
    ])
      expect(artRequest(text), text).not.toBeNull()
    for (const text of [
      'como faco uma arte',
      'quero ver a arte que gerei',
      'nao recebi a imagem',
      'quanto custa o marketing',
      'oi',
      'preciso mandar mensagem para a cliente',
      'como faco para enviar uma mensagem',
    ])
      expect(artRequest(text), text).toBeNull()
  })

  it('only answers the phone of the space profile, and only to a request', async () => {
    expect(await say('criar arte', '5511888880000')).toBeNull()
    expect(await say('como faço uma arte?')).toBeNull()
    expect(await say('oi')).toBeNull()
  })

  it('asks only for a missing subject, queues and sends the finished art back', async () => {
    expect((await say('Criar arte para story'))?.text).toContain('Sobre o que é')
    const asked = await say('20% em Design de Sobrancelhas até sexta')
    expect(asked?.text).toContain('Pedido feito')
    expect(asked?.buttons).toBeUndefined()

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
    // A single released date needs no question.
    expect((await say('banner'))?.text).toContain('Pedido feito')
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
    expect((await say('banner'))?.text).toContain('já tem um banner')
  })

  it('makes a complete request at once, for feed and WhatsApp', async () => {
    deps.config.clinicMonthlyImages = 20
    const formats = () =>
      asOwner(
        async () =>
          (
            await sql(
              `SELECT g.format, c.brief->'request'->>'instructions' AS about
               FROM luminix.whatsapp_art_requests w
               JOIN luminix.marketing_generations g ON g.id = w.generation_id
               JOIN luminix.marketing_campaigns c ON c.id = g.campaign_id
              ORDER BY w.created_at DESC LIMIT 1`,
            )
          )[0]!,
      )
    for (const request of [
      'Olá, faça uma arte para o natal',
      'faça uma montagem do dia das mulheres',
      'Faça uma mensagem bíblica do dia',
    ]) {
      expect((await say(request))?.text, request).toContain('feed e WhatsApp')
      expect(await formats()).toEqual({ format: 'portrait', about: request })
    }
    expect((await say('quero'))?.text).toBeUndefined()
    expect((await say('arte'))?.text).toContain('Sobre o que é')
    expect((await say('sair'))?.text).toContain('Tudo bem')
    expect(await say('1')).toBeNull()
  })
})

it('queues one comparison per title and reuses both photos for a WhatsApp correction', async () => {
  expect((await say('Quero fazer uma arte de antes e depois'))?.text).toContain('uma imagem')
  const photos = await asOwner(async () => {
    await sql(
      "SELECT set_config('luminix.clinic_id',$1,false),set_config('luminix.identity_id',$2,false)",
      [clinic, identity],
    )
    await sql('SELECT luminix.read_media_library($1)', [clinic])
    const folder = (
      await sql(
        "SELECT id FROM luminix.media_folders WHERE clinic_id=$1 AND system_key='before_after'",
        [clinic],
      )
    )[0]!.id
    async function photo(title: string) {
      const asset = (
        await sql("SELECT * FROM luminix.begin_media_upload($1,'library_photo',$2)", [
          clinic,
          folder,
        ])
      )[0]!.asset_id
      await sql('SELECT * FROM luminix.complete_media_upload($1,$2,100,200)', [clinic, asset])
      return (
        await sql('SELECT luminix.add_media_item($1,$2,$3,$4) AS id', [
          clinic,
          folder,
          asset,
          title,
        ])
      )[0]!.id
    }
    return { before: await photo('Antes'), after: await photo('Depois') }
  })
  await sql("SELECT luminix.save_whatsapp_chat($1,$2,'art_about',$3)", [
    ownerArtKey(owner),
    clinic,
    JSON.stringify({ photos }),
  ])
  const credits = () =>
    asOwner(async () =>
      Number(
        (await sql('SELECT luminix.marketing_month_creatives($1) AS used', [clinic]))[0]!.used,
      ),
    )
  const initial = await credits()
  deps.config.clinicMonthlyImages = initial + 1
  expect((await say('Lipo'))?.text).toContain('“Lipo”')
  expect(
    await ownerArt(deps, {
      number: owner,
      spaces: [{ clinicId: clinic, identityId: identity }],
      text: 'Lipo',
      messageId: 'wamid.' + sequence,
    }),
  ).not.toBeNull()
  const edit = {
    number: owner,
    spaces: [{ clinicId: clinic, identityId: identity }],
    text: 'Ficou legal mas substitua o texto por "Lipo enzimático"',
    messageId: 'edit1',
  }
  expect((await ownerArt(deps, edit))?.text).toContain('“Lipo enzimático”')
  expect(await ownerArt(deps, edit)).not.toBeNull()
  expect(await credits()).toBe(initial + 1)
  expect((await say('Mude o fundo para pérola'))?.text).toContain('limite')
  deps.config.clinicMonthlyImages = initial + 2
  const correction = 'Não ficou legal, tire essa mulher da frente quero só às duas artes'
  expect((await say(correction))?.text).toContain('Sem ninguém na frente')
  expect(await say('obrigada')).toBeNull()
  const rows = await asOwner(() =>
    sql(
      "SELECT brief->'request'->>'instructions' AS instructions,brief->'media' AS media,brief->'request'->>'exactHeadline' AS title FROM luminix.marketing_campaigns WHERE brief->'request'->>'beforeAfter'='true'",
    ),
  )
  expect(rows.map((r) => r.title).sort()).toEqual(['Lipo', 'Lipo enzimático', 'Lipo enzimático'])
  expect(rows.some((r) => String(r.instructions).includes(correction))).toBe(true)
  expect(rows[2]!.media).toEqual(rows[0]!.media)
  expect(rows[0]!.media).toEqual(rows[1]!.media)
  expect(await credits()).toBe(initial + 2)
  expect((await say('Mude o fundo para dourado'))?.text).toContain('refazer')
  expect(await credits()).toBe(initial + 2)
  expect((await say('Troque a cor para azul'))?.text).toContain('limite')
})

it('redraws the latest art when the conversation forgot it, once per message', async () => {
  deps.config.clinicMonthlyImages = 20
  const input = {
    spaces: [{ clinicId: clinic, identityId: identity }],
    number: owner,
    text: 'tire a mulher da frente',
    messageId: 'adjust1',
  }
  expect((await adjustArt(deps, input, 'tirar a mulher da frente', ''))?.text).toContain('refazer')
  expect((await adjustArt(deps, input, 'tirar a mulher da frente', ''))?.text).toContain(
    'Já recebi',
  )
  const made = await asOwner(() =>
    sql(
      "SELECT count(*)::int AS n FROM luminix.marketing_campaigns WHERE brief->'request'->>'instructions' LIKE '%tirar a mulher da frente%'",
    ),
  )
  expect(made[0]!.n).toBe(1)
  expect(await adjustArt(deps, { ...input, number: '5511888880000' }, 'x', '')).toBeNull()
})

it('never sends an art request to the team', async () => {
  const real = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  messages: ['Já vou ajustar'],
                  handoff: true,
                  art: 'adjust',
                  request: 'tirar a mulher',
                  title: '',
                }),
              },
            ],
          },
        ],
      }),
    )) as typeof fetch
  try {
    const answer = await supportAi(connection, { OPENAI_API_KEY: 'test' })!(
      'a'.repeat(64),
      'não gostei',
    )
    expect(answer.handoff).toBe(false)
    expect(answer.art).toEqual({ kind: 'adjust', request: 'tirar a mulher', title: '' })
  } finally {
    globalThis.fetch = real
  }
})

it('changes the title of the latest art even with no conversation left', async () => {
  await sql('SELECT luminix.clear_whatsapp_chat($1)', [ownerArtKey(owner)])
  expect((await say('troque o título por "Lipo sem cortes"'))?.text).toContain('refazer')
  const rows = await asOwner(() =>
    sql(
      "SELECT brief->>'revisionRoot' AS root FROM luminix.marketing_campaigns WHERE brief->'request'->>'exactHeadline'='Lipo sem cortes'",
    ),
  )
  expect(rows).toHaveLength(1)
  expect(rows[0]!.root).toBeTruthy()
})
