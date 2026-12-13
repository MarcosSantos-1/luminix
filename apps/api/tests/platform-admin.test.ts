import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

let db: PGlite
let database: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
const clinic = '11111111-1111-4111-8111-111111111111'

beforeAll(async () => {
  db = new PGlite()
  database = {
    async query(sql, values) {
      if (values) return db.query(sql, values)
      const result = await db.exec(sql)
      return { rows: result.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(database)
  app = await buildApp({}, { database, verifyToken: async (token) => ({ uid: token }) })
  // Identities exist after a first sign-in; "boss" becomes the platform admin.
  for (const uid of ['boss', 'staff'])
    await app.inject({ url: '/auth/session', headers: { authorization: `Bearer ${uid}` } })
  await db.query(
    `INSERT INTO luminix.platform_admins (identity_id)
     SELECT id FROM luminix.identities WHERE firebase_uid = 'boss'`,
  )
  await db.query(
    `INSERT INTO luminix.clinics (id, name, slug, status) VALUES ($1, 'Espaço', 'espaco', 'active')`,
    [clinic],
  )
})
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const call = (method: 'GET' | 'PUT', url: string, token?: string, payload?: unknown) =>
  app.inject({
    method,
    url,
    payload: payload as never,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })

describe('Kommite platform admin', () => {
  it('requires a session and a platform admin', async () => {
    expect((await call('GET', '/platform/clinics')).statusCode).toBe(401)
    expect((await call('GET', '/platform/clinics', 'staff')).statusCode).toBe(403)
    await expect(
      database.query(
        `SELECT luminix.platform_clinics(id) FROM luminix.identities WHERE firebase_uid = 'staff'`,
      ),
    ).rejects.toThrow()
  })

  it('lists every space and the overview for the admin', async () => {
    const clinics = await call('GET', '/platform/clinics', 'boss')
    expect(clinics.statusCode).toBe(200)
    expect(clinics.json().clinics.map((c: { id: string }) => c.id)).toContain(clinic)
    const overview = await call('GET', '/platform/overview', 'boss')
    expect(overview.json().days).toHaveLength(30)
  })

  it('grants and removes complimentary access', async () => {
    const until = new Date(Date.now() + 365 * 86_400_000).toISOString()
    const granted = await call('PUT', `/platform/clinics/${clinic}/complimentary`, 'boss', {
      until,
    })
    expect(granted.statusCode).toBe(200)
    expect(granted.json().access).toMatchObject({ state: 'active', complimentary: true })
    const denied = await call('PUT', `/platform/clinics/${clinic}/complimentary`, 'staff', {
      until: null,
    })
    expect(denied.statusCode).toBe(403)
    const removed = await call('PUT', `/platform/clinics/${clinic}/complimentary`, 'boss', {
      until: null,
    })
    expect(removed.json().access.complimentary).toBe(false)
  })
})
