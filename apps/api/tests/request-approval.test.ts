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
  })
})
