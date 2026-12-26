import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// Kommite's announcements on the manager's home screen: only what is on air, only for the space of
// the session, dismissed per person.
let db: PGlite
let connection: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
let a: string
let b: string
const missing = '99999999-9999-4999-8999-999999999999'

/** Runs as the table owner: the API role never touches these tables directly. */
async function asOwner<T>(work: () => Promise<T>) {
  await db.exec('RESET ROLE')
  try {
    return await work()
  } finally {
    await db.exec('SET ROLE luminix_api')
  }
}

const one = async (sql: string, values: unknown[] = []) =>
  (await connection.query(sql, values)).rows[0]!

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
  const spaces: string[] = []
  for (const label of ['a', 'b']) {
    const identity = (
      await one('SELECT * FROM luminix.resolve_staff_identity($1)', [`owner-${label}`])
    ).identity_id
    const id = String(
      (
        await one('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
          identity,
          `Espaço ${label}`,
        ])
      ).clinic_id,
    )
    await connection.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [id])
    spaces.push(id)
  }
  ;[a, b] = spaces as [string, string]
  // "team-ab" works at both spaces; at A with the most restricted level.
  const team = (await one('SELECT * FROM luminix.resolve_staff_identity($1)', ['team-ab']))
    .identity_id
  for (const clinic of [a, b])
    await connection.query(
      `INSERT INTO luminix.clinic_memberships (clinic_id, identity_id, role_id, display_name)
       SELECT $1, $2, id, 'Ana' FROM luminix.roles WHERE clinic_id = $1 AND name = 'team'`,
      [clinic, team],
    )
  await connection.query(
    `INSERT INTO luminix.platform_admins (identity_id)
     SELECT id FROM luminix.identities WHERE firebase_uid = 'owner-b'`,
  )
  await db.exec('SET ROLE luminix_api')
  app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: { connect: async () => ({ ...connection, release() {} }) },
      verifyToken: async (uid) => ({ uid }),
    },
  )
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})
beforeEach(() => asOwner(() => connection.query('DELETE FROM luminix.platform_announcements')))

type Options = { clinic?: string; starts?: string; ends?: string | null; active?: boolean }
const announce = (title: string, options: Options = {}) =>
  asOwner(async () =>
    String(
      (
        await one(
          `INSERT INTO luminix.platform_announcements
             (title, body, clinic_id, starts_at, ends_at, active, created_by, kind, cta_label, cta_url)
           SELECT $1, 'Mensagem', $2::uuid, now() + $3::interval, now() + $4::interval, $5, id,
                  'novidade', 'Ver', 'https://luminix.beauty'
             FROM luminix.identities WHERE firebase_uid = 'owner-b' RETURNING id`,
          [
            title,
            options.clinic ?? null,
            options.starts ?? '-1 hour',
            options.ends ?? null,
            options.active ?? true,
          ],
        )
      ).id,
    ),
  )

let ip = 0
const call = (uid: string | null, method: 'GET' | 'POST' | 'DELETE', url: string) =>
  app.inject({
    method,
    url,
    headers: uid ? { authorization: `Bearer ${uid}` } : {},
    remoteAddress: `10.2.0.${++ip % 250}`,
    ...(method === 'POST' ? { payload: {} } : {}),
  })
const titles = async (uid: string, clinic: string) => {
  const response = await call(uid, 'GET', `/clinics/${clinic}/announcements`)
  expect(response.statusCode).toBe(200)
  return response.json().announcements.map((item: { title: string }) => item.title)
}
const dismiss = (uid: string, clinic: string, id: string) =>
  call(uid, 'POST', `/clinics/${clinic}/announcements/${id}/dismiss`)

