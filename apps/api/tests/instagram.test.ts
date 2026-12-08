import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import type { MarketingStorage } from '../src/modules/marketing/engine/storage.js'
import { instagramConfig, InstagramError } from '../src/modules/marketing/instagram.js'

let db: PGlite
let connection: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
const clinics = new Map<string, string>()
const pieces = { portrait: randomUUID(), story: randomUUID() }

const real = instagramConfig({
  INSTAGRAM_APP_ID: '123',
  INSTAGRAM_APP_SECRET: 'secret',
  INSTAGRAM_TOKEN_KEY: 'k'.repeat(40),
  ADMIN_APP_ORIGIN: 'https://app.example.com',
})!
const publish = vi.fn(async () => '999')
const connect = vi.fn(async () => ({
  userId: '17841400000000000',
  username: 'studio.teste',
  token: 'long-lived-token',
  expiresAt: new Date(Date.now() + 60 * 86_400_000),
}))
const storage = {
  ready: () => true,
  url: async (key: string) => `https://signed.example.com/${key}`,
} as unknown as MarketingStorage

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
  const one = async (sql: string, values: unknown[] = []) =>
    (await connection.query(sql, values)).rows[0]!
  for (const label of ['a', 'b']) {
    const { identity_id } = await one('SELECT * FROM luminix.resolve_staff_identity($1)', [
      `owner-${label}`,
    ])
    const { clinic_id } = await one('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
      identity_id,
      `Espaço ${label}`,
    ])
    await one("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic_id]).catch(
      () => {},
    )
    clinics.set(label, String(clinic_id))
  }
  const clinic = clinics.get('a')!
  await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  const { id: member } = await one(
    'SELECT id FROM luminix.clinic_memberships WHERE clinic_id = $1',
    [clinic],
  )
  const campaign = randomUUID()
  await connection.query(
    `INSERT INTO luminix.marketing_campaigns
       (id, clinic_id, request_key, title, kind, brief, created_by_membership_id)
     VALUES ($1, $2, $3, 'Teste', 'single', '{}', $4)`,
    [campaign, clinic, randomUUID(), member],
  )
  for (const [format, id] of Object.entries(pieces))
    await connection.query(
      `INSERT INTO luminix.marketing_generations
         (id, clinic_id, campaign_id, format, mode, status, final_key)
       VALUES ($1, $2, $3, $4, 'integral', 'ready', $5)`,
      [id, clinic, campaign, format, `${clinic}/marketing/${id}/v1-final.jpg`],
    )
  await connection.query("SELECT set_config('luminix.clinic_id', '', false)")
  await db.exec('SET ROLE luminix_api')
  app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: { connect: async () => ({ ...connection, release() {} }) },
      verifyToken: async (uid) => ({ uid }),
      instagram: { ...real, connect, publish },
      marketing: { storage },
    },
  )
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const call = (uid: string, label: string, path = '', payload?: object) =>
  app.inject({
    method: path ? 'POST' : 'GET',
    url: `/clinics/${clinics.get(label)}/marketing/ai/instagram${path}`,
    headers: { authorization: `Bearer ${uid}` },
    payload,
  })
const send = (patch: object = {}) => ({
  generationId: pieces.portrait,
  target: 'feed',
  caption: 'Legenda',
  requestKey: randomUUID(),
  ...patch,
})

describe('instagram publishing', () => {
  it('connects only with the return signed for this space', async () => {
    const started = await call('owner-a', 'a', '/connect', {})
    const url = new URL(started.json().url)
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.example.com/instagram/retorno')
    const state = url.searchParams.get('state')!
    // Another space's owner cannot use it to attach an account to their own space.
    const stolen = await call('owner-b', 'b', '/complete', { code: 'abc', state })
    expect(stolen.statusCode).toBe(400)
    expect(connect).not.toHaveBeenCalled()
    const done = await call('owner-a', 'a', '/complete', { code: 'abc#_', state })
    expect(done.json()).toEqual({ username: 'studio.teste' })
    expect(connect).toHaveBeenCalledWith('abc')
    expect((await call('owner-a', 'a')).json()).toMatchObject({ username: 'studio.teste' })
    expect((await call('owner-b', 'b')).json()).toMatchObject({ username: null })
  })

  it('publishes a ready piece once per request', async () => {
    const body = send()
    expect((await call('owner-a', 'a', '/publish', body)).statusCode).toBe(200)
    expect((await call('owner-a', 'a', '/publish', body)).statusCode).toBe(409)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'long-lived-token', target: 'feed', caption: 'Legenda' }),
    )
    expect((await call('owner-a', 'a')).json().published).toEqual([
      { generationId: pieces.portrait, target: 'feed' },
    ])
  })

  it('refuses the wrong format and other spaces, and reports failures', async () => {
    const tall = send({ generationId: pieces.story })
    expect((await call('owner-a', 'a', '/publish', tall)).statusCode).toBe(400)
    expect((await call('owner-b', 'a', '/publish', send())).statusCode).toBe(403)
    expect((await call('owner-b', 'b', '/publish', send())).statusCode).toBe(409)
    publish.mockRejectedValueOnce(new InstagramError('rejected'))
    expect((await call('owner-a', 'a', '/publish', send({ target: 'story' }))).statusCode).toBe(409)
    // A clear refusal can be tried again; no answer at all cannot.
    publish.mockRejectedValueOnce(new InstagramError('unknown'))
    expect((await call('owner-a', 'a', '/publish', send({ target: 'story' }))).statusCode).toBe(409)
    const again = await call('owner-a', 'a', '/publish', send({ target: 'story' }))
    expect(again.json().error).toBe('Publication already sent')
  })

  it('keeps the token unreadable at rest and forgets it on disconnect', async () => {
    await db.exec('RESET ROLE')
    const stored = await db.query<{ token_cipher: string }>(
      'SELECT token_cipher FROM luminix.instagram_connections',
    )
    expect(stored.rows[0]!.token_cipher).not.toContain('long-lived-token')
    expect(real.open(stored.rows[0]!.token_cipher)).toBe('long-lived-token')
    await db.exec('SET ROLE luminix_api')
    expect((await call('owner-a', 'a', '/disconnect', {})).statusCode).toBe(200)
    expect((await call('owner-a', 'a')).json().username).toBeNull()
  })
})
