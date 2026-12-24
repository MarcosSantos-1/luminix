import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applyMigrations } from '../src/shared/database/migrations.js'
import { maintenanceLine } from '../src/modules/whatsapp/notices.js'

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

describe('lembrete de manutenção', () => {
  it('sugere o prazo pelo nome do serviço', async () => {
    const days = async (name: string) =>
      (
        await db.query<{ d: number | null }>('SELECT luminix.default_maintenance_days($1) AS d', [
          name,
        ])
      ).rows[0]!.d
    expect(await days('Manicure e pedicure')).toBe(21)
    expect(await days('Depilação de virilha')).toBe(30)
    expect(await days('Lash lifting')).toBe(45)
    expect(await days('Corte feminino')).toBe(45)
    expect(await days('Massagem relaxante')).toBeNull()
  })

  it('a fila roda sem erro para um espaço qualquer', async () => {
    const rows = await db.query(
      "SELECT * FROM luminix.maintenance_due('00000000-0000-0000-0000-000000000000', 40)",
    )
    expect(rows.rows).toEqual([])
    // Outside 9h–19h the function returns early: run the query itself through a copy.
    const source = (
      await db.query<{ def: string }>(
        "SELECT pg_get_functiondef('luminix.maintenance_due(uuid, integer)'::regprocedure) AS def",
      )
    ).rows[0]!.def
    const copy = source
      .replace('luminix.maintenance_due(', 'luminix.maintenance_due_any_hour(')
      .replace(/IF extract\(hour[^;]*;\s*END IF;/, '')
    expect(copy).not.toContain('extract(hour')
    await db.exec(copy)
    const any = await db.query(
      "SELECT * FROM luminix.maintenance_due_any_hour('00000000-0000-0000-0000-000000000000', 40)",
    )
    expect(any.rows).toEqual([])
  })

  it('a frase muda com o tipo de serviço', () => {
    expect(maintenanceLine('Alongamento em gel')).toContain('unhas')
    expect(maintenanceLine('Design de sobrancelha')).toContain('sobrancelhas')
    expect(maintenanceLine('Massagem')).toContain('manutenção')
  })
})

describe('uma mensagem por atendimento', () => {
  it('não repete se ela não voltar e só volta a lembrar depois de um novo atendimento', async () => {
    const one = async (sql: string, values: unknown[] = []) =>
      (await db.query<Record<string, string>>(sql, values)).rows[0]!
    const identity = await one("SELECT * FROM luminix.resolve_staff_identity('dona-lembrete')")
    const space = await one('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
      identity.identity_id,
      'Studio Lembrete',
    ])
    const clinic = space.clinic_id!
    await db.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
    await db.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
    const service = await one(
      `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, maintenance_days)
       VALUES ($1, 'Peeling coreano', 10000, 60, 30) RETURNING id`,
      [clinic],
    )
    const client = await one(
      `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone, source,
         whatsapp_opt_in_at) VALUES ($1, 'Ana', '+5511912345678', 'manager', now()) RETURNING id`,
      [clinic],
    )
    const visit = (daysAgo: number) =>
      one(
        `INSERT INTO luminix.appointments (clinic_id, clinic_client_id, service_id, starts_at,
           ends_at, status, booking_source)
         VALUES ($1, $2, $3, now() - make_interval(days => $4),
           now() - make_interval(days => $4) + interval '1 hour', 'completed', 'manager')
         RETURNING id`,
        [clinic, client.id, service.id, daysAgo],
      )
    const due = async () =>
      (
        await db.query<{ appointment_id: string }>(
          'SELECT * FROM luminix.maintenance_due_any_hour($1, 40)',
          [clinic],
        )
      ).rows.map((row) => row.appointment_id)
    const send = (appointment: string) =>
      db.query("SELECT luminix.claim_maintenance_message($1, $2, $3, 'whatsapp')", [
        clinic,
        client.id,
        appointment,
      ])

    const first = await visit(31)
    expect(await due()).toEqual([first.id])
    await send(first.id!)
    // Não voltou: dias depois, nada de novo.
    await db.query("UPDATE luminix.maintenance_messages SET sent_at = now() - interval '20 days'")
    expect(await due()).toEqual([])
    // Voltou e passaram de novo os 30 dias: um lembrete novo, do atendimento novo.
    await db.query(
      "UPDATE luminix.appointments SET starts_at = now() - interval '95 days', ends_at = now() - interval '95 days' + interval '1 hour' WHERE id = $1",
      [first.id],
    )
    const second = await visit(32)
    expect(await due()).toEqual([second.id])
  })
})
