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

const call = (method: 'GET' | 'PUT' | 'POST', url: string, token?: string, payload?: unknown) =>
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const v = async (sql: string): Promise<any> => (await database.query(sql)).rows[0]?.v

describe('Kommite panel: goals, alerts, feedback and e-mails', () => {
  it('renders every e-mail template and manages goals and feedback', async () => {
    const emails = await call('GET', '/platform/emails', 'boss')
    expect(emails.statusCode).toBe(200)
    expect(emails.json().emails.length).toBeGreaterThan(10)
    expect((await call('GET', '/platform/emails', 'staff')).statusCode).toBe(403)
    const goals = await call('GET', '/platform/goals', 'boss')
    expect(goals.json().goals.map((g: { target: number }) => g.target)).toContain(1000)
    const created = await app.inject({
      method: 'POST',
      url: '/platform/feedback',
      headers: { authorization: 'Bearer boss' },
      payload: {
        kind: 'todo',
        title: 'Arrumar algo',
        source: 'panel',
        status: 'open',
        priority: 'high',
      },
    })
    expect(created.statusCode).toBe(200)
    expect((await call('GET', '/platform/feedback', 'boss')).json().items).toHaveLength(1)
    expect((await call('GET', '/platform/clinics', 'boss')).statusCode).toBe(200)
    expect((await call('GET', '/platform/overview', 'boss')).json().onboardingSteps).toBeDefined()
  })

  it('claims a reached goal once and opens/resolves an alert once', async () => {
    await app.inject({
      method: 'PUT',
      url: '/platform/settings/alert-email',
      headers: { authorization: 'Bearer boss' },
      payload: { email: 'dono@example.com' },
    })
    await app.inject({
      method: 'POST',
      url: '/platform/goals',
      headers: { authorization: 'Bearer boss' },
      payload: { metric: 'spaces', target: 1, label: 'Primeiro espaço', active: true },
    })
    const first = await v('SELECT luminix.platform_claim_goals() AS v')
    expect(first.goals.map((g: { label: string }) => g.label)).toEqual(['Primeiro espaço'])
    expect((await v('SELECT luminix.platform_claim_goals() AS v')).goals).toEqual([])
    const open = (await database.query("SELECT luminix.platform_alert('x', true, 'd') AS v"))
      .rows[0].v
    expect(open).toMatchObject({ notify: 'opened', email: 'dono@example.com' })
    expect((await v("SELECT luminix.platform_alert('x', true, 'd') AS v")).notify).toBeNull()
    expect((await v("SELECT luminix.platform_alert('x', false, 'd') AS v")).notify).toBe('resolved')
    expect((await v('SELECT luminix.platform_health_signals() AS v')).heartbeats).toBeDefined()
  })
})

