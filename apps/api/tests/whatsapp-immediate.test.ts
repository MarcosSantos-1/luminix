import { PGlite } from '@electric-sql/pglite'
import Fastify from 'fastify'
import { afterEach, expect, it, vi } from 'vitest'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import { registerTenantContext } from '../src/shared/tenant/tenant-context.js'
import { whatsappRoutes } from '../src/modules/whatsapp/routes.js'
import { runAction } from '../src/modules/whatsapp/actions.js'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('sends the booking notice right after the write, without the minute timer', async () => {
  const db = new PGlite()
  const connection: SqlConnection = {
    async query(text, values) {
      if (values) return db.query(text, values)
      const results = await db.exec(text)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  const one = async (sql: string, values: unknown[] = []) =>
    (await db.query<Record<string, string>>(sql, values)).rows[0]!
  const { identity_id: identity } = await one(
    "SELECT * FROM luminix.resolve_staff_identity('dona-na-hora')",
  )
  const { clinic_id: clinic } = await one(
    'SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)',
    [identity, 'Studio Na Hora'],
  )
  await db.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
  await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  const { id: client } = await one(
    `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone)
     VALUES ($1, 'Cliente', '+5511987654321') RETURNING id`,
    [clinic],
  )
  const { id: service } = await one(
    `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes)
     VALUES ($1, 'Serviço', 10000, 30) RETURNING id`,
    [clinic],
  )
  await db.query(
    `INSERT INTO luminix.appointments
       (clinic_id, clinic_client_id, service_id, starts_at, ends_at, booking_source)
     VALUES ($1, $2, $3, now() + interval '3 days', now() + interval '3 days 30 minutes', 'manager')`,
    [clinic, client, service],
  )

  vi.stubEnv('FLY_PROCESS_GROUP', 'app')
  vi.stubEnv(
    'ZAPSTER_CHANNELS',
    JSON.stringify([
      {
        token: 'synthetic-token',
        instanceId: 'instance',
        hook: 'h'.repeat(32),
        clinicId: clinic,
        identityId: identity,
        phones: ['5511987654321'],
      },
    ]),
  )
  const send = vi.fn(async () => new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', send)
  const app = Fastify()
  await registerTenantContext(app)
  const pool = { connect: async () => ({ ...connection, release: () => {} }) }
  whatsappRoutes(app, connection, pool, async () => null)
  app.post('/clinics/:clinicId/probe', async (request) => {
    request.noticeClinic = clinic
    return {}
  })
  // A link answered without a session (confirm by link) marks its space the same way.
  app.post('/client/appointment-links/:token', async (request) => {
    request.noticeClinic = clinic
    return {}
  })

  await app.inject({ method: 'POST', url: '/client/appointment-links/qualquer' })
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1), { timeout: 5000 })
  // A second write does not repeat the message.
  await app.inject({ method: 'POST', url: `/clinics/${clinic}/probe` })
  await new Promise((done) => setTimeout(done, 300))
  expect(send).toHaveBeenCalledTimes(1)
  // The space did not find the Pix: the client hears it, once.
  await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  await db.query(
    `UPDATE luminix.appointments
        SET deposit_status = 'awaiting', deposit_cents = 3000, deposit_due_at = starts_at,
            deposit_disputed_at = now()
      WHERE clinic_id = $1`,
    [clinic],
  )
  await app.inject({ method: 'POST', url: `/clinics/${clinic}/probe` })
  await vi.waitFor(() => expect(JSON.stringify(send.mock.calls)).toContain('localizou o Pix'), {
    timeout: 5000,
  })
  const sent = send.mock.calls.length
  await app.inject({ method: 'POST', url: `/clinics/${clinic}/probe` })
  await new Promise((done) => setTimeout(done, 300))
  expect(send).toHaveBeenCalledTimes(sent)
  await app.close()
}, 60_000)

it('sends "Pedir confirmação" from the sheet, records it and accepts the SIM', async () => {
  const db = new PGlite()
  const connection: SqlConnection = {
    async query(text, values) {
      if (values) return db.query(text, values)
      const results = await db.exec(text)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  const one = async (sql: string, values: unknown[] = []) =>
    (await db.query<Record<string, string>>(sql, values)).rows[0]!
  const { identity_id: identity } = await one(
    "SELECT * FROM luminix.resolve_staff_identity('dona-na-hora')",
  )
  const { clinic_id: clinic } = await one(
    'SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)',
    [identity, 'Studio Na Hora'],
  )
  await db.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
  await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  const { id: client } = await one(
    `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone)
     VALUES ($1, 'Cliente', '+5511987654321') RETURNING id`,
    [clinic],
  )
  const { id: service } = await one(
    `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes)
     VALUES ($1, 'Serviço', 10000, 30) RETURNING id`,
    [clinic],
  )
  await db.query(
    `INSERT INTO luminix.appointments
       (clinic_id, clinic_client_id, service_id, starts_at, ends_at, booking_source)
     VALUES ($1, $2, $3, now() + interval '3 days', now() + interval '3 days 30 minutes', 'manager')`,
    [clinic, client, service],
  )

  vi.stubEnv('FLY_PROCESS_GROUP', 'app')
  vi.stubEnv(
    'ZAPSTER_CHANNELS',
    JSON.stringify([
      {
        token: 'synthetic-token',
        instanceId: 'instance',
        hook: 'h'.repeat(32),
        clinicId: clinic,
        identityId: identity,
        phones: ['5511987654321'],
      },
    ]),
  )
  const send = vi.fn(async () => new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', send)
  const app = Fastify()
  await registerTenantContext(app)
  const pool = { connect: async () => ({ ...connection, release: () => {} }) }
  whatsappRoutes(app, connection, pool, async () => identity)
  const { id } = await one('SELECT id FROM luminix.appointments')
  const url = `/clinics/${clinic}/appointments/${id}/whatsapp`

  const first = await app.inject({ method: 'POST', url, payload: { kind: 'confirm' } })
  expect(first.json()).toEqual({ status: 'accepted' })
  const row = await one(
    'SELECT whatsapp_confirmation_sent_at AS sent, status FROM luminix.appointments WHERE id = $1',
    [id],
  )
  expect(row.sent).toBeTruthy()

  const outcome = await runAction(pool, clinic, identity, '5511987654321', {
    kind: 'yes',
    code: id.slice(0, 8),
  })
  expect(outcome?.reply).toContain('Presença confirmada')
  const confirmed = await one(
    'SELECT client_confirmed_at AS at, status FROM luminix.appointments WHERE id = $1',
    [id],
  )
  expect(confirmed.at).toBeTruthy()
  expect(confirmed.status).toBe('confirmed')

  // The team moves it: confirmed no longer, until she says yes again.
  await db.query(
    "SELECT set_config('luminix.clinic_id', $1, false), set_config('luminix.identity_id', $2, false)",
    [clinic, identity],
  )
  await db.query(
    `SELECT luminix.reschedule_appointment($1, $2, now() + interval '5 days',
       now() + interval '5 days 30 minutes', '{}')`,
    [clinic, id],
  )
  const moved = `SELECT client_confirmed_at AS at,
    coalesce(reconfirm_starts_at = starts_at, false)::text AS pending
    FROM luminix.appointments WHERE id = $1`
  expect(await one(moved, [id])).toEqual({ at: null, pending: 'true' })
  await runAction(pool, clinic, identity, '5511987654321', { kind: 'yes', code: id.slice(0, 8) })
  expect((await one(moved, [id])).at).toBeTruthy()
  await app.close()
  await db.close()
}, 30_000)
