import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildApp } from '../src/app.js'
import { runPlatformNotifier } from '../src/modules/platform/notifier.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

let db: PGlite
let database: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
const own = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'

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
  for (const uid of ['boss', 'staff'])
    await app.inject({ url: '/auth/session', headers: { authorization: `Bearer ${uid}` } })
  await db.query(`INSERT INTO luminix.platform_admins (identity_id)
     SELECT id FROM luminix.identities WHERE firebase_uid = 'boss'`)
  await db.query(
    `INSERT INTO luminix.clinics (id, name, slug, status, created_at) VALUES
     ($1, 'Teste', 'teste', 'active', now() - interval '9 days'),
     ($2, 'Outro', 'outro', 'active', now() - interval '9 days')`,
    [own, other],
  )
  // "boss" is the real owner of the test space, with a professional and the sign-up record.
  await db.query('SELECT luminix.ensure_clinic_roles($1)', [own])
  await db.query(
    `WITH m AS (INSERT INTO luminix.clinic_memberships (clinic_id, identity_id, role_id, display_name)
       SELECT $1, i.id, r.id, 'Dono' FROM luminix.identities i, luminix.roles r
        WHERE i.firebase_uid = 'boss' AND r.clinic_id = $1 AND r.name = 'owner' RETURNING id)
     INSERT INTO luminix.professionals (clinic_id, membership_id, display_name)
     SELECT $1, id, 'Dono' FROM m`,
    [own],
  )
  await db.query(
    `INSERT INTO luminix.owner_clinic_bootstraps (identity_id, clinic_id, request_name)
     SELECT id, $1, 'Teste' FROM luminix.identities WHERE firebase_uid = 'boss'`,
    [own],
  )
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const call = (
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  url: string,
  payload?: unknown,
  uid = 'boss',
) =>
  app.inject({
    method,
    url,
    payload: payload as never,
    headers: { authorization: `Bearer ${uid}` },
  })

describe('Kommite account', () => {
  it('stops depending on its own space and survives the space being removed', async () => {
    const before = (await call('GET', '/platform/account')).json().spaces
    expect(before).toEqual([expect.objectContaining({ clinicId: own, support: false })])
    expect(
      (await call('POST', '/platform/account/detach', { clinicId: own }, 'staff')).statusCode,
    ).toBe(403)
    expect((await call('POST', '/platform/account/detach', { clinicId: own })).json().changed).toBe(
      true,
    )
    expect((await call('POST', '/platform/account/detach', { clinicId: own })).json().changed).toBe(
      false,
    )
    const after = (await call('GET', '/platform/account')).json().spaces
    expect(after).toEqual([expect.objectContaining({ clinicId: own, support: true })])
    // The space no longer lists the account, so "Recuperar conta" there cannot reach it.
    expect((await call('GET', `/platform/clinics/${own}/members`)).json().members).toEqual([])
    const professional = await db.query<{ membership_id: string | null }>(
      'SELECT membership_id FROM luminix.professionals WHERE clinic_id = $1',
      [own],
    )
    expect(professional.rows).toEqual([{ membership_id: null }])
    expect((await db.query('SELECT 1 FROM luminix.owner_clinic_bootstraps')).rows).toHaveLength(0)
    process.env.PLATFORM_REMOVE_PIN = 'test-pin'
    expect(
      (await call('POST', `/platform/clinics/${own}/remove`, { pin: 'test-pin' })).statusCode,
    ).toBe(200)
    expect((await call('GET', '/platform/me')).json()).toMatchObject({ admin: true })
    expect((await call('GET', '/platform/clinics')).statusCode).toBe(200)
  })
})

describe('Kommite leads', () => {
  it('is admin only, on every new route', async () => {
    for (const url of ['account', 'integrations', 'leads', 'items', 'notifications'])
      expect((await call('GET', `/platform/${url}`, undefined, 'staff')).statusCode, url).toBe(403)
    expect(
      (
        await call(
          'POST',
          '/platform/leads',
          { spaceName: 'X', status: 'new', channel: 'direct' },
          'staff',
        )
      ).statusCode,
    ).toBe(403)
    expect((await call('POST', '/platform/push/test', undefined, 'staff')).statusCode).toBe(403)
  })

  it('follows a lead from the first contact to a registered space with its referral', async () => {
    const bad = await call('POST', '/platform/leads', {
      spaceName: ' ',
      status: 'new',
      channel: 'direct',
    })
    expect(bad.statusCode).toBe(400)
    const affiliate = (
      await call('POST', '/platform/affiliates', {
        name: 'João Silva',
        kind: 'acquaintance',
        rewardCents: 5000,
      })
    ).json().id
    const base = {
      spaceName: 'Studio Bella',
      status: 'new',
      channel: 'direct',
      whatsapp: '11999990000',
      nextContactAt: new Date(Date.now() - 60_000).toISOString(),
      affiliateId: affiliate,
    }
    const id = (await call('POST', '/platform/leads', base)).json().id
    await call('POST', `/platform/leads/${id}/events`, { kind: 'note', body: 'Gosta de áudio' })
    const lead = async () =>
      (await call('GET', '/platform/leads')).json().leads.find((l: { id: string }) => l.id === id)
    expect(await lead()).toMatchObject({ status: 'new', lastContactAt: null, contactName: null })
    await call('POST', `/platform/leads/${id}/events`, { kind: 'whatsapp' })
    expect(await lead()).toMatchObject({ status: 'contacted', affiliateName: 'João Silva' })
    expect((await lead()).lastContactAt).not.toBeNull()
    const saved = await call('PUT', `/platform/leads/${id}`, {
      ...base,
      status: 'registered',
      clinicId: other,
    })
    expect(saved.statusCode).toBe(200)
    expect(await lead()).toMatchObject({
      status: 'registered',
      clinicName: 'Outro',
      nextContactAt: null,
    })
    const events = (await call('GET', `/platform/leads/${id}/events`)).json().events
    expect(events.map((e: { kind: string }) => e.kind).sort()).toEqual([
      'note',
      'status',
      'whatsapp',
    ])
    const referrals = (await call('GET', '/platform/referrals')).json()
    expect(referrals.affiliates[0].code).toBe('JOAOSILVA')
    expect(referrals.referrals).toEqual([
      expect.objectContaining({ clinicId: other, rewardCents: 5000, status: 'pending' }),
    ])
    const twin = await call('POST', '/platform/leads', { ...base, clinicId: other })
    expect(twin.statusCode).toBe(409)
    expect((await call('PUT', `/platform/leads/${own}`, base)).statusCode).toBe(404)
  })
})

