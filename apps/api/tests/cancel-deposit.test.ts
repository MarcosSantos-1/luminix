import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// Cancelamento da cliente com sinal por Pix: dentro e fora do prazo, com e sem retenção, e o aviso
// que o gestor recebe dizendo o que fazer com o dinheiro (o Luminix não devolve Pix do espaço).
let db: PGlite
let connection: SqlConnection
let clinic: string
let slug: string
let laser: string
let brush: string

const basic = { sex: 'female', birthDate: '1992-04-10', allergies: 'no', cosmeticAllergy: 'no' }
const anamnesis = {
  level: 1,
  answers: basic,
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
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['dona-pix'])
  ).rows[0].identity_id
  clinic = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        'Studio Pix',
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
       VALUES ($1, $2, true, '[{"start":"09:00","end":"13:00"}]')`,
      [clinic, weekday],
    )
  await connection.query(
    `INSERT INTO luminix.booking_policies (clinic_id, booking_notice_minutes, booking_window_days,
       deposit_scope, deposit_percent, pix_key, pix_key_type)
     VALUES ($1, 0, 60, 'selected', 30, 'pix@studio.com', 'email')`,
    [clinic],
  )
  laser = String(
    (
      await connection.query(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode, deposit_required)
         VALUES ($1, 'Laser', 15000, 60, 'instant', true) RETURNING id`,
        [clinic],
      )
    ).rows[0].id,
  )
  brush = String(
    (
      await connection.query(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
         VALUES ($1, 'Escova', 8000, 60, 'instant') RETURNING id`,
        [clinic],
      )
    ).rows[0].id,
  )
  await db.exec('SET ROLE luminix_api')
  await joinAs('ana-pix')
  await joinAs('bia-pix')
})

afterAll(async () => {
  await db.close()
})

describe('cancelamento da cliente com sinal por Pix', () => {
  const day = [10, 1, 2, 3, 4]
  async function confirmedVisit(nth: number, user = 'ana-pix') {
    const booked = (
      await call(user, 'POST', `/client/spaces/${slug}/appointments`, {
        serviceId: laser,
        localStartsAt: `${nextWeekday(nth)}T12:00`,
        paymentMethod: 'local',
        deposit: 'pix',
      })
    ).json()
    await call(user, 'POST', `/client/spaces/${slug}/appointments/${booked.id}/deposit-paid`)
    await call('dona-pix', 'POST', `/clinics/${clinic}/appointments/${booked.id}/deposit/confirm`)
    return String(booked.id)
  }
  const rules = async (notice: number, lateRetention: number) => {
    await db.exec('RESET ROLE')
    await sql(
      `UPDATE luminix.booking_policies SET cancellation_notice_minutes = $2,
         late_change_retention_percent = $3, allow_client_cancellation = true WHERE clinic_id = $1`,
      [clinic, notice, lateRetention],
    )
    await db.exec('SET ROLE luminix_api')
  }
  const lastStaffPush = async (id: string) => {
    await db.exec('RESET ROLE')
    const [push] = await sql(
      `SELECT title, body FROM luminix.push_outbox WHERE audience = 'staff' AND title LIKE '%cancelado%'
        ORDER BY id DESC LIMIT 1`,
    )
    await db.exec('SET ROLE luminix_api')
    expect(id).toBeTruthy()
    return String(push?.body ?? '')
  }
  const row = async (id: string) =>
    (
      await sql(
        'SELECT status, cancellation_origin, deposit_return_cents FROM luminix.appointments WHERE id = $1',
        [id],
      )
    )[0]

  it('inside the deadline: tells her all comes back and tells the team to send the Pix', async () => {
    await rules(60, 50)
    const id = await confirmedVisit(day[0]!)
    const preview = (
      await call('ana-pix', 'GET', `/client/spaces/${slug}/appointments/${id}/cancel`)
    ).json()
    expect(preview).toMatchObject({ late: false, pixDepositCents: 4500, pixReturnCents: 4500 })
    const done = await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments/${id}/cancel`)
    expect(done.statusCode).toBe(200)
    expect(await row(id)).toMatchObject({ status: 'canceled', deposit_return_cents: 4500 })
    const body = await lastStaffPush(id)
    expect(body).toContain('Devolva o sinal de R$ 45,00 por Pix')
    expect(body).toContain('Sinais para devolver')
  })

  it('after the deadline with 50% retention: returns half, space keeps half', async () => {
    await rules(10080, 50)
    const id = await confirmedVisit(day[1]!)
    const preview = (
      await call('ana-pix', 'GET', `/client/spaces/${slug}/appointments/${id}/cancel`)
    ).json()
    expect(preview).toMatchObject({ late: true, pixDepositCents: 4500, pixReturnCents: 2250 })
    expect(
      (await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments/${id}/cancel`))
        .statusCode,
    ).toBe(200)
    expect(await row(id)).toMatchObject({
      cancellation_origin: 'client_request',
      deposit_return_cents: 2250,
    })
    const body = await lastStaffPush(id)
    expect(body).toContain('Devolva R$ 22,50 por Pix')
    expect(body).toContain('R$ 22,50 ficam com o espaço')
  })

  it('after the deadline and the space keeps it all: nothing to return, the team is told', async () => {
    await rules(10080, 100)
    const id = await confirmedVisit(day[2]!)
    const preview = (
      await call('ana-pix', 'GET', `/client/spaces/${slug}/appointments/${id}/cancel`)
    ).json()
    expect(preview).toMatchObject({ late: true, pixDepositCents: 4500, pixReturnCents: 0 })
    await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments/${id}/cancel`)
    expect(await row(id)).toMatchObject({ status: 'canceled', deposit_return_cents: null })
    const body = await lastStaffPush(id)
    expect(body).toContain('fica com o espaço: nada a devolver')
  })

  it('after the deadline with no retention: still returns it all', async () => {
    await rules(10080, 0)
    const id = await confirmedVisit(day[3]!)
    await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments/${id}/cancel`)
    expect(await row(id)).toMatchObject({ deposit_return_cents: 4500 })
  })

  it('a deposit nobody paid yet is given up freely, with nothing to return and no money warning', async () => {
    await rules(10080, 100)
    const booked = (
      await call('bia-pix', 'POST', `/client/spaces/${slug}/appointments`, {
        serviceId: laser,
        localStartsAt: `${nextWeekday(day[4]!)}T12:00`,
        paymentMethod: 'local',
        deposit: 'pix',
      })
    ).json()
    expect(
      (await call('bia-pix', 'POST', `/client/spaces/${slug}/appointments/${booked.id}/cancel`))
        .statusCode,
    ).toBe(200)
    expect(await row(String(booked.id))).toMatchObject({
      status: 'canceled',
      deposit_return_cents: null,
    })
    const body = await lastStaffPush(String(booked.id))
    expect(body).not.toContain('Devolva')
    expect(body).not.toContain('nada a devolver')
  })

  async function reportedVisit(nth: number, hour: string) {
    const booked = (
      await call('bia-pix', 'POST', `/client/spaces/${slug}/appointments`, {
        serviceId: laser,
        localStartsAt: `${nextWeekday(nth)}T${hour}`,
        paymentMethod: 'local',
        deposit: 'pix',
      })
    ).json()
    await call('bia-pix', 'POST', `/client/spaces/${slug}/appointments/${booked.id}/deposit-paid`)
    return String(booked.id)
  }

  it('tells her the state of the deposit before canceling, even when the space has not checked it', async () => {
    await rules(10080, 100)
    const reported = await reportedVisit(1, '10:00')
    expect(
      (
        await call('bia-pix', 'GET', `/client/spaces/${slug}/appointments/${reported}/cancel`)
      ).json(),
    ).toMatchObject({ late: true, pixState: 'reported', pixDepositCents: 4500, pixReturnCents: 0 })
    const awaiting = (
      await call('bia-pix', 'POST', `/client/spaces/${slug}/appointments`, {
        serviceId: laser,
        localStartsAt: `${nextWeekday(2)}T10:00`,
        paymentMethod: 'local',
        deposit: 'pix',
      })
    ).json()
    expect(
      (
        await call('bia-pix', 'GET', `/client/spaces/${slug}/appointments/${awaiting.id}/cancel`)
      ).json(),
    ).toMatchObject({ late: true, pixState: 'awaiting', pixDepositCents: 4500 })
  })

  it('a Pix she reported but nobody checked: canceling late tells the team what to do', async () => {
    await rules(10080, 100)
    const kept = await reportedVisit(3, '10:00')
    await call('bia-pix', 'POST', `/client/spaces/${slug}/appointments/${kept}/cancel`)
    let body = await lastStaffPush(kept)
    expect(body).toContain('ainda não conferiu')
    expect(body).toContain('o sinal fica com o espaço pela sua regra')

    await rules(10080, 0)
    const back = await reportedVisit(4, '10:00')
    await call('bia-pix', 'POST', `/client/spaces/${slug}/appointments/${back}/cancel`)
    body = await lastStaffPush(back)
    expect(body).toContain('devolva tudo por Pix')
  })

  it('when the space cancels a confirmed deposit, the client is told it will be returned', async () => {
    await rules(60, 0)
    const id = await confirmedVisit(5)
    expect(
      (
        await call('dona-pix', 'PUT', `/clinics/${clinic}/appointments/${id}/status`, {
          status: 'canceled',
          note: 'Imprevisto',
        })
      ).statusCode,
    ).toBe(200)
    await db.exec('RESET ROLE')
    const [push] = await sql(
      "SELECT body FROM luminix.push_outbox WHERE audience = 'client' AND title LIKE '%cancelado%' ORDER BY id DESC LIMIT 1",
    )
    await db.exec('SET ROLE luminix_api')
    expect(String(push?.body)).toContain('O espaço vai devolver R$ 45,00 do seu sinal por Pix')
    expect(String(push?.body)).toContain('Em caso de dúvidas, fale com a clínica')
  })

  it('a space that closed online cancellation refuses a paid visit', async () => {
    await rules(60, 0)
    const id = await confirmedVisit(11)
    await db.exec('RESET ROLE')
    await sql(
      'UPDATE luminix.booking_policies SET allow_client_cancellation = false WHERE clinic_id = $1',
      [clinic],
    )
    await db.exec('SET ROLE luminix_api')
    const refused = await call(
      'ana-pix',
      'POST',
      `/client/spaces/${slug}/appointments/${id}/cancel`,
    )
    expect(refused.statusCode).not.toBe(200)
    expect(await row(id)).toMatchObject({ status: 'confirmed' })
  })
})
