import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// ADR-037: sinal por Pix do espaço. The slot is held until the team confirms the deposit;
// an unpaid hold past its time frees the slot; confirming records a Pix payment of the visit.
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

describe('sinal por Pix', () => {
  it('asks an app that cannot show the Pix code to update instead of holding the slot', async () => {
    const old = await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: laser,
      localStartsAt: `${nextWeekday()}T09:00`,
      paymentMethod: 'local',
    })
    expect(old.statusCode).toBe(409)
    expect(old.json().error).toBe('Deposit required')
  })

  it('holds the slot awaiting the deposit, with the Pix code of the space', async () => {
    const booked = await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: laser,
      localStartsAt: `${nextWeekday()}T09:00`,
      paymentMethod: 'local',
      deposit: 'pix',
    })
    expect(booked.statusCode).toBe(201)
    const body = booked.json()
    expect(body.status).toBe('scheduled')
    expect(body.deposit).toMatchObject({ cents: 4500, status: 'awaiting' })
    expect(body.deposit.pix.code).toContain('pix@studio.com')
    expect(body.deposit.pix.code).toContain('540545.00')
    // No payment window: the hold lasts until the visit unless the space cancels it.
    expect(Date.parse(body.deposit.dueAt)).toBeGreaterThan(Date.now() + 3_600_000)
    // Canceling is allowed now; finishing the visit still waits for the deposit.
    const finish = await call(
      'dona-pix',
      'PUT',
      `/clinics/${clinic}/appointments/${body.id}/status`,
      { status: 'completed' },
    )
    expect(finish.statusCode).toBe(409)

    // Nobody else can take it while it is held.
    const clash = await call('bia-pix', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: brush,
      localStartsAt: `${nextWeekday()}T09:00`,
      paymentMethod: 'local',
    })
    expect(clash.statusCode).toBe(409)

    // "Já paguei" keeps it held; the team confirms and it becomes a Pix payment.
    expect(
      (await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments/${body.id}/deposit-paid`))
        .statusCode,
    ).toBe(200)
    const confirm = await call(
      'dona-pix',
      'POST',
      `/clinics/${clinic}/appointments/${body.id}/deposit/confirm`,
    )
    expect(confirm.statusCode).toBe(200)
    const [row] = await sql(
      `SELECT a.status, a.deposit_status, luminix.appointment_paid_cents(a.clinic_id, a.id) AS paid
         FROM luminix.appointments a WHERE a.clinic_id = $1 AND a.id = $2`,
      [clinic, body.id],
    )
    expect(row).toMatchObject({ status: 'confirmed', deposit_status: 'confirmed', paid: 4500 })
    // Confirming twice does not pay twice.
    await call('dona-pix', 'POST', `/clinics/${clinic}/appointments/${body.id}/deposit/confirm`)
    const [again] = await sql('SELECT luminix.appointment_paid_cents($1, $2) AS paid', [
      clinic,
      body.id,
    ])
    expect(again.paid).toBe(4500)
  })

  it.each(['awaiting', 'reported'])(
    'keeps a %s signal until the space confirms or cancels',
    async (state) => {
      const date = nextWeekday(state === 'awaiting' ? 3 : 4)
      const created = await call('bia-pix', 'POST', `/client/spaces/${slug}/appointments`, {
        serviceId: laser,
        localStartsAt: `${date}T10:00`,
        paymentMethod: 'local',
        deposit: 'pix',
      })
      expect(created.statusCode).toBe(201)
      const booked = created.json()
      if (state === 'reported') {
        const report = await call(
          'bia-pix',
          'POST',
          `/client/spaces/${slug}/appointments/${booked.id}/deposit-paid`,
        )
        expect(report.statusCode).toBe(200)
      }
      await db.exec('RESET ROLE')
      await sql(
        "UPDATE luminix.appointments SET deposit_due_at = now() - interval '1 minute' WHERE id = $1",
        [booked.id],
      )
      const [sweep] = await sql('SELECT luminix.expire_pix_deposit_holds(NULL) AS expired')
      expect(sweep.expired).toBe(0)
      await db.exec('SET ROLE luminix_api')
      if (state === 'reported') {
        const late = await call(
          'dona-pix',
          'POST',
          `/clinics/${clinic}/appointments/${booked.id}/deposit/confirm`,
        )
        expect(late.statusCode).toBe(200)
      }
      const mine = (await call('bia-pix', 'GET', `/client/spaces/${slug}/appointments`)).json()
      const kept = mine.appointments.find((item: { id: string }) => item.id === booked.id)
      expect(kept.status).not.toBe('canceled')
    },
  )

  it('services without deposit book as before', async () => {
    const booked = await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments`, {
      serviceId: brush,
      localStartsAt: `${nextWeekday(4)}T11:00`,
      paymentMethod: 'local',
    })
    expect(booked.statusCode).toBe(201)
    expect(booked.json()).toMatchObject({ status: 'confirmed', deposit: null })
  })
})