describe('Kommite panel: referrals, announcements and observability', () => {
  const post = (url: string, payload: unknown, method: 'POST' | 'PUT' = 'POST') =>
    app.inject({
      method,
      url,
      headers: { authorization: 'Bearer boss' },
      payload: payload as never,
    })

  it('tracks an affiliate and qualifies the referral only when the space pays', async () => {
    const affiliate = await post('/platform/affiliates', {
      name: 'Amigo',
      kind: 'friend',
      code: 'amigo1',
      rewardCents: 10000,
    })
    expect(affiliate.statusCode).toBe(200)
    const referral = await post('/platform/referrals', {
      affiliateId: affiliate.json().id,
      clinicId: clinic,
      status: 'pending',
    })
    expect(referral.statusCode).toBe(200)
    expect(
      (
        await post('/platform/referrals', {
          affiliateId: affiliate.json().id,
          clinicId: clinic,
          status: 'pending',
        })
      ).statusCode,
    ).toBe(409)
    expect(await v('SELECT luminix.platform_qualify_referrals() AS v')).toBe(0)
    await db.query(
      `UPDATE luminix.clinic_subscriptions SET paid_until = now() + interval '30 days' WHERE clinic_id = $1`,
      [clinic],
    )
    expect(await v('SELECT luminix.platform_qualify_referrals() AS v')).toBe(1)
    const data = (await call('GET', '/platform/referrals', 'boss')).json()
    expect(data.affiliates[0]).toMatchObject({ code: 'AMIGO1', owedCents: 10000 })
    expect((await call('GET', '/platform/referrals', 'staff')).statusCode).toBe(403)
  })

  it('saves a scheduled announcement with a button and records request metrics', async () => {
    const saved = await post('/platform/announcements', {
      title: 'Novidade',
      body: 'Texto',
      tone: 'success',
      kind: 'novidade',
      active: true,
      startsAt: new Date(Date.now() + 3_600_000).toISOString(),
      ctaLabel: 'Ver',
      ctaUrl: 'https://luminix.beauty',
    })
    expect(saved.statusCode).toBe(200)
    expect(await v(`SELECT luminix.clinic_announcements('${clinic}') AS v`)).toEqual([])
    await database.query(
      `SELECT luminix.platform_record_requests('app:x', now(), 10, 1, 2, 500, 90, '[{"at":"2026-12-12T00:00:00Z","method":"GET","route":"/x","status":500,"message":"boom"}]')`,
    )
    const obs = (await call('GET', '/platform/observability', 'boss')).json()
    expect(obs.last15m.requests).toBeGreaterThanOrEqual(10)
    expect(obs.errors[0]).toMatchObject({ route: '/x', status: 500 })
  })
})

describe('Kommite panel: in-app payments', () => {
  it('shows the payment choice and no Stripe status without a connected account', async () => {
    const list = (await call('GET', '/platform/clinics', 'boss')).json().clinics
    expect(list.find((c: { id: string }) => c.id === clinic)).toHaveProperty('inAppPayments')
    const stripe = await call('GET', `/platform/clinics/${clinic}/stripe`, 'boss')
    expect(stripe.json()).toEqual({ status: null })
    expect((await call('GET', `/platform/clinics/${clinic}/stripe`, 'staff')).statusCode).toBe(403)
  })
})

describe('Kommite panel: someone keeps trying and failing', () => {
  it('groups three refusals of the same action of a space within an hour', async () => {
    const entry = (status: number) => ({
      at: new Date().toISOString(),
      method: 'POST',
      route: '/clinics/:clinicId/onboarding/complete',
      status,
      message: 'Invalid professional hours',
      clinicId: clinic,
    })
    await database.query(
      "SELECT luminix.platform_record_requests('app:x', now(), 3, 0, 3, 30, 10, $1::jsonb)",
      [JSON.stringify([entry(400), entry(400)])],
    )
    expect(await v('SELECT luminix.platform_repeated_failures() AS v')).toEqual([])
    await database.query(
      "SELECT luminix.platform_record_requests('app:x', now(), 1, 0, 1, 10, 10, $1::jsonb)",
      [JSON.stringify([entry(400), { ...entry(400), clinicId: 'nada-disso' }])],
    )
    const repeated = await v('SELECT luminix.platform_repeated_failures() AS v')
    expect(repeated).toHaveLength(1)
    expect(repeated[0]).toMatchObject({ clinicId: clinic, count: 3, status: 400 })
  })
})

