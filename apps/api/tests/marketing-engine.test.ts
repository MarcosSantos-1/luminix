import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import { marketingConfig } from '../src/modules/marketing/engine/config.js'
import { AiError, type AiClient } from '../src/modules/marketing/engine/openai.js'
import { costUsd } from '../src/modules/marketing/engine/pricing.js'
import type { MarketingStorage } from '../src/modules/marketing/engine/storage.js'
import { processNext } from '../src/modules/marketing/engine/worker.js'
import type { Format } from '../src/modules/marketing/engine/types.js'

let db: PGlite
let connection: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
const clinics = new Map<string, string>()
const services = new Map<string, string>()
const files = new Map<string, Buffer>()
const calls: string[] = []
let comparisonInput = ''
const prompts: string[] = []
/** How many next image calls the fake model refuses for safety. */
let refusals = 0
let headline = 'Pele que respira'

const storage: MarketingStorage = {
  ready: () => true,
  put: async (key, body) => void files.set(key, body),
  publish: async (key, body) => void files.set(`public:${key}`, body),
  get: async (key) => {
    const found = files.get(key)
    if (!found) throw new Error('missing')
    return found
  },
  url: async (key) => `https://signed.example.com/${key}`,
  assemble: async (key, parts, _type, bytes) => {
    const whole = Buffer.concat(parts.map((part) => files.get(part) ?? Buffer.alloc(0)))
    if (whole.length !== bytes) throw new Error('incomplete')
    files.set(key, whole)
  },
  remove: async (keys) => keys.forEach((key) => files.delete(key)),
}

const usage = { inputTokens: 1000, cachedInputTokens: 0, imageInputTokens: 0, outputTokens: 500 }
const answer = <T>(data: T) => ({ data, model: 'fake', usage, costUsd: 0.01 })

function direction(formats: Format[], referenceIds: string[]) {
  const item = (role: string, size: number) => ({
    role,
    size,
    color: 'white',
    style: 'solid',
    upper: false,
    backing: 'none',
    backingColor: 'primary',
    gap: 0.4,
    rotate: 0,
    layer: 'front',
  })
  return {
    concept: { name: 'Respiro', idea: 'i', audience: 'a', opportunity: 'o', approach: 'p' },
    copy: {
      kicker: 'Cuidado',
      headline: [headline],
      accent: '',
      subtitle: 'Seu momento',
      cta: 'Agende',
      caption: 'Legenda',
      whatsappMessage: 'Oi!',
      hashtags: ['pele'],
    },
    family: 'bold_editorial',
    mode: 'integral',
    referenceIds,
    artDirection: {
      composition: 'c',
      typography: 't',
      photography: 'p',
      colorUse: 'u',
      textures: 'x',
      geometry: 'g',
      lighting: 'l',
    },
    pieces: formats.map((format) => ({
      format,
      imageBrief: 'portrait',
      layout: {
        fontPair: 'editorial_serif',
        background: 'primary',
        photo: { treatment: 'full', x: 0, y: 0, w: 1, h: 1, mask: 'none', focus: 'center' },
        shapes: [],
        scrim: { side: 'left', color: 'dark', extent: 0.6, strength: 0.7 },
        stacks: [
          {
            x: 0.06,
            y: 0.1,
            w: 0.5,
            anchor: 'top',
            align: 'left',
            items: [item('headline', 0.12), item('subtitle', 0.035)],
          },
        ],
        logo: { show: true, x: 0.8, y: 0.05, size: 0.12 },
        texture: 'grain',
      },
    })),
  }
}

