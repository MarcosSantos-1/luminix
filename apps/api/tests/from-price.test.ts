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

const one = async (sql: string, values: unknown[] = []) =>
  (await db.query<Record<string, string>>(sql, values)).rows[0]!

describe('a partir de', () => {
  it('cobra sinal sobre o valor inicial e deixa o valor final subir', async () => {
    const owner = await one("SELECT * FROM luminix.resolve_staff_identity('dona-apartir')")
    const clinic = (
      await one('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        owner.identity_id,
        'Studio A Partir',
      ])
    ).clinic_id!
    await db.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
    await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
    const service = (
      await one(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, price_type, duration_minutes,
           deposit_required)
         VALUES ($1, 'Mechas', 10000, 'from', 60, true) RETURNING id`,
        [clinic],
      )
    ).id!
    await db.query(
      `INSERT INTO luminix.booking_policies (clinic_id, deposit_scope, deposit_percent, pix_key,
         pix_key_type) VALUES ($1, 'selected', 30, 'chave@pix.com', 'email')
       ON CONFLICT (clinic_id) DO UPDATE SET deposit_scope = 'selected', deposit_percent = 30,
         pix_key = 'chave@pix.com', pix_key_type = 'email'`,
      [clinic],
    )
    const rule = await one(
      `SELECT luminix.service_requires_deposit($1, $2)::text AS needed,
              luminix.deposit_share($1, $2, 10000)::text AS cents`,
      [clinic, service],
    )
    expect(rule).toEqual({ needed: 'true', cents: '3000' })

    const client = (
      await one(
        `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone, source)
         VALUES ($1, 'Lia', '+5511912345670', 'manager') RETURNING id`,
        [clinic],
      )
    ).id!
    const visit = (
      await one(
        `INSERT INTO luminix.appointments (clinic_id, clinic_client_id, service_id, starts_at,
           ends_at, status, booking_source, price_cents)
         VALUES ($1, $2, $3, now() + interval '1 day', now() + interval '1 day 1 hour',
           'confirmed', 'manager', 10000) RETURNING id`,
        [clinic, client, service],
      )
    ).id!
    const team = await one("SELECT * FROM luminix.resolve_staff_identity('equipe-apartir')")
    await db.query('SELECT luminix.ensure_clinic_roles($1)', [clinic])
    await db.query(
      `INSERT INTO luminix.clinic_memberships (clinic_id, identity_id, role_id)
       SELECT $1, $2, id FROM luminix.roles WHERE clinic_id = $1 AND name = 'team'`,
      [clinic, team.identity_id],
    )
    const price = async (identity: string, cents: number) => {
      await db.query("SELECT set_config('luminix.identity_id', $1, false)", [identity])
      await db.query('SELECT luminix.set_appointment_agreed_price($1, $2, $3)', [
        clinic,
        visit,
        cents,
      ])
      return (await one('SELECT price_cents::text AS p FROM luminix.appointments WHERE id = $1', [
        visit,
      ])).p
    }
    expect(await price(team.identity_id!, 18000)).toBe('18000')
    await expect(price(team.identity_id!, 9000)).rejects.toThrow('Price unavailable')
    expect(await price(owner.identity_id!, 9000)).toBe('9000')
  })
})