describe('Kommite panel: access recovery', () => {
  it('lists the accesses of a space and gives a lost one back on a new e-mail', async () => {
    const resets: [string, string][] = []
    const links: string[] = []
    const outbox: { to: string; tag: string }[] = []
    const recovery = await buildApp(
      {},
      {
        database,
        verifyToken: async (token) => ({ uid: token }),
        adminOrigin: 'https://app.luminix.beauty',
        mailer: { send: async (email) => void outbox.push(email) },
        staffDirectory: {
          ensureAccount: async () => ({ uid: 'x', created: false }),
          describe: async (uids) =>
            new Map(
              uids.map((uid) => [
                uid,
                {
                  lastSignInAt: null,
                  disabled: false,
                  email: resets.find(([u]) => u === uid)?.[1] ?? 'antigo@icloud.com',
                  providers: [{ id: 'apple.com', email: 'antigo@icloud.com' }],
                },
              ]),
            ),
          signInLink: async (email, url) => {
            links.push(url)
            return `https://luminix.firebaseapp.com/link?to=${email}`
          },
          resetAccess: async (uid, email) => {
            if (email === 'outra@example.com')
              throw Object.assign(new Error('in use'), { code: 'auth/email-already-exists' })
            resets.push([uid, email])
          },
        },
      },
    )
    await db.query('SELECT luminix.ensure_clinic_roles($1)', [clinic])
    const member = (
      await db.query<{ id: string }>(
        `INSERT INTO luminix.clinic_memberships (clinic_id, identity_id, role_id, display_name)
         SELECT $1, i.id, r.id, 'Marcos' FROM luminix.identities i, luminix.roles r
          WHERE i.firebase_uid = 'staff' AND r.clinic_id = $1 AND r.name = 'owner'
         RETURNING id`,
        [clinic],
      )
    ).rows[0]!.id
    const auth = (uid: string) => ({ authorization: `Bearer ${uid}` })
    try {
      const denied = await recovery.inject({
        url: `/platform/clinics/${clinic}/members`,
        headers: auth('staff'),
      })
      expect(denied.statusCode).toBe(403)
      const listed = await recovery.inject({
        url: `/platform/clinics/${clinic}/members`,
        headers: auth('boss'),
      })
      expect(listed.json().members).toEqual([
        expect.objectContaining({
          id: member,
          name: 'Marcos',
          role: 'owner',
          email: 'antigo@icloud.com',
          providers: [{ id: 'apple.com', email: 'antigo@icloud.com' }],
        }),
      ])
      const url = `/platform/clinics/${clinic}/members/${member}/reset-access`
      const taken = await recovery.inject({
        method: 'POST',
        url,
        headers: auth('boss'),
        payload: { email: 'outra@example.com' },
      })
      expect(taken.statusCode).toBe(409)
      expect(
        (
          await recovery.inject({
            method: 'POST',
            url,
            headers: auth('staff'),
            payload: { email: 'novo@example.com' },
          })
        ).statusCode,
      ).toBe(403)
      const reset = await recovery.inject({
        method: 'POST',
        url,
        headers: auth('boss'),
        payload: { email: ' Novo@Example.com ' },
      })
      expect(reset.statusCode).toBe(200)
      expect(resets).toEqual([['staff', 'novo@example.com']])
      expect(outbox).toEqual([
        expect.objectContaining({ to: 'novo@example.com', tag: 'access_recovery' }),
      ])
      expect(links[0]).toBe(`https://app.luminix.beauty/login?acesso=link&c=${clinic}`)
      expect(
        (
          await db.query<{ contact_email: string }>(
            'SELECT contact_email FROM luminix.clinic_memberships WHERE id = $1',
            [member],
          )
        ).rows[0]!.contact_email,
      ).toBe('novo@example.com')
      const again = await recovery.inject({
        method: 'POST',
        url: `/platform/clinics/${clinic}/members/${member}/access-link`,
        headers: auth('boss'),
      })
      expect(again.json()).toEqual({ ok: true, email: 'novo@example.com' })
      expect(outbox).toHaveLength(2)
    } finally {
      await recovery.close()
    }
  })
})