const ai: AiClient = {
  async structured(request) {
    calls.push(request.schemaName)
    if (request.schemaName === 'direction') {
      const schema = request.schema as unknown as {
        properties: {
          pieces: { items: { properties: { format: { enum: Format[] } } } }
          referenceIds: { items: { enum: string[] } }
          mode: { enum: string[] }
        }
      }
      const data = direction(schema.properties.pieces.items.properties.format.enum, [
        schema.properties.referenceIds.items.enum[0]!,
      ])
      if ('comparison' in schema.properties) {
        comparisonInput = JSON.stringify(request.content)
        return answer({
          ...data,
          comparison: {
            layout: 'side',
            finish: 'soft',
            accent: '#b28556',
            background: '#ffffff',
            titlePosition: 'top',
            labels: false,
            showBrand: true,
            showCta: true,
            serif: false,
            smallTitle: false,
          },
        })
      }
      return answer({ ...data, mode: schema.properties.mode.enum[0]! })
    }
    return answer({
      scores: {
        briefing: 4,
        identity: 4,
        legibility: 4,
        composition: 4,
        realism: 4,
        originality: 4,
      },
      textSeen: [],
      spellingErrors: [],
      anatomyIssues: [],
      genericAiSigns: [],
      crops: [],
      problem: 'none',
      verdict: 'approve',
      notes: '',
      fix: '',
    })
  },
  async image(request) {
    calls.push(`image ${request.size} ${request.inputs?.length ?? 0}`)
    prompts.push(request.prompt)
    if (refusals > 0) {
      refusals -= 1
      throw new AiError('moderation', '400 moderation_blocked')
    }
    const [width, height] = request.size.split('x').map(Number)
    // A before and after returns the layout guide: two windows exactly where asked.
    const guide = request.inputs?.find((input) => input.name === 'layout.png')
    if (guide) return answer(guide.bytes)
    const data = await sharp({
      create: { width: width!, height: height!, channels: 3, background: '#7a5560' },
    })
      .png()
      .toBuffer()
    return answer(data)
  },
}

const config = {
  ...marketingConfig({}),
  apiKey: null,
  clinicMonthlyImages: 7,
  clinicMonthlyUsd: 50,
  globalDailyUsd: 50,
  globalMonthlyUsd: 50,
}
const pool = { connect: async () => ({ ...connection, release() {} }) }
const engine = { pool, ai, storage, config, log: { info() {}, warn() {} } as never }

beforeAll(async () => {
  db = new PGlite()
  connection = {
    async query(sql, values) {
      if (values) return db.query(sql, values)
      const result = await db.exec(sql)
      return { rows: result.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  for (const label of ['a', 'b']) {
    const identity = (
      await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', [`owner-${label}`])
    ).rows[0]!.identity_id
    const id = String(
      (
        await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
          identity,
          `Espaço ${label}`,
        ])
      ).rows[0]!.clinic_id,
    )
    await connection.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [id])
    clinics.set(label, id)
    await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [id])
    services.set(
      label,
      String(
        (
          await connection.query(
            `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes)
             VALUES ($1, 'Limpeza de pele', 15000, 60) RETURNING id`,
            [id],
          )
        ).rows[0]!.id,
      ),
    )
  }
  const reception = (
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['reception-a'])
  ).rows[0]!.identity_id
  await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinics.get('a')])
  await connection.query(
    `INSERT INTO luminix.clinic_memberships (clinic_id, identity_id, role_id)
     SELECT $1, $2, id FROM luminix.roles WHERE clinic_id = $1 AND name = 'reception'`,
    [clinics.get('a'), reception],
  )
  await connection.query('SELECT luminix.ensure_clinic_roles($1)', [clinics.get('a')])
  await connection.query("SELECT set_config('luminix.clinic_id', '', false)")
  await db.exec('SET ROLE luminix_api')
  app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: pool,
      verifyToken: async (uid) => ({ uid }),
      marketing: { ai, storage, config },
    },
  )
})
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const as = (uid: string) => ({ authorization: `Bearer ${uid}` })
const url = (label: string, path: string) => `/clinics/${clinics.get(label)}/marketing/ai${path}`
const post = (uid: string, label: string, path: string, payload: object) =>
  app.inject({ method: 'POST', url: url(label, path), headers: as(uid), payload })
