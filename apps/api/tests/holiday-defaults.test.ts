import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// Migration 0087: the onboarding holiday card ("abre em feriados") becomes an unconfirmed
// special date on each holiday; a manual answer always wins and booked days are left alone.
let db: PGlite
let connection: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
let clinicA: string
let facial: string

const ymd = (offset: number) => {
  const value = new Date()
  value.setUTCHours(12, 0, 0, 0)
  value.setUTCDate(value.getUTCDate() + offset)
  return value.toISOString().slice(0, 10)
}
const dow = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()
/** First date from `offset` days ahead that matches the weekday test. */
const nextDate = (offset: number, match: (weekday: number) => boolean) => {
  for (let day = offset; ; day++) if (match(dow(ymd(day)))) return ymd(day)
}

beforeAll(async () => {
  db = new PGlite()
  connection = {
    async query(sql, values) {
      if (values) return db.query(sql, values)
      const results = await db.exec(sql)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  const identity = async (uid: string) =>
    String(
      (await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', [uid])).rows[0]
        .identity_id,
    )
  const clinic = async (owner: string, name: string) =>
    String(
      (
        await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1, $2)', [
          owner,
          name,
        ])
      ).rows[0].clinic_id,
    )
  clinicA = await clinic(await identity('holiday-a'), 'Feriados A')
  await clinic(await identity('holiday-b'), 'Feriados B')
  await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinicA])
  facial = String(
    (
      await connection.query(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes)
         VALUES ($1, 'Limpeza de pele', 12000, 60) RETURNING id`,
        [clinicA],
      )
    ).rows[0].id,
  )
})

beforeEach(async () => {
  await app?.close()
  app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: { connect: async () => ({ ...connection, release: () => {} }) },
      verifyToken: async (token) => ({ uid: token }),
    },
  )
})

afterAll(async () => {
  await app?.close()
  await db?.close()
})

function call(
  uid: string,
  method: 'GET' | 'POST' | 'PUT',
  clinic: string,
  path: string,
  body?: object,
) {
  return app.inject({
    method,
    url: `/clinics/${clinic}/${path}`,
    headers: body
      ? { authorization: `Bearer ${uid}`, 'content-type': 'application/json' }
      : { authorization: `Bearer ${uid}` },
    payload: body ? JSON.stringify(body) : undefined,
  })
}

/** The onboarding answer lives in the draft; tests write it as the database owner. */
async function setPolicy(holidayHours: object | null) {
  await db.exec('RESET ROLE')
  await connection.query(
    `INSERT INTO luminix.onboarding_drafts (clinic_id, created_by_membership_id, payload)
     SELECT $1, m.id, $2::jsonb FROM luminix.clinic_memberships m WHERE m.clinic_id = $1 LIMIT 1
     ON CONFLICT (clinic_id) DO UPDATE SET payload = EXCLUDED.payload`,
    [clinicA, JSON.stringify({ clinic: holidayHours ? { holidayHours } : {} })],
  )
  await db.exec('SET ROLE luminix_api')
}

async function override(date: string) {
  return (
    await connection.query(
      `SELECT is_available, periods, reason, holiday_default
         FROM luminix.schedule_overrides WHERE clinic_id = $1 AND local_date = $2::date`,
      [clinicA, date],
    )
  ).rows[0]
}

describe('feriados com resposta padrão', () => {
  // Open Monday to Saturday; Sunday closed.
  const open = nextDate(20, (weekday) => weekday >= 1 && weekday <= 5)
  const booked = nextDate(40, (weekday) => weekday >= 1 && weekday <= 5)
  const sunday = nextDate(20, (weekday) => weekday === 0)
  const tooFar = ymd(420)
  const holidays = [
    { date: open, name: 'Natal' },
    { date: booked, name: 'Finados' },
    { date: sunday, name: 'Páscoa' },
    { date: tooFar, name: 'Ano-Novo' },
  ]

  it('marks holidays open in the holiday hours, unconfirmed, without touching booked days', async () => {
    await db.exec('SET ROLE luminix_api')
    const week = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      isAvailable: weekday !== 0,
      periods: weekday !== 0 ? [{ start: '08:00', end: '18:00' }] : [],
    }))
    expect(
      (await call('holiday-a', 'PUT', clinicA, 'availability', { mode: 'weekly', days: week }))
        .statusCode,
    ).toBe(200)
    const client = (
      await call('holiday-a', 'POST', clinicA, 'clients', {
        name: 'Ana Feriado',
        phone: '+5511999991111',
      })
    ).json().client.id
    expect(
      (
        await call('holiday-a', 'POST', clinicA, 'appointments', {
          clientId: client,
          serviceId: facial,
          localStartsAt: `${booked}T10:00`,
        })
      ).statusCode,
    ).toBe(201)

    // Never touched the holiday card (shown switched off): closed by default.
    await setPolicy(null)
    expect(
      (await call('holiday-a', 'PUT', clinicA, 'holiday-defaults', { holidays })).json(),
    ).toEqual({ changed: 1 })
    expect(await override(open)).toMatchObject({
      is_available: false,
      periods: [],
      holiday_default: true,
    })
    expect(await override(booked)).toBeUndefined()

    await setPolicy({
      enabled: true,
      start: '09:00',
      end: '15:00',
      breaks: [{ start: '12:00', end: '13:00' }],
    })
    const first = await call('holiday-a', 'PUT', clinicA, 'holiday-defaults', { holidays })
    expect(first.statusCode).toBe(200)
    expect(first.json()).toEqual({ changed: 1 })
    expect(await override(open)).toEqual({
      is_available: true,
      periods: [
        { start: '09:00', end: '12:00' },
        { start: '13:00', end: '15:00' },
      ],
      reason: 'Natal (aberto)',
      holiday_default: true,
    })
    expect(await override(booked)).toBeUndefined()
    expect(await override(sunday)).toBeUndefined()
    expect(await override(tooFar)).toBeUndefined()

    // The agenda reads the flag to ask for a confirmation.
    const agenda = await call(
      'holiday-a',
      'GET',
      clinicA,
      `agenda?from=${open}T00:00:00.000Z&to=${open}T23:59:59.999Z`,
    )
    expect(agenda.json().overrides[0]).toMatchObject({ holiday_default: true })

    // Idempotent.
    expect(
      (await call('holiday-a', 'PUT', clinicA, 'holiday-defaults', { holidays })).json(),
    ).toEqual({ changed: 0 })
  })

  it('follows a policy change while unconfirmed and stops once the manager answers', async () => {
    await setPolicy({ enabled: false, start: '09:00', end: '18:00', breaks: [] })
    expect(
      (await call('holiday-a', 'PUT', clinicA, 'holiday-defaults', { holidays })).json(),
    ).toEqual({ changed: 1 })
    expect(await override(open)).toMatchObject({
      is_available: false,
      periods: [],
      reason: 'Natal',
      holiday_default: true,
    })

    // "Abrir normal" in the agenda: a manual answer clears the flag and always wins.
    expect(
      (
        await call('holiday-a', 'PUT', clinicA, 'availability', {
          mode: 'override',
          date: open,
          isAvailable: true,
          periods: [{ start: '08:00', end: '18:00' }],
          reason: 'Natal (aberto)',
        })
      ).statusCode,
    ).toBe(200)
    expect(await override(open)).toMatchObject({ is_available: true, holiday_default: false })
    expect(
      (await call('holiday-a', 'PUT', clinicA, 'holiday-defaults', { holidays })).json(),
    ).toEqual({ changed: 0 })
    expect(await override(open)).toMatchObject({ is_available: true, holiday_default: false })
  })

  it('belongs to the clinic and checks the list', async () => {
    expect(
      (await call('holiday-b', 'PUT', clinicA, 'holiday-defaults', { holidays })).statusCode,
    ).toBe(403)
    expect(
      (
        await call('holiday-a', 'PUT', clinicA, 'holiday-defaults', {
          holidays: [{ date: 'amanhã', name: 'Natal' }],
        })
      ).statusCode,
    ).toBe(400)
  })
})

describe('primeiros passos', () => {
  it('reads what the space already did', async () => {
    const steps = await call('holiday-a', 'GET', clinicA, 'first-steps')
    expect(steps.statusCode).toBe(200)
    expect(steps.json()).toEqual({
      services: 1,
      hours: true,
      published: false,
      clients: 1,
      appointments: 1,
      completed: false,
    })
    expect((await call('holiday-b', 'GET', clinicA, 'first-steps')).statusCode).toBe(403)
    // Finished once, finished on every device (0100); only the space marks it.
    expect((await call('holiday-b', 'POST', clinicA, 'first-steps/done', {})).statusCode).toBe(403)
    expect((await call('holiday-a', 'POST', clinicA, 'first-steps/done', {})).statusCode).toBe(200)
    expect((await call('holiday-a', 'GET', clinicA, 'first-steps')).json().completed).toBe(true)
  })
})
