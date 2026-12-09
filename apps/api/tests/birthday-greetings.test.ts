import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

let db: PGlite
let connection: SqlConnection
let clinic: string
let client: string

beforeAll(async () => {
  db = new PGlite()
  connection = {
    async query(sql, values) {
      if (values) return db.query(sql, values)
      const result = await db.exec(sql)
      return { rows: result.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  const identity = (
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['owner-bd'])
  ).rows[0].identity_id
  clinic = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        'Espaço BD',
      ])
    ).rows[0].clinic_id,
  )
  await connection.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
  await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  client = String(
    (
      await connection.query(
        `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_email, birth_date,
           marketing_opt_in, marketing_opt_in_at)
         VALUES ($1, 'Ana Souza', 'ana@example.com', luminix.clinic_today(), true, now()) RETURNING id`,
        [clinic],
      )
    ).rows[0].id,
  )
  await connection.query(
    'INSERT INTO luminix.birthday_settings (clinic_id, email) VALUES ($1, true)',
    [clinic],
  )
  await connection.query("SELECT set_config('luminix.clinic_id', '', false)")
  await db.exec('SET ROLE luminix_api')
})

afterAll(async () => {
  await db.close()
})

describe('parabéns automático', () => {
  it('lists today birthdays across spaces without a tenant context', async () => {
    const rows = (await connection.query('SELECT * FROM luminix.birthday_due()')).rows
    // Before 8h (Brasília) nothing is due yet; after that, the client with the e-mail channel on.
    const hour = Number(
      (
        await connection.query(
          "SELECT extract(hour FROM now() AT TIME ZONE 'America/Sao_Paulo') AS h",
        )
      ).rows[0].h,
    )
    if (hour < 8) expect(rows).toEqual([])
    else
      expect(rows).toMatchObject([
        { client_id: client, send_email: true, send_whatsapp: false, clinic_name: 'Espaço BD' },
      ])
  })

  it('lets only one caller claim a greeting per client, year and channel', async () => {
    const claim = async (channel: string) =>
      (
        await connection.query('SELECT luminix.claim_birthday_greeting($1, $2, $3) AS ok', [
          clinic,
          client,
          channel,
        ])
      ).rows[0].ok
    expect(await claim('email')).toBe(true)
    expect(await claim('email')).toBe(false)
    expect(await claim('whatsapp')).toBe(true)
    const after = (await connection.query('SELECT * FROM luminix.birthday_due()')).rows
    expect(after.every((row) => row.send_email === false)).toBe(true)
  })
})