describe('devolução do sinal por Pix', () => {
  async function paidVisit(nth: number) {
    const booked = (
      await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments`, {
        serviceId: laser,
        localStartsAt: `${nextWeekday(nth)}T12:00`,
        paymentMethod: 'local',
        deposit: 'pix',
      })
    ).json()
    await call('ana-pix', 'POST', `/client/spaces/${slug}/appointments/${booked.id}/deposit-paid`)
    return String(booked.id)
  }
  const staff = (id: string, action: string) =>
    call('dona-pix', 'POST', `/clinics/${clinic}/appointments/${id}/deposit/${action}`)
  const row = async (id: string) =>
    (
      await sql(
        'SELECT status, deposit_status, deposit_return_cents FROM luminix.appointments WHERE id = $1',
        [id],
      )
    )[0]

  it('"não localizei" keeps the slot and the deposit can still be confirmed', async () => {
    const id = await paidVisit(8)
    expect((await staff(id, 'dispute')).statusCode).toBe(200)
    expect(await row(id)).toMatchObject({ status: 'scheduled', deposit_status: 'awaiting' })
    await db.exec('RESET ROLE')
    const [push] = await sql(
      "SELECT title FROM luminix.push_outbox WHERE audience = 'client' ORDER BY id DESC LIMIT 1",
    )
    await db.exec('SET ROLE luminix_api')
    expect(push).toMatchObject({ title: 'Sinal não confirmado' })
    expect((await staff(id, 'confirm')).statusCode).toBe(200)
    expect(await row(id)).toMatchObject({ deposit_status: 'confirmed' })
  })

  it('owes the deposit back when the space cancels, until marked returned', async () => {
    const id = await paidVisit(9)
    await staff(id, 'confirm')
    await db.exec('RESET ROLE')
    await sql(
      "UPDATE luminix.appointments SET status = 'canceled', cancellation_origin = 'clinic', canceled_at = now() WHERE id = $1",
      [id],
    )
    await db.exec('SET ROLE luminix_api')
    expect(await row(id)).toMatchObject({ deposit_return_cents: 4500 })
    expect((await staff(id, 'returned')).statusCode).toBe(200)
    await staff(id, 'returned')
    const [out] = await sql(
      "SELECT count(*)::integer AS n, sum(amount_cents)::integer AS total FROM luminix.finance_entries WHERE clinic_id = $1 AND kind = 'expense'",
      [clinic],
    )
    expect(out).toEqual({ n: 1, total: 4500 })
  })

  it('keeps it on a no-show when the rule says so, and returns it when it does not', async () => {
    const kept = await paidVisit(10)
    const back = await paidVisit(11)
    await staff(kept, 'confirm')
    await staff(back, 'confirm')
    await db.exec('RESET ROLE')
    await sql(
      'UPDATE luminix.booking_policies SET no_show_retention_percent = 100 WHERE clinic_id = $1',
      [clinic],
    )
    await sql("UPDATE luminix.appointments SET status = 'no_show' WHERE id = $1", [kept])
    await sql(
      'UPDATE luminix.booking_policies SET no_show_retention_percent = 0 WHERE clinic_id = $1',
      [clinic],
    )
    await sql("UPDATE luminix.appointments SET status = 'no_show' WHERE id = $1", [back])
    await db.exec('SET ROLE luminix_api')
    expect(await row(kept)).toMatchObject({ deposit_return_cents: null })
    expect(await row(back)).toMatchObject({ deposit_return_cents: 4500 })
  })
})

describe('chave Pix no onboarding', () => {
  it('copies the key of the completed draft into the rules', async () => {
    await db.exec('RESET ROLE')
    const [draftClinic] = await sql(`SELECT c.id FROM luminix.clinics c WHERE c.id = $1`, [clinic])
    expect(draftClinic).toBeTruthy()
    const [member] = await sql(
      'SELECT id FROM luminix.clinic_memberships WHERE clinic_id = $1 LIMIT 1',
      [clinic],
    )
    await sql(
      `INSERT INTO luminix.onboarding_drafts (clinic_id, created_by_membership_id, payload)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (clinic_id) DO UPDATE SET payload = excluded.payload, status = 'draft'`,
      [
        clinic,
        member.id,
        JSON.stringify({
          preferences: {
            acceptInApp: false,
            pix: { keyType: 'cpf', key: '52998224725', holderName: 'Dona', holdMinutes: 60 },
          },
        }),
      ],
    )
    await db.exec(`
      ALTER TABLE luminix.onboarding_drafts DISABLE TRIGGER USER;
      ALTER TABLE luminix.onboarding_drafts ENABLE TRIGGER persist_completed_pix;
    `)
    await sql("UPDATE luminix.onboarding_drafts SET status = 'completed' WHERE clinic_id = $1", [
      clinic,
    ])
    await db.exec('ALTER TABLE luminix.onboarding_drafts ENABLE TRIGGER USER')
    const [rules] = await sql(
      `SELECT pix_key, pix_key_type, pix_holder_name, deposit_hold_minutes
         FROM luminix.booking_policies WHERE clinic_id = $1`,
      [clinic],
    )
    expect(rules).toEqual({
      pix_key: '52998224725',
      pix_key_type: 'cpf',
      pix_holder_name: 'Dona',
      deposit_hold_minutes: 60,
    })
    await db.exec('SET ROLE luminix_api')
  })
})