const campaigns = async (label: string) =>
  (await app.inject({ url: url(label, '/campaigns'), headers: as(`owner-${label}`) })).json() as {
    campaigns: {
      id: string
      pieces: {
        id: string
        status: string
        format: string
        version: number
        costUsd: number
        content: Record<string, string>
        mode: string
        creativeId: string | null
        appBanner: string | null
        errorCode: string | null
        issues: string[]
      }[]
    }[]
  }
const drain = async () => {
  while (await processNext(engine)) continue
}
const request = (patch: object = {}) => ({
  requestKey: randomUUID(),
  objective: 'service',
  formats: ['story', 'portrait'],
  serviceId: services.get('a'),
  showPrice: true,
  ...patch,
})

describe('marketing engine', () => {
  it('starts from defaults and saves the visual identity', async () => {
    const before = (await app.inject({ url: url('a', ''), headers: as('owner-a') })).json()
    expect(before.enabled).toBe(true)
    expect(before.identity.primary).toMatch(/^#/)
    const saved = await app.inject({
      method: 'PUT',
      url: url('a', '/identity'),
      headers: as('owner-a'),
      payload: { primary: '#123456', intensity: 'soft' },
    })
    expect(saved.statusCode).toBe(200)
    const after = (await app.inject({ url: url('a', ''), headers: as('owner-a') })).json()
    expect(after.identity).toMatchObject({ primary: '#123456', intensity: 'soft' })
  })

  it('creates once per request key, composes with real prices and records cost', async () => {
    const body = request()
    const first = await post('owner-a', 'a', '/campaigns', body)
    const again = await post('owner-a', 'a', '/campaigns', body)
    expect(first.statusCode).toBe(200)
    expect(again.json().id).toBe(first.json().id)
    await drain()
    const [campaign] = (await campaigns('a')).campaigns
    expect(campaign!.pieces).toHaveLength(2)
    for (const piece of campaign!.pieces) {
      expect(piece.issues).toEqual([])
      expect(piece.status).toBe('ready')
      // The image model draws the whole piece; the price it must write comes from the catalog.
      expect(piece.mode).toBe('integral')
      expect(piece.content.price).toBe('R$ 150,00')
      expect(piece.creativeId).toBe(piece.id)
      expect(piece.costUsd).toBeGreaterThan(0)
    }
    // One direction for the campaign; the second image reuses the first as input.
    expect(calls.filter((name) => name === 'direction')).toHaveLength(1)
    expect(calls).toContain('image 1088x1360 0')
    expect(calls).toContain('image 1152x2048 1')
    const final = [...files.keys()].find((key) => key.endsWith('final.jpg'))!
    expect(final.startsWith(`${clinics.get('a')}/marketing/`)).toBe(true)
    const meta = await sharp(files.get(final)!).metadata()
    expect([meta.width, meta.height]).toEqual([1080, 1350])
    const library = (
      await app.inject({
        url: `/clinics/${clinics.get('a')}/marketing/creatives`,
        headers: as('owner-a'),
      })
    ).json()
    expect(library.creatives[0]).toMatchObject({ source: 'ai', status: 'draft' })
    expect(library.creatives[0].mediaUrl).toContain('signed.example.com')
  })

  it('asks the image model for the exact texts', () => {
    expect(prompts[0]).toContain('"R$ 150,00"')
    expect(prompts[0]).toContain('Write EXACTLY these texts')
  })

  it('edits text without another image and takes feedback', async () => {
    // Editing exists only for pieces explicitly asked with text set by the Luminix.
    await post('owner-a', 'a', '/campaigns', request({ formats: ['square'], mode: 'hybrid' }))
    await drain()
    const piece = (await campaigns('a')).campaigns[0]!.pieces[0]!
    const images = calls.filter((name) => name.startsWith('image')).length
    const edit = await app.inject({
      method: 'PUT',
      url: url('a', `/generations/${piece.id}`),
      headers: as('owner-a'),
      payload: { version: piece.version, content: { headline: 'Outro título' } },
    })
    expect(edit.statusCode).toBe(200)
    const stale = await app.inject({
      method: 'PUT',
      url: url('a', `/generations/${piece.id}`),
      headers: as('owner-a'),
      payload: { version: piece.version, content: { headline: 'Atrasado' } },
    })
    expect(stale.statusCode).toBe(409)
    expect(calls.filter((name) => name.startsWith('image'))).toHaveLength(images)
    const updated = (await campaigns('a')).campaigns[0]!.pieces[0]!
    expect(updated.content.headline).toBe('Outro título')
    const feedback = await post('owner-a', 'a', `/generations/${piece.id}/feedback`, {
      rating: -1,
      tags: ['Muito texto'],
    })
    expect(feedback.statusCode).toBe(200)
  })

  it('keeps tenants apart and requires marketing:manage', async () => {
    const piece = (await campaigns('a')).campaigns[0]!.pieces[0]!
    expect((await campaigns('b')).campaigns).toEqual([])
    expect((await post('owner-b', 'a', '/campaigns', request())).statusCode).toBe(403)
    expect((await post('reception-a', 'a', '/campaigns', request())).statusCode).toBe(403)
    expect(
      (await post('owner-b', 'b', `/generations/${piece.id}/feedback`, { rating: 1 })).statusCode,
    ).toBe(404)
    // Another space's service is not a valid source of facts.
    expect((await post('owner-b', 'b', '/campaigns', request())).statusCode).toBe(400)
    await expect(connection.query('SELECT * FROM luminix.marketing_ai_usage')).rejects.toThrow()
  })

  it('retries a piece the image model refuses for safety, with stricter wardrobe and framing', async () => {
    refusals = 2
    const start = prompts.length
    const created = await post('owner-a', 'a', '/campaigns', request({ formats: ['square'] }))
    await drain()
    const campaign = (await campaigns('a')).campaigns.find((c) => c.id === created.json().id)!
    expect(campaign.pieces[0]).toMatchObject({ status: 'ready', errorCode: null })
    const sent = prompts.slice(start)
    expect(sent).toHaveLength(3)
    expect(sent[0]).toContain('Everyone in the scene is dressed or covered')
    expect(sent[0]).not.toContain('strictly family-friendly')
    expect(sent[1]).toContain('strictly family-friendly')
    expect(sent[2]).toContain('no people at all')
  })

  it('refuses invented offers without paying for an image', async () => {
    headline = 'Só R$ 19 hoje'
    const images = calls.filter((name) => name.startsWith('image')).length
    const created = await post(
      'owner-a',
      'a',
      '/campaigns',
      request({ formats: ['square'], showPrice: false }),
    )
    await drain()
    headline = 'Pele que respira'
    const campaign = (await campaigns('a')).campaigns.find((c) => c.id === created.json().id)!
    expect(campaign.pieces[0]).toMatchObject({ status: 'failed', errorCode: 'invalid' })
    expect(calls.filter((name) => name.startsWith('image'))).toHaveLength(images)
  })

  it('counts one creative per campaign, whatever its formats, up to the monthly limit', async () => {
    // A campaign in four formats counts once; the limit (7) is reached by campaigns.
    const accepted: number[] = []
    for (let index = 0; index < 10; index++) {
      const response = await post(
        'owner-a',
        'a',
        '/campaigns',
        request({ formats: ['square', 'portrait', 'story', 'banner'] }),
      )
      if (response.statusCode !== 200) {
        expect(response.statusCode).toBe(409)
        expect(response.json().error).toBe('Marketing clinic limit')
        break
      }
      accepted.push(index)
    }
    // Counting images, a second four-format campaign would not fit (4 + 4 > 7).
    expect(accepted.length).toBeGreaterThanOrEqual(2)
    expect(accepted.length).toBeLessThan(10)
    await drain()
  })

  it('makes a rental banner that clients only see after approval', async () => {
    await db.exec('RESET ROLE')
    const clinic = clinics.get('b')!
    await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
    const equipment = (
      await connection.query(
        `INSERT INTO luminix.resources (clinic_id, name, type) VALUES ($1, 'Laser', 'equipment')
         RETURNING id`,
        [clinic],
      )
    ).rows[0]!.id
    const rental = String(
      (
        await connection.query(
          `INSERT INTO luminix.resource_rentals (clinic_id, resource_id, starts_on, ends_on)
           VALUES ($1, $2, luminix.clinic_today() + 3, luminix.clinic_today() + 4) RETURNING id`,
          [clinic, equipment],
        )
      ).rows[0]!.id,
    )
    await connection.query("SELECT set_config('luminix.clinic_id', '', false)")
    await db.exec('SET ROLE luminix_api')
    const body = { rentalId: rental, requestKey: randomUUID() }
    const first = await post('owner-b', 'b', '/app-banners', body)
    expect(first.json()).toEqual({ created: true })
    const again = await post('owner-b', 'b', '/app-banners', { ...body, requestKey: randomUUID() })
    expect(again.json()).toEqual({ created: false })
    const notices = async () =>
      (await app.inject({ url: `/clinics/${clinic}/notices`, headers: as('owner-b') })).json()
        .notices as { id: string; loading?: boolean }[]
    expect((await notices())[0]).toMatchObject({ loading: true })
    await drain()
    const [campaign] = (await campaigns('b')).campaigns
    const piece = campaign!.pieces[0]!
    expect(piece).toMatchObject({ format: 'banner', appBanner: 'pending' })
    expect((await notices())[0]!.id).toBe(`banner-${piece.id}`)
    expect([...files.keys()].filter((key) => key.startsWith('public:'))).toHaveLength(0)
    expect(
      (await post('owner-a', 'a', `/app-banners/${piece.id}`, { approved: true })).statusCode,
    ).toBe(404)
    const approve = await post('owner-b', 'b', `/app-banners/${piece.id}`, { approved: true })
    expect(approve.statusCode).toBe(200)
    expect([...files.keys()].filter((key) => key.startsWith('public:'))).toHaveLength(1)
    expect((await campaigns('b')).campaigns[0]!.pieces[0]).toMatchObject({ appBanner: 'approved' })
    const list = async () =>
      (
        await app.inject({
          url: `/clinics/${clinic}/marketing/ai/app-banners`,
          headers: as('owner-b'),
        })
      ).json().banners as { id: string; status: string }[]
    expect(await list()).toMatchObject([{ id: piece.id, status: 'approved' }])
    const remove = (uid: string, id: string) =>
      app.inject({
        method: 'DELETE',
        url: `/clinics/${uid.endsWith('a') ? clinics.get('a') : clinic}/marketing/ai/generations/${id}`,
        headers: as(uid),
      })
    expect((await remove('owner-a', piece.id)).statusCode).not.toBe(200)
    expect((await remove('owner-b', piece.id)).statusCode).toBe(200)
    // Deleted art leaves the gallery and the app.
    expect((await campaigns('b')).campaigns).toEqual([])
    expect(await list()).toEqual([])
    expect((await remove('owner-b', piece.id)).statusCode).not.toBe(200)
  })

  it('prices calls from usage', () => {
    expect(costUsd('gpt-6.1-terra', usage)).toBeCloseTo(0.0035)
    expect(
      costUsd('gpt-image-2.6-sunburst', { ...usage, inputTokens: 0, outputTokens: 1000 }),
    ).toBeCloseTo(0.03)
  })
})

describe('arte de promoção e de pacote', () => {
  it('keeps what each piece was made for, with the package price as written', async () => {
    const clinic = clinics.get('b')!
    await db.exec('RESET ROLE')
    await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
    const pack = String(
      (
        await connection.query(
          `INSERT INTO luminix.service_packages (clinic_id, service_id, name, sessions, price_cents)
           VALUES ($1, $2, 'Pele em dia', 4, 48000) RETURNING id`,
          [clinic, services.get('b')],
        )
      ).rows[0]!.id,
    )
    await connection.query("SELECT set_config('luminix.clinic_id', '', false)")
    await db.exec('SET ROLE luminix_api')
    const made = await post(
      'owner-b',
      'b',
      '/campaigns',
      request({ serviceId: null, packageId: pack, formats: ['portrait'] }),
    )
    expect(made.statusCode).toBe(200)
    const found = (await campaigns('b')).campaigns.find((item) => item.id === made.json().id)
    expect(found).toMatchObject({ packageId: pack, title: 'Pele em dia' })
    const other = await post(
      'owner-a',
      'a',
      '/campaigns',
      request({ serviceId: null, packageId: pack, formats: ['portrait'] }),
    )
    expect(other.statusCode).toBe(400)
  })
})

it('sends both originals, title and adjustment to direction and generates only the background', async () => {
  await drain()
  const result = await post(
    'owner-b',
    'b',
    '/campaigns',
    request({
      formats: ['portrait'],
      serviceId: services.get('b'),
      instructions: 'Lipo enzimático',
      showPrice: false,
    }),
  )
  const id = result.json().id
  expect(id).toBeTruthy()
  const clinic = clinics.get('b')!
  const logoKey = clinic + '/logo.webp'
  files.set(
    logoKey,
    await sharp({ create: { width: 160, height: 80, channels: 3, background: '#00fe00' } })
      .webp()
      .toBuffer(),
  )
  const beforeKey = clinic + '/before.webp',
    afterKey = clinic + '/after.webp'
  for (const [key, background] of [
    [beforeKey, 'red'],
    [afterKey, 'blue'],
  ] as const)
    files.set(
      key,
      await sharp({ create: { width: 300, height: 500, channels: 3, background } })
        .webp()
        .toBuffer(),
    )
  await db.exec('RESET ROLE')
  await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  await connection.query(
    `UPDATE luminix.marketing_campaigns SET brief=jsonb_set(jsonb_set(brief,'{request}',(brief->'request') || $2::jsonb),'{media}',(brief->'media') || $3::jsonb) WHERE id=$1`,
    [
      id,
      JSON.stringify({
        beforeAfter: true,
        exactHeadline: 'Lipo enzimático',
        instructions: 'Tire essa mulher da frente',
      }),
      JSON.stringify({ beforeKey, afterKey, logoKey }),
    ],
  )
  await db.exec('SET ROLE luminix_api')
  const start = calls.length
  await drain()
  expect(calls.slice(start)).toEqual(['direction', 'image 1088x1360 2', 'review'])
  expect(prompts.at(-1)).toContain('LAYOUT GUIDE')
  expect(prompts.at(-1)).toContain('"Lipo enzimático"')
  expect(comparisonInput.match(/input_image/g)).toHaveLength(2)
  expect(comparisonInput).toContain('Lipo enzimático')
  expect(comparisonInput).toContain('Tire essa mulher da frente')
  const piece = (await campaigns('b')).campaigns.find((c) => c.id === id)!.pieces[0]!
  expect(piece.status).toBe('ready')
  // The originals show through the windows: before on the left, after on the right.
  const final = [...files].find(([key]) => key.includes(piece.id) && key.endsWith('final.jpg'))![1]
  const pixels = await sharp(final).raw().toBuffer()
  expect(pixels[(670 * 1080 + 290) * 3]).toBeGreaterThan(230)
  expect(pixels[(670 * 1080 + 790) * 3 + 2]).toBeGreaterThan(230)
})

it('groups panel redos under the original even after successive edits', async () => {
  const usage = async () =>
    (await app.inject({ url: url('b', ''), headers: as('owner-b') })).json().usage.images
  const initial = await usage()
  let count = 0
  let result = await post(
    'owner-b',
    'b',
    '/campaigns',
    request({ formats: ['portrait'], serviceId: services.get('b') }),
  )
  for (const n of [1, 1, 2, 2]) {
    expect(result.statusCode).toBe(200)
    expect(await usage()).toBe(initial + n)
    const piece = (await campaigns('b')).campaigns.find((c) => c.id === result.json().id)!
      .pieces[0]!
    if (++count < 4)
      result = await post('owner-b', 'b', '/generations/' + piece.id + '/redo', {
        requestKey: randomUUID(),
        note: 'Mais contraste',
      })
  }
})
