import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import { marketingConfig } from '../src/modules/marketing/engine/config.js'
import type { AiClient, StructuredRequest } from '../src/modules/marketing/engine/openai.js'

let db: PGlite
let connection: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
const clinics = new Map<string, string>()
const read: StructuredRequest[] = []
const prompts: string[] = []

const usage = { inputTokens: 10, cachedInputTokens: 0, imageInputTokens: 0, outputTokens: 10 }
const answer = <T>(data: T) => ({ data, model: 'fake', usage, costUsd: 0.01 })
const ai: AiClient = {
  async structured(request) {
    read.push(request)
    return answer({ services: [{ name: 'Limpeza de pele', price: 150 }] })
  },
  async image(request) {
    prompts.push(request.prompt)
    return answer(Buffer.from('webp'))
  },
}
const pool = { connect: async () => ({ ...connection, release() {} }) }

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
    clinics.set(
      label,
      String(
        (
          await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
            identity,
            `Espaço ${label}`,
          ])
        ).rows[0]!.clinic_id,
      ),
    )
  }
  await db.exec('SET ROLE luminix_api')
  app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: pool,
      verifyToken: async (uid) => ({ uid }),
      marketing: { ai, config: { ...marketingConfig({}), apiKey: null } },
    },
  )
})
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const post = (uid: string, label: string, path: string, payload: object) =>
  app.inject({
    method: 'POST',
    url: `/clinics/${clinics.get(label)}/onboarding/${path}`,
    headers: { authorization: `Bearer ${uid}` },
    payload,
  })
const logo = { image: 'aGVsbG8=', mime: 'image/jpeg', theme: 'violeta' }
const list = { file: 'JVBERg==', mime: 'application/pdf', known: ['Limpeza de pele'] }

describe('onboarding AI', () => {
  it('draws a logo with the theme colors and reads a PDF price list', async () => {
    const made = await post('owner-a', 'a', 'logo-ai', logo)
    expect(made.statusCode).toBe(200)
    expect(made.json()).toEqual({
      image: Buffer.from('webp').toString('base64'),
      mime: 'image/webp',
    })
    expect(prompts[0]).toContain('#210a45')

    const found = await post('owner-a', 'a', 'service-import', list)
    expect(found.statusCode).toBe(200)
    expect(found.json().services).toHaveLength(1)
    expect(read[0]!.content[1]).toMatchObject({ type: 'input_file' })
  })

  it('draws a new logo from the name, and refuses one with nothing to draw', async () => {
    const calls = prompts.length
    const empty = await post('owner-a', 'a', 'logo-ai', { theme: 'rosa', name: '  ' })
    expect(empty.statusCode).toBe(400)
    expect(prompts).toHaveLength(calls)

    const made = await post('owner-a', 'a', 'logo-ai', { theme: 'rosa', name: 'Studio Luniere' })
    expect(made.statusCode).toBe(200)
    expect(prompts.at(-1)).toContain('"Studio Luniere"')
  })

  it('keeps another space out and records what was spent', async () => {
    const calls = prompts.length
    expect((await post('owner-b', 'a', 'logo-ai', logo)).statusCode).toBe(403)
    expect(prompts).toHaveLength(calls)
    await db.exec('RESET ROLE')
    const { rows } = await db.query<{ purpose: string }>(
      'SELECT purpose FROM luminix.marketing_ai_usage WHERE clinic_id = $1 ORDER BY id',
      [clinics.get('a')],
    )
    await db.exec('SET ROLE luminix_api')
    expect(rows.map((row) => row.purpose)).toEqual([
      'onboarding_logo',
      'onboarding_services',
      'onboarding_logo',
    ])
  })

  it('publishes the chosen category when the setup is completed', async () => {
    await db.exec('RESET ROLE')
    const clinic = clinics.get('a')!
    await db.query(
      `INSERT INTO luminix.onboarding_drafts (clinic_id, created_by_membership_id, payload)
       SELECT $1, id, '{"clinic":{"category":"unhas"}}'::jsonb
         FROM luminix.clinic_memberships WHERE clinic_id = $1 LIMIT 1
       ON CONFLICT (clinic_id) DO UPDATE SET payload = EXCLUDED.payload`,
      [clinic],
    )
    await db.query(
      `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone)
       VALUES ($1, 'Gestora', 'g@example.com', '+5511999999999') ON CONFLICT DO NOTHING`,
      [clinic],
    )
    // Only this trigger matters here; the other completion steps need a full draft.
    await db.exec(`
      ALTER TABLE luminix.onboarding_drafts DISABLE TRIGGER USER;
      ALTER TABLE luminix.onboarding_drafts ENABLE TRIGGER persist_onboarding_category;
      UPDATE luminix.onboarding_drafts SET status = 'completed' WHERE clinic_id = '${clinic}';
      ALTER TABLE luminix.onboarding_drafts ENABLE TRIGGER USER;
    `)
    const { rows } = await db.query<{ category: string }>(
      `SELECT public_showcase->>'heroCategory' AS category
         FROM luminix.clinic_profiles WHERE clinic_id = $1`,
      [clinic],
    )
    expect(rows[0]?.category).toBe('unhas')
    await db.exec('SET ROLE luminix_api')
  })
})