describe('Kommite panel: remove space', () => {
  const target = '22222222-2222-4222-8222-222222222222'
  beforeAll(async () => {
    await db.query(
      `INSERT INTO luminix.clinics (id, name, slug, status) VALUES ($1, 'Teste', 'teste', 'active')`,
      [target],
    )
  })
  it('needs admin, a configured PIN and the right PIN', async () => {
    const url = `/platform/clinics/${target}/remove`
    expect((await call('POST', url, 'staff', { pin: '2031' })).statusCode).toBe(403)
    delete process.env.PLATFORM_REMOVE_PIN
    expect((await call('POST', url, 'boss', { pin: '2031' })).statusCode).toBe(503)
    process.env.PLATFORM_REMOVE_PIN = 'test-pin'
    expect((await call('POST', url, 'boss', { pin: 'wrong' })).statusCode).toBe(403)
    const list = await call('GET', '/platform/clinics', 'boss')
    expect(list.json().clinics.map((c: { id: string }) => c.id)).toContain(target)
  })
  it('archives the space and hides it everywhere, keeping the data', async () => {
    const url = `/platform/clinics/${target}/remove`
    const done = await call('POST', url, 'boss', { pin: 'test-pin' })
    expect(done.statusCode).toBe(200)
    const list = await call('GET', '/platform/clinics', 'boss')
    expect(list.json().clinics.map((c: { id: string }) => c.id)).not.toContain(target)
    const row = await db.query('SELECT status FROM luminix.clinics WHERE id = $1', [target])
    expect((row.rows[0] as { status: string }).status).toBe('archived')
    expect((await call('POST', url, 'boss', { pin: 'test-pin' })).statusCode).toBe(404)
  })
})

describe('Kommite panel: support access', () => {
  const target = '33333333-3333-4333-8333-333333333333'
  beforeAll(async () => {
    await db.query(
      `INSERT INTO luminix.clinics (id, name, slug, status, share_code) VALUES ($1, 'Suporte', 'suporte', 'draft', 'ZZ-0001')`,
      [target],
    )
    const role = await db.query(
      `INSERT INTO luminix.roles (clinic_id, name) VALUES ($1, 'owner') RETURNING id`,
      [target],
    )
    await db.query(
      `INSERT INTO luminix.role_permissions (clinic_id, role_id, permission_code) VALUES ($1, $2, 'onboarding:manage')`,
      [target, (role.rows[0] as { id: string }).id],
    )
  })
  const post = (token: string, enabled: boolean) =>
    app.inject({
      method: 'POST',
      url: `/platform/clinics/${target}/support-access`,
      headers: { authorization: `Bearer ${token}` },
      payload: { enabled },
    })
  it('is admin only', async () => {
    expect((await post('staff', true)).statusCode).toBe(403)
  })
  it('lets the admin in as a hidden owner and takes the access back', async () => {
    const granted = await post('boss', true)
    expect(granted.statusCode).toBe(200)
    expect(granted.json().code).toBe('ZZ-0001')
    const authorize = (permission: string) =>
      db.query(
        `SELECT * FROM luminix.authorize_staff_clinic(
           (SELECT id FROM luminix.identities WHERE firebase_uid = 'boss'), $1::uuid, $2)`,
        [target, permission],
      )
    expect((await authorize('onboarding:manage')).rows).toHaveLength(1)
    const listed = await db.query(
      `SELECT * FROM luminix.list_staff_clinics((SELECT id FROM luminix.identities WHERE firebase_uid = 'boss'))`,
    )
    expect(listed.rows.map((r) => (r as { clinic_id: string }).clinic_id)).toContain(target)
    const clinics = (await call('GET', '/platform/clinics', 'boss')).json().clinics
    expect(clinics.find((c: { id: string }) => c.id === target).members).toBe(0)
    const members = await db.query(
      `SELECT luminix.platform_clinic_members(
         (SELECT id FROM luminix.identities WHERE firebase_uid = 'boss'), $1::uuid) AS v`,
      [target],
    )
    expect((members.rows[0] as { v: unknown[] }).v).toHaveLength(0)
    expect((await post('boss', false)).statusCode).toBe(200)
    await expect(authorize('onboarding:manage')).rejects.toThrow()
  })
})
