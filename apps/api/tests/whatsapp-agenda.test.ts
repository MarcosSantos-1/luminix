import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import {
  agendaNotices,
  agendaRequest,
  morningMinute,
  ownerAgenda,
} from '../src/modules/whatsapp/agenda.js'

it('understands short agenda commands only', () => {
  expect(agendaRequest('Agenda')).toBe('today')
  expect(agendaRequest('quais os agendamentos de hoje?')).toBe('today')
  expect(agendaRequest('agenda amanhã')).toBe('tomorrow')
  expect(agendaRequest('Bom dia, me manda a agenda da semana')).toBe('week')
  expect(agendaRequest('clientes dessa semana')).toBe('week')
  expect(agendaRequest('como abro a agenda?')).toBeNull()
  expect(agendaRequest('clientes')).toBeNull()
  expect(agendaRequest('agenda aberta para dezembro')).toBeNull()
})

it('sends the morning agenda in the space slot and answers only the owner', async () => {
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
    "SELECT * FROM luminix.resolve_staff_identity('dona-agenda')",
  )
  const { clinic_id: clinic } = await one(
    'SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)',
    [identity, 'Studio Agenda'],
  )
  await db.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
  await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  await db.query(
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone)
     VALUES ($1, 'Ana Souza', 'dona@example.com', '+5511991111111')`,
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
  // 14:00 in São Paulo, today of the test clock.
  await db.query(
    `INSERT INTO luminix.appointments
       (clinic_id, clinic_client_id, service_id, starts_at, ends_at, booking_source)
     VALUES ($1, $2, $3, '2030-03-11T17:00:00Z', '2030-03-11T17:30:00Z', 'manager')`,
    [clinic, client, service],
  )
  const pool = { connect: async () => ({ ...connection, release: () => {} }) }
  const support = { phones: ['5511991111111'], send: async () => {} }
  const at = (minute: number) => new Date(Date.parse('2030-03-11T03:00:00Z') + minute * 60000)
  const slot = morningMinute(clinic)
  expect(slot).toBeGreaterThanOrEqual(6 * 60)
  expect(slot).toBeLessThan(8 * 60)
  expect(await agendaNotices(pool, support, clinic, identity, at(slot - 1))).toEqual([])
  expect(await agendaNotices(pool, support, clinic, identity, at(12 * 60))).toEqual([])
  const [morning] = await agendaNotices(pool, support, clinic, identity, at(slot))
  expect(morning!.key).toBe(`agenda:${clinic}:2030-03-11`)
  const message = morning!.message
  if (typeof message !== 'function') throw new Error('unexpected')
  const sent = await message()
  expect(sent.text).toContain('Bom dia, Ana!')
  // 2030-03-11 is a Monday: the whole week, grouped by day.
  expect(sent.text).toContain('Esta semana')
  expect(sent.text).toContain('*14:00* Cliente · Serviço')

  // Tuesday 12: closed by default (no hours) and nothing booked, so no good morning.
  const tuesday = (minute: number) => at(24 * 60 + minute)
  expect(await agendaNotices(pool, support, clinic, identity, tuesday(slot))).toEqual([])
  // Open on Tuesdays: the day's agenda goes out, even when it is free.
  await db.query(
    `INSERT INTO luminix.weekly_availability (clinic_id, weekday, is_available, periods)
     VALUES ($1, 2, true, '[{"start":"09:00","end":"18:00"}]')`,
    [clinic],
  )
  const [open] = await agendaNotices(pool, support, clinic, identity, tuesday(slot))
  expect(open!.key).toBe(`agenda:${clinic}:2030-03-12`)
  const openMessage = open!.message
  if (typeof openMessage !== 'function') throw new Error('unexpected')
  expect((await openMessage()).text).toContain('Hoje, terça-feira')
  // A vacation of the whole space closes that Tuesday again.
  await db.query(
    `INSERT INTO luminix.schedule_closures (clinic_id, starts_on, ends_on, kind)
     VALUES ($1, '2030-03-12', '2030-03-12', 'vacation')`,
    [clinic],
  )
  expect(await agendaNotices(pool, support, clinic, identity, tuesday(slot))).toEqual([])
  // Unless a visit was booked on that closed day anyway.
  await db.query(
    `INSERT INTO luminix.appointments
       (clinic_id, clinic_client_id, service_id, starts_at, ends_at, booking_source)
     VALUES ($1, $2, $3, '2030-03-12T13:00:00Z', '2030-03-12T13:30:00Z', 'manager')`,
    [clinic, client, service],
  )
  expect(await agendaNotices(pool, support, clinic, identity, tuesday(slot))).toHaveLength(1)
  await db.query("DELETE FROM luminix.appointments WHERE starts_at = '2030-03-12T13:00:00Z'")

  const spaces = [{ clinicId: clinic, identityId: identity }]
  const ask = (number: string, text: string) =>
    ownerAgenda(pool, spaces, { number, text }, at(slot))
  // Meta and some providers report the number without the ninth digit.
  expect((await ask('551191111111', 'agenda'))?.text).toContain('14:00')
  expect((await ask('5511991111111', 'agenda amanhã'))?.text).toContain('não tem atendimentos')
  expect((await ask('5511991111111', 'agenda da semana'))?.text).toContain(
    '7 dias o *Studio Agenda* tem 1 atendimento',
  )
  expect(await ask('5511987654321', 'agenda')).toBeNull()
  // With a team, each line says who attends.
  expect((await ask('5511991111111', 'agenda'))?.text).not.toContain(' · com ')
  const { id: professional } = await one(
    "INSERT INTO luminix.professionals (clinic_id, display_name) VALUES ($1, 'Jackson') RETURNING id",
    [clinic],
  )
  await db.query("INSERT INTO luminix.professionals (clinic_id, display_name) VALUES ($1, 'Bia')", [
    clinic,
  ])
  await db.query('UPDATE luminix.appointments SET professional_id = $1', [professional])
  expect((await ask('5511991111111', 'agenda'))?.text).toContain('Serviço · com Jackson')
  await db.close()
}, 60_000)