describe('avisos da Kommite no início do gestor', () => {
  it('returns the fields the banner needs and nothing about other spaces', async () => {
    const id = await announce('Geral')
    const response = await call('owner-a', 'GET', `/clinics/${a}/announcements`)
    expect(response.json()).toEqual({
      announcements: [
        {
          id,
          title: 'Geral',
          body: 'Mensagem',
          tone: 'info',
          kind: 'novidade',
          ctaLabel: 'Ver',
          ctaUrl: 'https://luminix.beauty',
        },
      ],
    })
  })

  it('never shows one space the announcement of another', async () => {
    await announce('Geral', { starts: '-2 hours' })
    await announce('Só A', { clinic: a })
    await announce('Só B', { clinic: b })
    expect(await titles('owner-a', a)).toEqual(['Só A', 'Geral'])
    expect(await titles('owner-b', b)).toEqual(['Só B', 'Geral'])
    // Someone of both spaces sees each one's own, according to the space that is open.
    expect(await titles('team-ab', a)).toEqual(['Só A', 'Geral'])
    expect(await titles('team-ab', b)).toEqual(['Só B', 'Geral'])
    // The space in the URL is only a selection: without a membership there is no answer.
    expect((await call('owner-b', 'GET', `/clinics/${a}/announcements`)).statusCode).toBe(403)
    expect((await call(null, 'GET', `/clinics/${a}/announcements`)).statusCode).toBe(401)
  })

  it('the database function also refuses a space other than the one of the transaction', async () => {
    await announce('Só A', { clinic: a })
    const read = (scope: string) =>
      db.transaction(async (tx) => {
        await tx.query("SELECT set_config('luminix.clinic_id', $1, true)", [scope])
        return (
          await tx.query<{ v: unknown[] }>('SELECT luminix.clinic_announcements($1::uuid) AS v', [
            a,
          ])
        ).rows[0]!.v
      })
    expect(await read(a)).toHaveLength(1)
    expect(await read(b)).toEqual([])
    await expect(
      connection.query('SELECT * FROM luminix.platform_announcement_dismissals'),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('leaves out what is scheduled, over or paused', async () => {
    await announce('Agendado', { starts: '1 hour' })
    await announce('Encerrado', { starts: '-2 hours', ends: '-1 hour' })
    await announce('Pausado', { active: false })
    await announce('No ar', { ends: '1 hour' })
    expect(await titles('owner-a', a)).toEqual(['No ar'])
  })

  it('dismisses for one person only, in every space of that person', async () => {
    const id = await announce('Geral')
    expect((await dismiss('team-ab', a, id)).json()).toEqual({ dismissed: true })
    expect((await dismiss('team-ab', a, id)).statusCode).toBe(200)
    expect(await titles('team-ab', a)).toEqual([])
    expect(await titles('team-ab', b)).toEqual([])
    expect(await titles('owner-a', a)).toEqual(['Geral'])
  })

  it('does not dismiss the announcement of another space, nor one not on air yet', async () => {
    const onlyA = await announce('Só A', { clinic: a })
    const later = await announce('Agendado', { starts: '1 hour' })
    expect((await dismiss('owner-b', b, onlyA)).statusCode).toBe(404)
    expect((await dismiss('owner-b', a, onlyA)).statusCode).toBe(403)
    expect((await dismiss('owner-a', a, later)).statusCode).toBe(404)
    expect((await dismiss('owner-a', a, missing)).statusCode).toBe(404)
    expect((await dismiss('owner-a', a, 'x')).statusCode).toBe(400)
    expect(await titles('owner-a', a)).toEqual(['Só A'])
  })

  it('brings a dismissed announcement back when it is published again', async () => {
    const id = await announce('Manutenção')
    await dismiss('owner-a', a, id)
    // An edit that keeps the start does not bother who already closed it.
    await asOwner(() =>
      connection.query("UPDATE luminix.platform_announcements SET body = 'Outra' WHERE id = $1", [
        id,
      ]),
    )
    expect(await titles('owner-a', a)).toEqual([])
    await asOwner(() =>
      connection.query(
        `UPDATE luminix.platform_announcement_dismissals SET dismissed_at = now() - interval '2 days'`,
      ),
    )
    expect(await titles('owner-a', a)).toEqual(['Manutenção'])
  })

  it('keeps working in read-only mode, where other writes ask for a plan', async () => {
    const id = await announce('Geral')
    await asOwner(() =>
      connection.query(
        `UPDATE luminix.clinic_subscriptions SET trial_ends_at = now() - interval '60 days',
           paid_until = NULL WHERE clinic_id = $1`,
        [a],
      ),
    )
    const state = await one("SELECT luminix.clinic_access_state($1::uuid)->>'state' AS state", [a])
    expect(state.state).toBe('read_only')
    expect(await titles('owner-a', a)).toEqual(['Geral'])
    expect((await dismiss('owner-a', a, id)).statusCode).toBe(200)
    expect(await titles('owner-a', a)).toEqual([])
  })

  it('lets the Kommite panel delete an announcement someone dismissed', async () => {
    const id = await announce('Geral')
    await dismiss('owner-a', a, id)
    expect((await call('owner-b', 'DELETE', `/platform/announcements/${id}`)).statusCode).toBe(200)
    const left = await asOwner(() =>
      one('SELECT count(*)::int AS n FROM luminix.platform_announcement_dismissals'),
    )
    expect(left.n).toBe(0)
  })
})
