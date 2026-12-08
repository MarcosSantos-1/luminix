import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import { artNotices, clientNotices, reportNotices } from '../src/modules/whatsapp/notices.js'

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

  expect(await artNotices(pool, support, clinic, identity)).toEqual([])
  const report = await reportNotices(pool, support, clinic, identity)
  // Sent only during the first five days of a month.
  const { due: reportDue } = await one(
    'SELECT extract(day FROM luminix.clinic_today()) <= 5 AS due',
  )
  expect(report.length).toBe(reportDue ? 1 : 0)
  await db.close()
}, 60_000)