describe('Kommite referral closing', () => {
  it('pays only the reviewed referrals and frees a canceled space', async () => {
    const data = async () => (await call('GET', '/platform/referrals')).json()
    const [first] = (await data()).referrals
    const save = (id: string | null, body: object) =>
      call(id ? 'PUT' : 'POST', `/platform/referrals${id ? `/${id}` : ''}`, body)
    await save(first.id, { affiliateId: first.affiliateId, clinicId: other, status: 'qualified' })
    const second = (
      await save(null, { affiliateId: first.affiliateId, leadName: 'Outra', status: 'qualified' })
    ).json().id
    const paid = await call('POST', `/platform/affiliates/${first.affiliateId}/pay`, {
      referralIds: [first.id],
      note: 'Pix 26/12',
    })
    expect(paid.json()).toEqual({ count: 1, totalCents: 5000 })
    expect((await data()).affiliates[0]).toMatchObject({ owedCents: 5000, paidCents: 5000 })
    // Paying the same list twice never counts twice.
    const again = await call('POST', `/platform/affiliates/${first.affiliateId}/pay`, {
      referralIds: [first.id],
    })
    expect(again.json()).toEqual({ count: 0, totalCents: 0 })
    await save(first.id, { affiliateId: first.affiliateId, clinicId: other, status: 'canceled' })
    expect(
      (await save(second, { affiliateId: first.affiliateId, clinicId: other, status: 'pending' }))
        .statusCode,
    ).toBe(200)
  })
})

describe('Kommite items and notifications', () => {
  it('starts with the launch list and validates the status of each kind', async () => {
    const items = (await call('GET', '/platform/items')).json().items
    expect(items.filter((i: { kind: string }) => i.kind === 'launch').length).toBeGreaterThan(5)
    const event = { kind: 'event', title: 'Demo', status: 'open', data: { type: 'demo' } }
    expect((await call('POST', '/platform/items', { ...event, status: 'live' })).statusCode).toBe(
      400,
    )
    const startsAt = new Date(Date.now() + 5 * 60_000).toISOString()
    const endsAt = new Date(Date.now() - 60_000).toISOString()
    expect((await call('POST', '/platform/items', { ...event, startsAt, endsAt })).statusCode).toBe(
      400,
    )
    const id = (await call('POST', '/platform/items', { ...event, startsAt })).json().id
    expect(
      (await call('PUT', `/platform/items/${id}`, { ...event, startsAt, status: 'done' }))
        .statusCode,
    ).toBe(200)
    await call('PUT', `/platform/items/${id}`, { ...event, startsAt })
  })

  it('collects each fact once, respects muted kinds and marks as read', async () => {
    delete process.env.VAPID_PUBLIC_KEY
    await call('POST', '/platform/leads', {
      spaceName: 'Clínica Viva',
      status: 'contacted',
      channel: 'call',
      nextContactAt: new Date(Date.now() - 60_000).toISOString(),
    })
    await call('POST', '/platform/leads', {
      spaceName: 'Não chamar',
      status: 'contacted',
      channel: 'call',
      doNotContact: true,
      nextContactAt: new Date(Date.now() - 60_000).toISOString(),
    })
    await runPlatformNotifier(database, app.log)
    const first = (await call('GET', '/platform/notifications')).json()
    const titles = first.items.map((n: { title: string }) => n.title)
    expect(titles).toContain('Hora de chamar Clínica Viva')
    expect(titles).toContain('Demo')
    expect(titles.join()).not.toContain('Não chamar')
    expect(first.publicKey).toBeNull()
    await runPlatformNotifier(database, app.log)
    expect((await call('GET', '/platform/notifications')).json().items).toHaveLength(
      first.items.length,
    )

    const sub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'k', auth: 'a' } }
    expect(
      (await call('PUT', '/platform/push/subscription', { ...sub, endpoint: 'http://x' }))
        .statusCode,
    ).toBe(400)
    expect((await call('PUT', '/platform/push/subscription', sub)).statusCode).toBe(200)
    await call('PUT', '/platform/notifications/preferences', { muted: ['event'] })
    const claimed = (await database.query('SELECT * FROM luminix.platform_claim_notifications()'))
      .rows
    expect(claimed.map((r) => r.title)).toContain('Hora de chamar Clínica Viva')
    expect(claimed.map((r) => r.title)).not.toContain('Demo')
    expect(
      (await database.query('SELECT * FROM luminix.platform_claim_notifications()')).rows,
    ).toEqual([])

    await call('POST', '/platform/notifications/read', {})
    expect((await call('GET', '/platform/notifications')).json()).toMatchObject({
      unread: 0,
      devices: 1,
      muted: ['event'],
    })
    await call('POST', '/platform/push/unsubscribe', { endpoint: sub.endpoint })
    expect((await call('GET', '/platform/notifications')).json().devices).toBe(0)
  })
})
