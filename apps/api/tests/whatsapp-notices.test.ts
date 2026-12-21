import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import { parseAction, runAction } from '../src/modules/whatsapp/actions.js'
import {
  artNotices,
  clientNotices,
  completedNotices,
  depositChecks,
  homeRequests,
  reportNotices,
} from '../src/modules/whatsapp/notices.js'

it('derives client and owner notices from stored state', async () => {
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
    "SELECT * FROM luminix.resolve_staff_identity('dona-avisos')",
  )
  const { clinic_id: clinic } = await one(
    'SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)',
    [identity, 'Studio Avisos'],
  )
  await db.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
  await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  await db.query(
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone)
     VALUES ($1, 'Dona', 'dona@example.com', '+5511911111111')`,
    [clinic],
  )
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
  const pool = { connect: async () => ({ ...connection, release: () => {} }) }
  const phones = ['5511987654321']
  const agenda = { phones, send: async () => {} }
  const support = { phones: ['5511911111111'], send: async () => {} }

  const booked = await clientNotices(pool, agenda, clinic, identity)
  expect(booked.map((n) => n.key.split(':')[0])).toEqual(['booked'])

  await db.query(
    `UPDATE luminix.appointments SET deposit_cents = 2000, deposit_status = 'awaiting',
       deposit_due_at = now() + interval '1 hour' WHERE clinic_id = $1`,
    [clinic],
  )
  const due = await clientNotices(pool, agenda, clinic, identity)
  expect(due.map((n) => n.key.split(':')[0])).toEqual(['deposit-due'])

  await db.query("UPDATE luminix.appointments SET deposit_status = 'reported'")
  const [check] = await depositChecks(pool, support, clinic, identity)
  const message = check!.message
  if (typeof message === 'function') throw new Error('unexpected')
  const received = parseAction(message.buttons![0]!.id)!
  // Only the space's own phone may confirm a deposit.
  expect(await runAction(pool, clinic, identity, phones[0]!, received)).toBeNull()
  expect((await runAction(pool, clinic, identity, support.phones[0]!, received))?.reply).toContain(
    'confirmado',
  )

  expect(parseAction('Não recebi 0a1b2c3d')?.kind).toBe('missing')
  const yes = parseAction('Sim!')!
  expect(await runAction(pool, clinic, identity, support.phones[0]!, yes)).toBeNull()
  await db.query(
    "UPDATE luminix.appointments SET starts_at = now() + interval '5 hours', ends_at = now() + interval '6 hours'",
  )
  expect((await runAction(pool, clinic, identity, phones[0]!, yes))?.reply).toContain('Presença')

  // Completed: thank-you with only what was recorded, once per visit.
  expect(await completedNotices(pool, agenda, clinic, identity)).toEqual([])
  await db.query(
    "UPDATE luminix.appointments SET status = 'completed', starts_at = now() - interval '1 hour', ends_at = now(), updated_at = now()",
  )
  const [done] = await completedNotices(pool, agenda, clinic, identity)
  expect(done!.key).toMatch(/^completed:/)
  const thanks = done!.message
  if (typeof thanks === 'function') throw new Error('unexpected')
  expect(thanks.text).toContain('Seu atendimento foi concluído.')
  // The Pix deposit already confirmed above counts as received.
  expect(thanks.text.replace(/\u00a0/g, ' ')).toContain('Pagamento de R$ 20,00 recebido por Pix.')
  await db.query(
    `INSERT INTO luminix.finance_entries
       (clinic_id, kind, amount_cents, occurred_on, description, method, appointment_id)
     SELECT clinic_id, 'income', 8000, current_date, 'Serviço', 'pix', id FROM luminix.appointments`,
  )
  const [paidNotice] = await completedNotices(pool, agenda, clinic, identity)
  const paid = paidNotice!.message
  if (typeof paid === 'function') throw new Error('unexpected')
  expect(paid.text.replace(/\u00a0/g, ' ')).toContain('Pagamento de R$ 100,00 recebido por Pix.')

  expect(await artNotices(pool, support, clinic, identity)).toEqual([])
  const report = await reportNotices(pool, support, clinic, identity)
  // Sent only during the first five days of a month.
  const { due: reportDue } = await one(
    'SELECT extract(day FROM luminix.clinic_today()) <= 5 AS due',
  )
  expect(report.length).toBe(reportDue ? 1 : 0)
  await db.close()
}, 60_000)

it('tells the owner about a home visit request and lets her accept or decline it', async () => {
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
    "SELECT * FROM luminix.resolve_staff_identity('dona-casa')",
  )
  const { clinic_id: clinic } = await one(
    'SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)',
    [identity, 'Studio Casa'],
  )
  await db.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
  await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  await db.query(
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone)
     VALUES ($1, 'Dona', 'dona@example.com', '+5511911111111')`,
    [clinic],
  )
  const { id: client } = await one(
    `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone)
     VALUES ($1, 'Ana Paula', '+5511987654321') RETURNING id`,
    [clinic],
  )
  const { id: service } = await one(
    `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes)
     VALUES ($1, 'Massagem', 15000, 60) RETURNING id`,
    [clinic],
  )
  const insert = () =>
    one(
      `INSERT INTO luminix.appointments
         (clinic_id, clinic_client_id, service_id, starts_at, ends_at, booking_source, at_home,
          home_address, home_lat, home_lng, home_fee_cents, price_cents, status)
       VALUES ($1, $2, $3, now() + interval '3 days', now() + interval '3 days 1 hour', 'client',
               true, 'Rua das Flores, 120 · Centro', -23.56, -46.65, 2000, 17000, 'scheduled')
       RETURNING id`,
      [clinic, client, service],
    )
  const { id: first } = await insert()
  // As client_set_home_visit does: the travel fee joins the price after the booking.
  await db.query('UPDATE luminix.appointments SET price_cents = 17000 WHERE id = $1', [first])
  const pool = { connect: async () => ({ ...connection, release: () => {} }) }
  const support = { phones: ['5511911111111'], send: async () => {} }

  const [notice] = await homeRequests(pool, support, clinic, identity)
  expect(notice!.key).toBe(`home-request:${first}`)
  const message = typeof notice!.message === 'function' ? await notice!.message() : notice!.message
  const text = message.text.replace(/\u00a0/g, ' ')
  expect(text).toContain('Ana Paula')
  expect(text).toContain('(11) 98765-4321')
  expect(text).toContain('Rua das Flores, 120')
  expect(text).toContain('https://maps.google.com/?q=-23.56,-46.65')
  expect(text).toContain('R$ 170,00 (já com R$ 20,00 de deslocamento)')

  const accept = parseAction(message.buttons![0]!.id)!
  expect(accept.kind).toBe('homeAccept')
  // Only the space's own phone decides.
  expect(await runAction(pool, clinic, identity, '5511987654321', accept)).toBeNull()
  expect((await runAction(pool, clinic, identity, support.phones[0]!, accept))?.reply).toContain(
    'aprovado',
  )
  expect((await one('SELECT status FROM luminix.appointments WHERE id = $1', [first])).status).toBe(
    'confirmed',
  )
  // Answered again: nothing changes.
  expect((await runAction(pool, clinic, identity, support.phones[0]!, accept))?.reply).toContain(
    'já está aprovado',
  )
  expect(await homeRequests(pool, support, clinic, identity)).toEqual([])

  const { id: second } = await insert()
  const decline = parseAction(`RECUSO ${second.slice(0, 8)}`)!
  expect(decline.kind).toBe('homeDecline')
  expect((await runAction(pool, clinic, identity, support.phones[0]!, decline))?.reply).toContain(
    'recusado',
  )
  expect(
    (await one('SELECT status FROM luminix.appointments WHERE id = $1', [second])).status,
  ).toBe('canceled')
})
