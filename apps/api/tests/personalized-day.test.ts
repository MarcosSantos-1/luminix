import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// Dia personalizado do espaço (ex.: hoje até 21h) na área da cliente: o horário que o gestor
// personaliza precisa aparecer para quem agenda, sem estourar o turno de quem tem turno próprio.
let db: PGlite
let connection: SqlConnection
let clinic: string
let slug: string
let depilacao: string
let sonia: string
let bia: string

const basic = { sex: 'female', birthDate: '1992-04-10', allergies: 'no', cosmeticAllergy: 'no' }
const anamnesis = {
  level: 1,
  // Depilação asks for the CPF (valid) in the record.
  answers: { ...basic, cpf: '529.982.247-25' },
  photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==',
  consent: true,
}

/** The nth weekday after today: different numbers never land on the same date. */
function nextWeekday(nth = 2) {
  const date = new Date()
  for (let left = nth; left > 0;) {
    date.setUTCDate(date.getUTCDate() + 1)
    if (![0, 6].includes(date.getUTCDay())) left--
  }
  return date.toISOString().slice(0, 10)
}

async function call(user: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) {
  const app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: { connect: async () => ({ ...connection, release: () => {} }) },
      verifyToken: async (token) => ({ uid: token }),
    },
  )
  try {
    return await app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${user}` },
      ...(payload ? { payload } : {}),
    })
  } finally {
    await app.close()
  }
}

async function joinAs(user: string) {
  await call(user, 'PUT', '/client/me', {
    name: `Cliente ${user}`,
    email: `${user}@example.com`,
    phone: '(11) 98888-7777',
  })
  await call(user, 'PUT', '/client/me/anamnesis', anamnesis)
  await call(user, 'POST', '/client/spaces', { slug, shareAnamnesis: true })
}

const sql = async (text: string, values: unknown[] = []) =>
  (await db.query<Record<string, unknown>>(text, values)).rows

const day = (nth: number) => nextWeekday(nth)
function nextSaturday() {
  const date = new Date()
  do date.setUTCDate(date.getUTCDate() + 1)
  while (date.getUTCDay() !== 6)
  return date.toISOString().slice(0, 10)
}
const slotsOf = async (date: string) => {
  const answer = await call(
    'visitante',
    'GET',
    `/client/public/${slug}/availability?serviceId=${depilacao}&date=${date}`,
  )
  expect(answer.statusCode).toBe(200)
  return answer.json().slots as Record<string, string[]>
}
const override = async (date: string, periods: { start: string; end: string }[]) => {
  await db.exec('RESET ROLE')
  await sql(
    `INSERT INTO luminix.schedule_overrides (clinic_id, local_date, is_available, periods)
     VALUES ($1, $2, true, $3::jsonb)
     ON CONFLICT (clinic_id, local_date) DO UPDATE SET is_available = true, periods = EXCLUDED.periods`,
    [clinic, date, JSON.stringify(periods)],
  )
  await db.exec('SET ROLE luminix_api')
}
const week = async (professional: string, weekday: number, periods: object[]) => {
  await db.exec('RESET ROLE')
  await sql(
    `INSERT INTO luminix.professional_weekly_availability (clinic_id, professional_id, weekday, is_available, periods)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (clinic_id, professional_id, weekday) DO UPDATE SET is_available = EXCLUDED.is_available, periods = EXCLUDED.periods`,
    [clinic, professional, weekday, periods.length > 0, JSON.stringify(periods)],
  )
  await db.exec('SET ROLE luminix_api')
}
const normal = [
  { start: '09:00', end: '13:00' },
  { start: '14:00', end: '18:00' },
]
const until21 = [
  { start: '09:00', end: '13:00' },
  { start: '14:00', end: '21:00' },
]

beforeAll(async () => {
  db = new PGlite()
  connection = {
    async query(text, values) {
      if (values) return db.query(text, values)
      const results = await db.exec(text)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  const identity = (
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['dona-dia'])
  ).rows[0].identity_id
  clinic = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        'Charme e Bela',
      ])
    ).rows[0].clinic_id,
  )
  slug = String(
    (
      await connection.query(
        "UPDATE luminix.clinics SET status = 'active' WHERE id = $1 RETURNING slug",
        [clinic],
      )
    ).rows[0].slug,
  )
  await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  await connection.query(
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone, public_enabled,
       anamnesis_level)
     VALUES ($1, 'Dona', 'dona@example.com', '+5511999999999', true, 1)`,
    [clinic],
  )
  for (let weekday = 1; weekday <= 5; weekday++)
    await connection.query(
      `INSERT INTO luminix.weekly_availability (clinic_id, weekday, is_available, periods)
       VALUES ($1, $2, true, $3::jsonb)`,
      [clinic, weekday, JSON.stringify(normal)],
    )
  await connection.query(
    'INSERT INTO luminix.booking_policies (clinic_id, booking_notice_minutes, booking_window_days) VALUES ($1, 0, 60)',
    [clinic],
  )
  depilacao = String(
    (
      await connection.query(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
         VALUES ($1, 'Depilação com cera: virilha simples', 6000, 30, 'instant') RETURNING id`,
        [clinic],
      )
    ).rows[0].id,
  )
  sonia = String(
    (
      await connection.query(
        "INSERT INTO luminix.professionals (clinic_id, display_name) VALUES ($1, 'Sonia') RETURNING id",
        [clinic],
      )
    ).rows[0].id,
  )
  // Sonia works the same hours as the space (what the onboarding copies).
  for (let weekday = 1; weekday <= 5; weekday++) await week(sonia, weekday, normal)
  await week(sonia, 6, [])
  await db.exec('SET ROLE luminix_api')
})

afterAll(async () => {
  await db.close()
})

describe('dia personalizado do espaço na área da cliente', () => {
  it('a disponibilidade informa o prazo de cancelamento do serviço', async () => {
    const answer = await call(
      'visitante',
      'GET',
      `/client/public/${slug}/availability?serviceId=${depilacao}&date=${day(3)}`,
    )
    // 12 hours is the default of a space that never changed it.
    expect(answer.json().cancelNoticeMinutes).toBe(720)
  })

  it('sem personalizar, o último horário de 30 min é 17:30', async () => {
    const slots = (await slotsOf(day(3)))[sonia]!
    expect(slots).toContain('17:30')
    expect(slots).not.toContain('18:00')
  })

  it('espaço personalizado até 21h: a única profissional atende até 21h, mantendo o intervalo', async () => {
    const date = day(3)
    await override(date, until21)
    const slots = (await slotsOf(date))[sonia]!
    expect(slots).toEqual(expect.arrayContaining(['17:30', '18:00', '19:00', '20:30']))
    expect(slots).not.toContain('21:00')
    // The break of the space (13:00 to 14:00) stays closed.
    expect(slots).toContain('12:30')
    expect(slots).not.toContain('13:00')
    expect(slots).not.toContain('13:30')
  })

  it('o horário de uma sexta aberta num dia normalmente fechado vale para a única profissional', async () => {
    const date = nextSaturday()
    expect((await slotsOf(date))[sonia]).toEqual([])
    await override(date, [{ start: '09:00', end: '13:00' }])
    const slots = (await slotsOf(date))[sonia]!
    expect(slots[0]).toBe('09:00')
    expect(slots).toContain('12:30')
  })

  it('com duas profissionais, quem tem o mesmo turno do espaço segue; quem tem turno próprio não passa dele', async () => {
    await db.exec('RESET ROLE')
    bia = String(
      (
        await connection.query(
          "INSERT INTO luminix.professionals (clinic_id, display_name) VALUES ($1, 'Bia') RETURNING id",
          [clinic],
        )
      ).rows[0].id,
    )
    await db.exec('SET ROLE luminix_api')
    // Bia only works in the afternoon, 14:00 to 18:00: a shift of her own.
    for (let weekday = 1; weekday <= 5; weekday++)
      await week(bia, weekday, [{ start: '14:00', end: '18:00' }])
    await week(bia, 6, [])
    const date = day(4)
    await override(date, until21)
    const slots = await slotsOf(date)
    expect(slots[sonia]).toEqual(expect.arrayContaining(['18:00', '20:30']))
    expect(slots[bia]).toContain('17:30')
    expect(slots[bia]).not.toContain('18:00')
    expect(slots[bia]).not.toContain('09:00')
  })

  it('um dia aberto de propósito não coloca na agenda quem não trabalha naquele dia da semana (mais de uma pessoa)', async () => {
    const date = nextSaturday()
    const slots = await slotsOf(date)
    expect(slots[sonia]).toEqual([])
    expect(slots[bia]).toEqual([])
  })

  it('a proteção de agendamentos concorda: um horário marcado depois das 18h num dia personalizado não é fora do expediente', async () => {
    // Back to one person: Bia leaves, so Sonia is the only attendant again.
    await db.exec('RESET ROLE')
    await sql("UPDATE luminix.professionals SET status = 'archived' WHERE id = $1", [bia])
    await db.exec('SET ROLE luminix_api')
    const date = day(3)
    await joinAs('cliente-dia')
    const booked = await call('cliente-dia', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: depilacao,
      localStartsAt: `${date}T19:00`,
      paymentMethod: 'local',
    })
    expect(booked.json()).toMatchObject({ id: expect.any(String) })
    await db.exec('RESET ROLE')
    const [state] = await sql(
      'SELECT state, closed FROM luminix.schedule_appointment_states($1) WHERE appointment_id = $2',
      [clinic, booked.json().id],
    )
    await db.exec('SET ROLE luminix_api')
    expect(state).toEqual({ state: 'ok', closed: false })
  })
})
