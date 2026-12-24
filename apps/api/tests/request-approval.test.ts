import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applyMigrations } from '../src/shared/database/migrations.js'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await applyMigrations({
    async query(sql, values) {
      if (values) return db.query(sql, values)
      const results = await db.exec(sql)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  })
}, 60000)

afterAll(async () => {
  await db?.close()
})

describe('como a cliente marca', () => {
  it('só "cliente pede" deixa o horário aguardando em todas as funções de reserva', async () => {
    const { rows } = await db.query<{ name: string; src: string }>(
      `SELECT p.proname AS name, p.prosrc AS src FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'luminix' AND p.prosrc LIKE '%v_mode%'`,
    )
    expect(rows.map((row) => row.name)).toEqual(
      expect.arrayContaining(['client_book_appointment', 'whatsapp_book_appointment']),
    )
    for (const row of rows) expect(row.src).not.toContain("v_mode = 'instant'")
  })

  it('avisa a dona que é um pedido para aprovar', async () => {
    const { rows } = await db.query<{ src: string }>(
      "SELECT prosrc AS src FROM pg_proc WHERE proname = 'queue_appointment_push'",
    )
    expect(rows[0]!.src).toContain('Pedido para aprovar')
  })

  it('ao aprovar na Agenda, o banco roda o aviso da cliente sem erro', async () => {
    const one = async (sql: string, values: unknown[] = []) =>
      (await db.query<Record<string, string>>(sql, values)).rows[0]!
    const identity = await one("SELECT * FROM luminix.resolve_staff_identity('dona-pedido')")
    const clinic = (
      await one('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity.identity_id,
        'Studio Pedido',
      ])
    ).clinic_id!
    await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
    const service = await one(
      `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
       VALUES ($1, 'Avaliar antes', 10000, 60, 'request') RETURNING id`,
      [clinic],
    )
    const client = await one(
      `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone, source)
       VALUES ($1, 'Bia', '+5511912345679', 'manager') RETURNING id`,
      [clinic],
    )
    // With an account of her own, so the approval notice has where to go.
    const account = await one("SELECT * FROM luminix.resolve_staff_identity('cliente-pedido')")
    const profile = await one(
      'INSERT INTO luminix.client_profiles (identity_id) VALUES ($1) RETURNING id',
      [account.identity_id],
    )
    await db.query('UPDATE luminix.clinic_clients SET client_profile_id = $2 WHERE id = $1', [
      client.id,
      profile.id,
    ])
    const visit = await one(
      `INSERT INTO luminix.appointments (clinic_id, clinic_client_id, service_id, starts_at,
         ends_at, status, booking_source)
       VALUES ($1, $2, $3, now() + interval '2 days', now() + interval '2 days 1 hour',
         'scheduled', 'client') RETURNING id`,
      [clinic, client.id, service.id],
    )
    const push = await one(
      "SELECT title FROM luminix.push_outbox WHERE clinic_id = $1 AND audience = 'staff'",
      [clinic],
    )
    expect(push.title).toContain('Pedido para aprovar')
    await db.query("SELECT set_config('luminix.identity_id', $1, false)", [identity.identity_id])
    await db.query("UPDATE luminix.appointments SET status = 'confirmed' WHERE id = $1", [visit.id])
    expect(
      (await one('SELECT status FROM luminix.appointments WHERE id = $1', [visit.id])).status,
    ).toBe('confirmed')
    const approved = await one(
      "SELECT title FROM luminix.push_outbox WHERE clinic_id = $1 AND audience = 'client' AND title LIKE '%aprovado%'",
      [clinic],
    )
    expect(approved.title).toContain('Horário aprovado')
  })

  it('cada modo grava o horário do jeito certo', async () => {
    const one = async (sql: string, values: unknown[] = []) =>
      (await db.query<Record<string, string>>(sql, values)).rows[0]!
    const identity = await one("SELECT * FROM luminix.resolve_staff_identity('dona-modos')")
    const clinic = (
      await one('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity.identity_id,
        'Studio Modos',
      ])
    ).clinic_id!
    await db.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
    await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
    const client = await one(
      `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone, source)
       VALUES ($1, 'Lia', '+5511912345670', 'manager') RETURNING id`,
      [clinic],
    )
    // "manual_release" needs a rented device with dates; its rule is covered by the first test.
    const modes = { instant: 'confirmed', request: 'scheduled' }
    let day = 2
    for (const [mode, status] of Object.entries(modes)) {
      const service = await one(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
         VALUES ($1, $2, 10000, 60, $3) RETURNING id`,
        [clinic, mode, mode],
      )
      day += 1
      const booked = await one(
        `SELECT luminix.whatsapp_book_appointment($1, $2, '+5511912345670', $3, NULL,
           now() + make_interval(days => $4), now() + make_interval(days => $4, hours => 1)) AS id`,
        [clinic, client.id, service.id, day],
      )
      // The function answers with { id, status, ... }.
      const { id } = booked.id as unknown as { id: string }
      const visit = await one('SELECT status FROM luminix.appointments WHERE id = $1', [id])
      expect([mode, visit.status]).toEqual([mode, status])
    }
  })
})
