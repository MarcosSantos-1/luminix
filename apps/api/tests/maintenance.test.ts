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
