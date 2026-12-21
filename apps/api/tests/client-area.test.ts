import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

let db: PGlite
let connection: SqlConnection
let clinicA: string
let slugA: string
let slugB: string
let solo: string
let pair: string
let ana: string
let bia: string
const deletedSignIns: string[] = []
const outbox: { to: string; tag: string }[] = []

// Tiny valid JPEG data URL, enough for the record photo.
const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=='
const basic = { sex: 'female', birthDate: '1992-04-10', allergies: 'no', cosmeticAllergy: 'no' }
const anamnesis = { level: 1, answers: basic, photo, consent: true }
const health = {
  diagnosedDisease: 'no',
  medicalTreatment: 'no',
  continuousMedications: 'no',
  aestheticReaction: 'no',
  pregnant: 'no',
}

/** Next weekday (Mon–Fri) at least two days ahead, as YYYY-MM-DD in São Paulo. */
function nextWeekday() {
  const date = new Date(Date.now() + 2 * 86_400_000)
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

function makeApp() {
  return buildApp(
    {},
    {
      database: connection,
      mailer: { send: async (email) => void outbox.push(email) },
      staffDirectory: {
        ensureAccount: async () => ({ uid: 'unused', created: false }),
        signInLink: async () => null,
        describe: async (uids) =>
          new Map(
            uids.map((uid) => [
              uid,
              { lastSignInAt: null, disabled: false, email: 'login@example.com' },
            ]),
          ),
        passwordReset: async () => ({ code: 'codigo', name: 'Cliente' }),
      },
      tenantPool: { connect: async () => ({ ...connection, release: () => {} }) },
      verifyToken: async (token) => ({
        uid: token,
        auth_time: token.startsWith('stale') ? 0 : Date.now() / 1000,
      }),
      deleteSignInAccount: async (uid) => {
        deletedSignIns.push(uid)
      },
    },
  )
}

async function call(
  user: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: unknown,
) {
  const app = await makeApp()
  try {
    return await app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${user}` },
      ...(payload ? { payload: payload as object } : {}),
    })
  } finally {
    await app.close()
  }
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
  for (const label of ['a', 'b']) {
    const identity = (
      await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', [`owner-${label}`])
    ).rows[0].identity_id
    const clinic = (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        `Espaço ${label}`,
      ])
    ).rows[0]
    const id = String(clinic.clinic_id)
    // Activation gives the clinic its friendly address: read the slug after it.
    const activated = (
      await connection.query(
        "UPDATE luminix.clinics SET status = 'active' WHERE id = $1 RETURNING slug",
        [id],
      )
    ).rows[0]
    await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [id])
    await connection.query(
      `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone, public_enabled)
       VALUES ($1, 'Dona', 'dona@example.com', '+5511999999999', $2)`,
      [id, true],
    )
    for (let weekday = 1; weekday <= 5; weekday++)
      await connection.query(
        `INSERT INTO luminix.weekly_availability (clinic_id, weekday, is_available, periods)
         VALUES ($1, $2, true, '[{"start":"09:00","end":"12:00"}]')`,
        [id, weekday],
      )
    if (label === 'a') {
      clinicA = id
      slugA = String(activated.slug)
      solo = String(
        (
          await connection.query(
            `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
             VALUES ($1, 'Escova', 8000, 60, 'instant') RETURNING id`,
            [id],
          )
        ).rows[0].id,
      )
      pair = String(
        (
          await connection.query(
            `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
             VALUES ($1, 'Coloração', 20000, 120, 'request') RETURNING id`,
            [id],
          )
        ).rows[0].id,
      )
      ana = String(
        (
          await connection.query(
            "INSERT INTO luminix.professionals (clinic_id, display_name) VALUES ($1, 'Ana') RETURNING id",
            [id],
          )
        ).rows[0].id,
      )
      bia = String(
        (
          await connection.query(
            "INSERT INTO luminix.professionals (clinic_id, display_name) VALUES ($1, 'Bia') RETURNING id",
            [id],
          )
        ).rows[0].id,
      )
      // Escova: only Ana. Coloração: both.
      await connection.query(
        `INSERT INTO luminix.professional_services (clinic_id, professional_id, service_id)
         VALUES ($1, $2, $3), ($1, $2, $4), ($1, $5, $4)`,
        [id, ana, solo, pair, bia],
      )
    } else slugB = String(activated.slug)
  }
  await db.exec('SET ROLE luminix_api')
})

afterAll(async () => {
  await db.close()
})

describe('área do cliente', () => {
  it('cria perfil e ficha da conta, e só então vincula um espaço publicado', async () => {
    expect((await call('cliente-1', 'GET', '/client/me')).json()).toEqual({
      profile: null,
      spaces: [],
    })
    const early = await call('cliente-1', 'POST', '/client/spaces', {
      slug: slugA,
      shareAnamnesis: true,
    })
    expect(early.statusCode).toBe(400)
    expect(
      (
        await call('cliente-1', 'PUT', '/client/me', {
          name: 'Cliente Um',
          email: 'um@example.com',
          phone: '(11) 98888-7777',
        })
      ).statusCode,
    ).toBe(200)
    expect((await call('cliente-1', 'PUT', '/client/me/anamnesis', anamnesis)).statusCode).toBe(200)
    const joined = await call('cliente-1', 'POST', '/client/spaces', {
      slug: slugA,
      shareAnamnesis: true,
    })
    expect(joined.statusCode).toBe(201)
    await call('cliente-1', 'POST', '/client/spaces', { slug: slugA, shareAnamnesis: true })
    // One welcome, from the space, even when the join is repeated.
    await vi.waitFor(() => expect(outbox).toHaveLength(1))
    expect(outbox[0]).toMatchObject({ to: 'um@example.com', tag: 'client_welcome' })
    const me = (await call('cliente-1', 'GET', '/client/me')).json()
    expect(me.profile).toMatchObject({ name: 'Cliente Um', phone: '+5511988887777' })
    expect(me.profile.anamnesis).toMatchObject({ version: 2, level: 1, answers: basic })
    expect(me.spaces).toEqual([
      expect.objectContaining({ slug: slugA, shareAnamnesis: true, ownAnamnesis: null }),
    ])
  })

  it('cria a ficha local da clínica, de origem app, com o que a cliente permitiu', async () => {
    await db.exec('RESET ROLE')
    const row = (
      await connection.query(
        'SELECT display_name, contact_phone, source, sex, anamnesis_shared FROM luminix.clinic_clients WHERE clinic_id = $1',
        [clinicA],
      )
    ).rows[0]
    await db.exec('SET ROLE luminix_api')
    expect(row).toMatchObject({
      display_name: 'Cliente Um',
      contact_phone: '+5511988887777',
      source: 'client_app',
      sex: 'female',
      anamnesis_shared: true,
    })
  })

  it('leva ao espaço o que a cliente edita, sem desfazer o que a clínica mudou', async () => {
    const stored = async () => {
      await db.exec('RESET ROLE')
      const row = (
        await connection.query(
          'SELECT display_name, contact_phone, contact_email FROM luminix.clinic_clients WHERE clinic_id = $1',
          [clinicA],
        )
      ).rows[0]
      await db.exec('SET ROLE luminix_api')
      return row
    }
    const save = (name: string, email: string, phone: string) =>
      call('cliente-1', 'PUT', '/client/me', { name, email, phone })

    expect((await save('Cliente Editada', 'novo@example.com', '11977776666')).statusCode).toBe(200)
    expect(await stored()).toEqual({
      display_name: 'Cliente Editada',
      contact_phone: '+5511977776666',
      contact_email: 'novo@example.com',
    })

    // O nome corrigido pela clínica fica; o telefone, que ela não mexeu, acompanha.
    await db.exec('RESET ROLE')
    await connection.query(
      "UPDATE luminix.clinic_clients SET display_name = 'Nome da clínica' WHERE clinic_id = $1",
      [clinicA],
    )
    await db.exec('SET ROLE luminix_api')
    await save('Cliente Um', 'um@example.com', '(11) 98888-7777')
    expect(await stored()).toEqual({
      display_name: 'Nome da clínica',
      contact_phone: '+5511988887777',
      contact_email: 'um@example.com',
    })
    await db.exec('RESET ROLE')
    await connection.query(
      "UPDATE luminix.clinic_clients SET display_name = 'Cliente Um' WHERE clinic_id = $1",
      [clinicA],
    )
    await db.exec('SET ROLE luminix_api')
  })

  it('mantém a ficha compartilhada quando a clínica salva a sua versão', async () => {
    const client = (await call('owner-a', 'GET', `/clinics/${clinicA}/clients`)).json().clients[0]
    const saved = await call(
      'owner-a',
      'PUT',
      `/clinics/${clinicA}/clients/${client.id}/anamnesis`,
      {
        level: 1,
        consent: true,
        answers: { ...basic, birthDate: '1991-04-03' },
      },
    )
    expect(saved.statusCode).toBe(200)
    const detail = (await call('owner-a', 'GET', `/clinics/${clinicA}/clients/${client.id}`)).json()
    expect(detail.anamnesis.record.answers.birthDate).toBe('1991-04-03')
    const me = (await call('cliente-1', 'GET', '/client/me')).json()
    expect(me.profile.anamnesis.answers).toEqual(basic)
    expect(me.spaces[0].ownAnamnesis).toBeNull()
  })

  it('pede CPF ou documento só onde há depilação ou ficha completa', async () => {
    const save = (extra: object, answers: object = {}) =>
      call('cliente-1', 'PUT', `/client/spaces/${slugA}/anamnesis`, {
        level: 2,
        consent: true,
        photo,
        answers: { ...basic, ...health, ...answers },
        ...extra,
      })
    const young = await save({}, { birthDate: `${new Date().getFullYear() - 8}-01-01` })
    // The birth date on record stays: the client area cannot change it.
    expect(young.statusCode).toBe(200)
    const kept = (await call('cliente-1', 'GET', '/client/me')).json()
    expect(kept.profile.anamnesis.answers.birthDate).not.toContain(
      `${new Date().getFullYear() - 8}`,
    )
    expect(
      (await call('cliente-1', 'GET', `/client/me/identity?space=${slugA}`)).json(),
    ).toMatchObject({ sex: 'female', cpf: false })
    expect((await save({})).statusCode).toBe(200)

    const setCategory = async (category: string | null) => {
      await db.exec('RESET ROLE')
      await connection.query('UPDATE luminix.services SET category = $1 WHERE clinic_id = $2', [
        category,
        clinicA,
      ])
      await db.exec('SET ROLE luminix_api')
    }
    await setCategory('Depilação')
    onTestFinished(() => setCategory(null))
    const me = (await call('cliente-1', 'GET', '/client/me')).json()
    expect(me.spaces[0].identityRequired).toBe(true)
    expect((await save({})).statusCode).toBe(400)
    // The marker alone is not a document.
    expect((await save({}, { identityDocument: 'sent' })).statusCode).toBe(400)
    expect((await save({ document: photo }, { identityDocument: 'sent' })).statusCode).toBe(200)

    const client = (await call('owner-a', 'GET', `/clinics/${clinicA}/clients`)).json().clients[0]
    const url = `/clinics/${clinicA}/clients/${client.id}/identity-document`
    expect((await call('owner-a', 'GET', url)).json().document).toBe(photo)
    expect((await call('owner-b', 'GET', url)).statusCode).toBeGreaterThanOrEqual(400)
  })

  it('valida o CPF da ficha e leva para o cadastro do espaço', async () => {
    const body = (cpf: string) => ({
      level: 1,
      consent: true,
      photo: 'data:image/jpeg;base64,AA==',
      answers: { ...basic, cpf },
    })
    const wrong = await call('cliente-1', 'PUT', `/client/spaces/${slugA}/anamnesis`, body('1'))
    expect(wrong.statusCode).toBe(400)
    const saved = await call(
      'cliente-1',
      'PUT',
      `/client/spaces/${slugA}/anamnesis`,
      body('52998224725'),
    )
    expect(saved.statusCode).toBe(200)
    const client = (await call('owner-a', 'GET', `/clinics/${clinicA}/clients`)).json().clients[0]
    const detail = (await call('owner-a', 'GET', `/clinics/${clinicA}/clients/${client.id}`)).json()
    expect(detail.client.tax_id_masked).toBe('529.***.***-25')
  })

  it('recuperação de conta vai só para o e-mail de login, mostrado mascarado', async () => {
    const client = (await call('owner-a', 'GET', `/clinics/${clinicA}/clients`)).json().clients[0]
    const url = `/clinics/${clinicA}/clients/${client.id}/account-recovery`
    expect((await call('owner-a', 'GET', url)).json()).toEqual({ email: 'lo••••@example.com' })
    const before = outbox.length
    expect((await call('owner-a', 'POST', url, {})).statusCode).toBe(200)
    expect(outbox.slice(before)).toMatchObject([{ to: 'login@example.com' }])
    expect((await call('owner-b', 'POST', url, {})).statusCode).toBeGreaterThanOrEqual(400)
    expect(outbox).toHaveLength(before + 1)
  })

  it('recusa espaço não vinculado e espaço não publicado', async () => {
    const date = nextWeekday()
    const other = await call(
      'cliente-1',
      'GET',
      `/client/spaces/${slugB}/availability?serviceId=${solo}&date=${date}`,
    )
    expect(other.statusCode).toBe(404)
    await db.exec('RESET ROLE')
    await connection.query(
      'UPDATE luminix.clinic_profiles SET public_enabled = false WHERE clinic_id <> $1',
      [clinicA],
    )
    await db.exec('SET ROLE luminix_api')
    const hidden = await call('cliente-1', 'POST', '/client/spaces', {
      slug: slugB,
      shareAnamnesis: false,
    })
    expect(hidden.statusCode).toBe(400)
  })

  it('serviço de uma só profissional não pede escolha; com duas, pede', async () => {
    const date = nextWeekday()
    const single = (
      await call(
        'cliente-1',
        'GET',
        `/client/spaces/${slugA}/availability?serviceId=${solo}&date=${date}`,
      )
    ).json()
    expect(single.choose).toBe(false)
    expect(single.professionals.map((item: { name: string }) => item.name)).toEqual(['Ana'])
    expect(single.slots[ana]).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00'])
    const both = (
      await call(
        'cliente-1',
        'GET',
        `/client/spaces/${slugA}/availability?serviceId=${pair}&date=${date}`,
      )
    ).json()
    expect(both.choose).toBe(true)
    expect(both.professionals).toHaveLength(2)
    expect(both.slots[bia]).toEqual(['09:00', '09:30', '10:00'])
  })

  it('visitante do site vê dias e horários sem conta, só de espaço publicado', async () => {
    const date = nextWeekday()
    const app = await makeApp()
    try {
      const days = await app.inject({
        method: 'GET',
        url: `/client/public/${slugA}/open-days?serviceId=${solo}`,
      })
      expect(days.statusCode).toBe(200)
      expect((days.json() as { days: string[] }).days.length).toBeGreaterThan(0)
      const free = await app.inject({
        method: 'GET',
        url: `/client/public/${slugA}/availability?serviceId=${solo}&date=${date}`,
      })
      expect(free.statusCode).toBe(200)
      expect(free.json().slots[ana]).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00'])
      // slugB was unpublished above: invisible to visitors.
      const hidden = await app.inject({
        method: 'GET',
        url: `/client/public/${slugB}/open-days?serviceId=${solo}`,
      })
      expect(hidden.statusCode).toBe(404)
    } finally {
      await app.close()
    }
  })

  it('dias abertos: só dias úteis dentro da janela do espaço, e nada de outro espaço', async () => {
    const open = await call(
      'cliente-1',
      'GET',
      `/client/spaces/${slugA}/open-days?serviceId=${solo}`,
    )
    expect(open.statusCode).toBe(200)
    const body = open.json() as { today: string; lastDate: string; days: string[] }
    expect(body.days.length).toBeGreaterThan(0)
    for (const day of body.days) {
      const weekday = new Date(`${day}T12:00:00Z`).getUTCDay()
      expect(weekday).toBeGreaterThanOrEqual(1)
      expect(weekday).toBeLessThanOrEqual(5)
      expect(day >= body.today && day <= body.lastDate).toBe(true)
    }
    const other = await call(
      'cliente-1',
      'GET',
      `/client/spaces/${slugB}/open-days?serviceId=${solo}`,
    )
    expect(other.statusCode).toBe(404)
  })

  it('semana planejada: horário da profissional no dia, sempre dentro do espaço', async () => {
    const date = new Date(Date.parse(`${nextWeekday()}T12:00:00Z`) + 7 * 86_400_000)
      .toISOString()
      .slice(0, 10)
    const slots = async () =>
      (
        await call(
          'cliente-1',
          'GET',
          `/client/spaces/${slugA}/availability?serviceId=${solo}&date=${date}`,
        )
      ).json().slots[ana]
    const plan = (days: unknown[], user = 'owner-a', clinic = clinicA) =>
      call(user, 'PUT', `/clinics/${clinic}/schedule-plan`, { days })
    // Ana starts at 10:00 that day and asks for until 14:00; the space closes at 12:00.
    expect(
      (
        await plan([
          {
            date,
            professionalId: ana,
            isAvailable: true,
            periods: [{ start: '10:00', end: '14:00' }],
          },
        ])
      ).statusCode,
    ).toBe(200)
    expect(await slots()).toEqual(['10:00', '10:30', '11:00'])
    const agenda = (
      await call(
        'owner-a',
        'GET',
        `/clinics/${clinicA}/agenda?from=${date}T00:00:00.000Z&to=${date}T23:59:59.999Z`,
      )
    ).json()
    expect(agenda.professionalOverrides).toMatchObject([
      { professional_id: ana, local_date: date, is_available: true },
    ])
    // The space closes that day: nobody books, whatever the professional's own hours.
    await plan([{ date, professionalId: null, isAvailable: false, periods: [] }])
    expect(await slots()).toEqual([])
    // Back to the routine for both.
    await plan([
      { date, professionalId: null, useDefault: true },
      { date, professionalId: ana, useDefault: true },
    ])
    expect(await slots()).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00'])
    // Invalid entries and other clinics are refused.
    expect(
      (await plan([{ date, professionalId: ana, isAvailable: true, periods: [] }])).statusCode,
    ).toBe(400)
    expect(
      (
        await plan([
          { date, professionalId: ana, useDefault: true },
          { date, professionalId: ana, useDefault: true },
        ])
      ).statusCode,
    ).toBe(400)
    expect(
      (await plan([{ date, professionalId: ana, isAvailable: false, periods: [] }], 'owner-b'))
        .statusCode,
    ).toBe(403)
  })

  it('agenda na clínica, bloqueia o mesmo horário e lista só os da própria cliente', async () => {
    const date = nextWeekday()
    const booked = await call('cliente-1', 'POST', `/client/spaces/${slugA}/appointments`, {
      serviceId: solo,
      localStartsAt: `${date}T09:00`,
      paymentMethod: 'local',
    })
    expect(booked.statusCode).toBe(201)
    expect(booked.json().status).toBe('confirmed')

    // Another client sees the slot gone and cannot take it.
    await call('cliente-2', 'PUT', '/client/me', {
      name: 'Cliente Dois',
      email: 'dois@example.com',
    })
    await call('cliente-2', 'PUT', '/client/me/anamnesis', anamnesis)
    // Without a record the space cannot take bookings: this client shares the account record.
    await call('cliente-2', 'POST', '/client/spaces', { slug: slugA, shareAnamnesis: true })
    const after = (
      await call(
        'cliente-2',
        'GET',
        `/client/spaces/${slugA}/availability?serviceId=${solo}&date=${date}`,
      )
    ).json()
    expect(after.slots[ana]).not.toContain('09:00')
    expect(after.slots[ana]).not.toContain('09:30')
    const clash = await call('cliente-2', 'POST', `/client/spaces/${slugA}/appointments`, {
      serviceId: solo,
      localStartsAt: `${date}T09:30`,
      paymentMethod: 'local',
    })
    expect(clash.statusCode).toBe(409)
    // Coloração has Bia free at 09:00: "no preference" lands on her.
    const anyone = await call('cliente-2', 'POST', `/client/spaces/${slugA}/appointments`, {
      serviceId: pair,
      localStartsAt: `${date}T09:00`,
      paymentMethod: 'local',
    })
    expect(anyone.statusCode).toBe(201)
    expect(anyone.json().status).toBe('scheduled')

    const mine = (await call('cliente-1', 'GET', `/client/spaces/${slugA}/appointments`)).json()
    expect(mine.appointments).toHaveLength(1)
    expect(mine.appointments[0]).toMatchObject({
      status: 'confirmed',
      source: 'client',
      paymentMethod: 'local',
      priceCents: 8000,
      professional: { name: 'Ana' },
    })
    const theirs = (await call('cliente-2', 'GET', `/client/spaces/${slugA}/appointments`)).json()
    expect(theirs.appointments[0].professional.name).toBe('Bia')

    // The clinic agenda (manager view) holds both bookings.
    await db.exec('RESET ROLE')
    const agenda = (
      await connection.query(
        "SELECT count(*)::int AS total FROM luminix.appointments WHERE clinic_id = $1 AND booking_source = 'client'",
        [clinicA],
      )
    ).rows[0]
    await db.exec('SET ROLE luminix_api')
    expect(agenda.total).toBe(2)
  })

  it('a cliente usa o próprio voucher ao agendar e o recebe de volta se cancelar', async () => {
    const date = new Date(Date.parse(nextWeekday()) + 28 * 86400000).toISOString().slice(0, 10)
    const user = 'cliente-resgate'
    const path = `/client/spaces/${slugA}/appointments`
    await call(user, 'PUT', '/client/me', { name: 'Cliente Resgate', phone: '11955552222' })
    await call(user, 'PUT', '/client/me/anamnesis', {
      ...anamnesis,
      answers: { ...basic, ...health, cpf: '52998224725' },
    })
    await call(user, 'POST', '/client/spaces', { slug: slugA, shareAnamnesis: true })
    const clients = (await call('owner-a', 'GET', `/clinics/${clinicA}/clients`)).json().clients
    const clientId = clients.find(
      (item: { display_name: string }) => item.display_name === 'Cliente Resgate',
    ).id
    const voucherId = randomUUID()
    const issued = await call(
      'owner-a',
      'POST',
      `/clinics/${clinicA}/clients/${clientId}/vouchers`,
      {
        id: voucherId,
        type: 'fixed',
        value: 3000,
        expiresOn: date,
      },
    )
    expect(issued.statusCode, issued.body).toBe(201)
    const space = async () => (await call(user, 'GET', path)).json()
    expect((await space()).vouchers).toEqual([
      expect.objectContaining({ id: voucherId, type: 'fixed', value: 3000 }),
    ])
    const book = { serviceId: solo, localStartsAt: `${date}T09:00`, paymentMethod: 'local' }
    // Another client cannot use it, and nothing is booked.
    const stranger = await call('cliente-2', 'POST', path, { ...book, voucherId })
    expect(stranger.statusCode).not.toBe(201)
    const booked = await call(user, 'POST', path, { ...book, voucherId })
    expect(booked.statusCode, booked.body).toBe(201)
    const used = await space()
    expect(used.vouchers).toEqual([])
    expect(
      used.appointments.find((entry: { id: string }) => entry.id === booked.json().id).priceCents,
    ).toBe(5000)
    const again = await call(user, 'POST', path, {
      ...book,
      localStartsAt: `${date}T10:00`,
      voucherId,
    })
    expect(again.statusCode, again.body).toBe(409)
    const canceled = await call(user, 'POST', `${path}/${booked.json().id}/cancel`, {})
    expect(canceled.statusCode, canceled.body).toBe(200)
    expect((await space()).vouchers).toHaveLength(1)
  })

  it('remarca e cancela só o que é seu', async () => {
    const date = nextWeekday()
    const mine = (await call('cliente-1', 'GET', `/client/spaces/${slugA}/appointments`)).json()
    const id = mine.appointments[0].id
    const stolen = await call(
      'cliente-2',
      'POST',
      `/client/spaces/${slugA}/appointments/${id}/cancel`,
    )
    expect(stolen.statusCode).toBe(400)
    const moved = await call(
      'cliente-1',
      'POST',
      `/client/spaces/${slugA}/appointments/${id}/reschedule`,
      { localStartsAt: `${date}T11:00` },
    )
    expect(moved.statusCode).toBe(200)
    const canceled = await call(
      'cliente-1',
      'POST',
      `/client/spaces/${slugA}/appointments/${id}/cancel`,
    )
    expect(canceled.statusCode).toBe(200)
    const list = (await call('cliente-1', 'GET', `/client/spaces/${slugA}/appointments`)).json()
    expect(list.appointments[0]).toMatchObject({ status: 'canceled' })
    expect(list.appointments[0].previousStartsAt).toBeTruthy()
  })

  it('só oferece, agenda e remarca o serviço especial em dias de locação', async () => {
    const date = nextWeekday()
    const availableDate = new Date(Date.parse(date + 'T12:00:00Z') + 14 * 86400000)
      .toISOString()
      .slice(0, 10)
    await db.exec('RESET ROLE')
    const service = (
      await connection.query(
        `INSERT INTO luminix.services
      (clinic_id,name,price_cents,duration_minutes,booking_mode)
      VALUES($1,'Escova com vaporizador',10000,30,'manual_release') RETURNING id`,
        [clinicA],
      )
    ).rows[0].id
    await db.exec('SET ROLE luminix_api')
    const equipment = (
      await call('owner-a', 'POST', `/clinics/${clinicA}/catalog/equipment`, {
        name: 'Laser de locação',
        serviceIds: [service],
      })
    ).json().id
    expect(
      (
        await call(
          'owner-a',
          'POST',
          `/clinics/${clinicA}/catalog/equipment/${equipment}/rentals`,
          {
            startsOn: availableDate,
            endsOn: availableDate,
            durationHours: 4,
            startMinute: 10 * 60 + 15,
          },
        )
      ).statusCode,
    ).toBe(201)
    const publication = await call('cliente-1', 'GET', `/public/clinics/${slugA}`)
    expect(
      publication.json().clinic.services.find((item: { id: string }) => item.id === service)
        .rentalDates,
    ).toEqual([availableDate])
    const base = `/client/spaces/${slugA}`
    const slots = async (day: string) =>
      (
        await call('cliente-1', 'GET', base + `/availability?serviceId=${service}&date=${day}`)
      ).json().slots
    expect(Object.values(await slots(date)).flat()).toHaveLength(0)
    const offered = Object.values(await slots(availableDate)).flat()
    expect(offered).toContain('10:15')
    expect(offered).not.toContain('09:00')
    expect(offered).not.toContain('11:45') // 30 minutes would cross the noon closing.

    const book = (day: string) =>
      call('cliente-1', 'POST', base + '/appointments', {
        serviceId: service,
        localStartsAt: day + 'T10:15',
        paymentMethod: 'local',
      })
    expect((await book(date)).statusCode).toBe(409)
    const booked = await book(availableDate)
    expect(booked.statusCode, booked.body).toBe(201)
    expect(
      (
        await call('cliente-1', 'POST', base + `/appointments/${booked.json().id}/reschedule`, {
          localStartsAt: date + 'T09:00',
        })
      ).statusCode,
    ).toBe(409)
  })

  it('ficha própria do espaço deixa de usar a ficha da conta', async () => {
    const saved = await call('cliente-2', 'PUT', `/client/spaces/${slugA}/anamnesis`, {
      ...anamnesis,
      level: 2,
      answers: { ...basic, ...health, sex: 'male' },
    })
    expect(saved.statusCode).toBe(200)
    const me = (await call('cliente-2', 'GET', '/client/me')).json()
    expect(me.spaces[0]).toMatchObject({ shareAnamnesis: false })
    // Her own record for this space, with the sex already known (not the one sent now).
    expect(me.spaces[0].ownAnamnesis).toMatchObject({ level: 2, answers: { sex: 'female' } })
    expect(me.profile.anamnesis).toMatchObject({ answers: { sex: 'female' } })
  })

  it('remover o espaço tira da lista sem apagar a ficha da clínica', async () => {
    expect((await call('cliente-1', 'DELETE', `/client/spaces/${slugA}`)).statusCode).toBe(200)
    expect((await call('cliente-1', 'GET', '/client/me')).json().spaces).toEqual([])
    const blocked = await call('cliente-1', 'GET', `/client/spaces/${slugA}/appointments`)
    expect(blocked.statusCode).toBe(404)
    await db.exec('RESET ROLE')
    const kept = (
      await connection.query(
        "SELECT count(*)::int AS total FROM luminix.clinic_clients WHERE clinic_id = $1 AND display_name = 'Cliente Um'",
        [clinicA],
      )
    ).rows[0]
    await db.exec('SET ROLE luminix_api')
    expect(kept.total).toBe(1)
    expect(slugB).toBeTruthy()
  })

  it('recusa ficha sem as respostas obrigatórias do nível', async () => {
    const short = await call('cliente-3', 'PUT', '/client/me', {
      name: 'Três',
      email: 'tres@example.com',
    })
    expect(short.statusCode).toBe(200)
    const missing = await call('cliente-3', 'PUT', '/client/me/anamnesis', {
      ...anamnesis,
      level: 2,
    })
    expect(missing.statusCode).toBe(400)
    const strange = await call('cliente-3', 'PUT', '/client/me/anamnesis', {
      ...anamnesis,
      answers: { ...basic, 'bad key': 'x' },
    })
    expect(strange.statusCode).toBe(400)
  })

  it('espaço de estética exige ficha completa e ficha vencida bloqueia o agendamento', async () => {
    await db.exec('RESET ROLE')
    await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinicA])
    const facial = String(
      (
        await connection.query(
          `INSERT INTO luminix.services (clinic_id, name, category, price_cents, duration_minutes)
           VALUES ($1, 'Limpeza de pele', 'Estética facial', 15000, 60) RETURNING id`,
          [clinicA],
        )
      ).rows[0].id,
    )
    await db.exec('SET ROLE luminix_api')
    const me = (await call('cliente-2', 'GET', '/client/me')).json()
    expect(me.spaces[0].requiredLevel).toBe(3)
    const date = nextWeekday()
    const refused = await call('cliente-2', 'POST', `/client/spaces/${slugA}/appointments`, {
      serviceId: facial,
      localStartsAt: `${date}T11:00`,
      paymentMethod: 'local',
    })
    expect(refused.json()).toEqual({ error: 'Record required' })
    const full = {
      ...basic,
      ...health,
      sex: 'male',
      physicalLimitation: 'no',
      smoking: 'never',
      alcohol: 'socially',
      physicalActivity: 'yes',
      activityPerWeek: 3,
      waterIntake: 'medium',
      skinType: 'oily',
      previousAesthetic: 'no',
      cpf: '52998224725',
      goals: ['acne'],
    }
    expect(
      (
        await call('cliente-2', 'PUT', `/client/spaces/${slugA}/anamnesis`, {
          ...anamnesis,
          level: 3,
          answers: full,
        })
      ).statusCode,
    ).toBe(200)
    // A year-old record must be confirmed again before booking.
    await db.exec('RESET ROLE')
    await connection.query(
      `UPDATE luminix.clinic_clients
          SET client_anamnesis = jsonb_set(client_anamnesis, '{answeredAt}', to_jsonb((now() - interval '400 days')::text))
        WHERE clinic_id = $1 AND client_anamnesis IS NOT NULL`,
      [clinicA],
    )
    await db.exec('SET ROLE luminix_api')
    const expired = await call('cliente-2', 'POST', `/client/spaces/${slugA}/appointments`, {
      serviceId: facial,
      localStartsAt: `${date}T11:00`,
      paymentMethod: 'local',
    })
    expect(expired.json()).toEqual({ error: 'Record expired' })
  })

  it('só aceita Pix ou cartão com pagamento no app e conta Stripe pronta', async () => {
    const date = nextWeekday()
    await call('cliente-4', 'PUT', '/client/me', { name: 'Quatro', email: 'quatro@example.com' })
    await call('cliente-4', 'PUT', '/client/me/anamnesis', {
      ...anamnesis,
      level: 3,
      answers: {
        ...basic,
        ...health,
        physicalLimitation: 'no',
        smoking: 'never',
        alcohol: 'never',
        physicalActivity: 'no',
        waterIntake: 'high',
        skinType: 'dry',
        cpf: '11144477735',
        previousAesthetic: 'no',
      },
    })
    await call('cliente-4', 'POST', '/client/spaces', { slug: slugA, shareAnamnesis: true })
    const availability = (
      await call(
        'cliente-4',
        'GET',
        `/client/spaces/${slugA}/availability?serviceId=${solo}&date=${date}`,
      )
    ).json()
    expect(availability.inAppPayments).toBe(false)
    const pix = await call('cliente-4', 'POST', `/client/spaces/${slugA}/appointments`, {
      serviceId: solo,
      localStartsAt: `${date}T10:00`,
      paymentMethod: 'pix',
    })
    expect(pix.json()).toEqual({ error: 'Payment unavailable' })
    await db.exec('RESET ROLE')
    await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinicA])
    await connection.query(
      `INSERT INTO luminix.payment_preferences (clinic_id, accept_in_app) VALUES ($1, true)
       ON CONFLICT (clinic_id) DO UPDATE SET accept_in_app = true`,
      [clinicA],
    )
    await db.exec('SET ROLE luminix_api')
    const paid = await call('cliente-4', 'POST', `/client/spaces/${slugA}/appointments`, {
      serviceId: solo,
      localStartsAt: `${date}T10:00`,
      paymentMethod: 'pix',
    })
    // Pix/card in the app is a real Stripe charge now (ADR-040): without a Stripe Connect
    // account and provider nothing is held. The paid flow is in online-payments.test.ts.
    expect(paid.statusCode).toBe(503)
    expect(paid.json()).toEqual({ error: 'Payment unavailable' })
  })

  it('publica voucher apenas na conta vinculada e registra um único resgate', async () => {
    const date = new Date(Date.parse(nextWeekday()) + 21 * 86400000).toISOString().slice(0, 10)
    const base = `/clinics/${clinicA}`
    const recipient = 'cliente-voucher'
    expect(
      (
        await call(recipient, 'PUT', '/client/me', {
          name: 'Cliente Voucher',
          email: 'voucher@example.com',
        })
      ).statusCode,
    ).toBe(200)
    expect(
      (await call(recipient, 'POST', '/client/spaces', { slug: slugA, shareAnamnesis: false }))
        .statusCode,
    ).toBe(201)
    const clients = (await call('owner-a', 'GET', `${base}/clients`)).json().clients
    const clientId = clients.find(
      (client: { display_name: string }) => client.display_name === 'Cliente Voucher',
    ).id
    const other = await call('owner-a', 'POST', `${base}/clients`, { name: 'Outra cliente' })
    expect(other.statusCode).toBe(201)
    const otherId = other.json().client.id
    const voucherId = randomUUID()
    const voucher = { id: voucherId, type: 'percent', value: 25, expiresOn: date }
    const endpoint = `${base}/clients/${clientId}/vouchers`
    expect((await call('owner-b', 'POST', endpoint, voucher)).statusCode).toBe(403)
    expect((await call('owner-a', 'POST', endpoint, { ...voucher, value: 101 })).statusCode).toBe(
      400,
    )
    expect(
      (await call('owner-a', 'POST', endpoint, { ...voucher, expiresOn: '2000-01-01' })).statusCode,
    ).toBe(400)
    const issued = await call('owner-a', 'POST', endpoint, voucher)
    expect(issued.statusCode, issued.body).toBe(201)
    expect(issued.json().destination).toBe('app')
    expect((await call('owner-a', 'POST', endpoint, voucher)).statusCode).toBe(201)
    const customerPath = `/client/spaces/${slugA}/appointments`
    const inbox = () => call(recipient, 'GET', customerPath)
    expect((await call('cliente-2', 'GET', customerPath)).json().voucherNotices).toEqual([])
    expect((await inbox()).json().voucherNotices).toEqual([
      expect.objectContaining({ id: `voucher-${voucherId}` }),
    ])
    const book = {
      clientId,
      serviceId: solo,
      localStartsAt: `${date}T14:00`,
      confirmedWarnings: ['outside_availability'],
      voucherId,
    }
    expect(
      (await call('owner-a', 'POST', `${base}/appointments`, { ...book, clientId: otherId }))
        .statusCode,
    ).toBe(409)
    // Past its date, the voucher no longer pays a visit.
    const shortLived = randomUUID()
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    expect(
      (await call('owner-a', 'POST', endpoint, { ...voucher, id: shortLived, expiresOn: today }))
        .statusCode,
    ).toBe(201)
    expect(
      (
        await call('owner-a', 'POST', `${base}/appointments`, {
          ...book,
          voucherId: shortLived,
        })
      ).statusCode,
    ).toBe(409)
    await db.exec('RESET ROLE')
    await db.query('DELETE FROM luminix.client_vouchers WHERE id = $1', [shortLived])
    await db.exec('SET ROLE luminix_api')
    // A service for women is never booked for a man, not even by the team.
    await db.exec('RESET ROLE')
    await db.query("UPDATE luminix.clinic_clients SET sex = 'male' WHERE id = $1", [clientId])
    await db.query("UPDATE luminix.services SET audience = 'women' WHERE id = $1", [solo])
    await db.exec('SET ROLE luminix_api')
    const refused = await call('owner-a', 'POST', `${base}/appointments`, book)
    expect(refused.statusCode, refused.body).toBe(409)
    expect(refused.json().error).toBe('Service audience mismatch')
    expect((await inbox()).json().blockedServiceIds).toContain(solo)
    await db.exec('RESET ROLE')
    await db.query("UPDATE luminix.services SET audience = 'all' WHERE id = $1", [solo])
    await db.query("UPDATE luminix.clinic_clients SET sex = 'female' WHERE id = $1", [clientId])
    await db.exec('SET ROLE luminix_api')
    const created = await call('owner-a', 'POST', `${base}/appointments`, book)
    expect(created.statusCode, created.body).toBe(201)
    expect(
      (
        await call('owner-a', 'POST', `${base}/appointments`, {
          ...book,
          localStartsAt: `${date}T15:00`,
        })
      ).statusCode,
    ).toBe(409)
    const result = (await inbox()).json()
    expect(
      result.appointments.find(
        (entry: { id: string }) => entry.id === created.json().appointment.id,
      ).priceCents,
    ).toBe(6000)
    expect(result.voucherNotices).toEqual([])
    expect((await call('owner-a', 'GET', endpoint)).json().vouchers).toEqual([
      expect.objectContaining({ status: 'used' }),
    ])
  })

  it('aplica as regras de anamnese do espaço: etapas, pedido da equipe e "como descobriu"', async () => {
    await call('cliente-5', 'PUT', '/client/me', { name: 'Cinco', phone: '11955554444' })
    await call('cliente-5', 'PUT', '/client/me/anamnesis', anamnesis)
    await call('cliente-5', 'POST', '/client/spaces', { slug: slugA, shareAnamnesis: true })
    const space = async () =>
      (await call('cliente-5', 'GET', '/client/me'))
        .json()
        .spaces.find((item: { slug: string }) => item.slug === slugA)
    expect(await space()).toMatchObject({
      hidden: [],
      validityMonths: 6,
      requestedAt: null,
      discoveryPending: true,
    })
    const discovery = (source: string) =>
      call('cliente-5', 'POST', `/client/spaces/${slugA}/discovery`, { source })
    expect((await discovery('orkut')).statusCode).toBe(400)
    expect((await discovery('google')).statusCode).toBe(200)
    expect((await space()).discoveryPending).toBe(false)

    const owner = (url: string, method: 'GET' | 'PUT' | 'POST', payload?: unknown) =>
      call('owner-a', method, `/clinics/${clinicA}/${url}`, payload)
    const base = { level: 3, extra: [], validityMonths: 3, askDiscovery: true }
    expect(
      (await owner('settings/anamnesis', 'PUT', { ...base, hidden: ['photo'] })).statusCode,
    ).toBe(400)
    expect(
      (await owner('settings/anamnesis', 'PUT', { ...base, hidden: ['habits', 'goals'] }))
        .statusCode,
    ).toBe(200)
    expect((await owner('settings/anamnesis', 'GET')).json()).toMatchObject({
      hidden: ['habits', 'goals'],
      validityMonths: 3,
    })
    // Full record without the hidden step is accepted for this space.
    const full = {
      ...basic,
      ...health,
      physicalLimitation: 'no',
      physicalActivity: 'no',
      waterIntake: 'medium',
      skinType: 'dry',
      previousAesthetic: 'no',
      cpf: '52998224725',
    }
    const body = { level: 3, answers: full, photo, consent: true }
    expect((await call('cliente-5', 'PUT', '/client/me/anamnesis', body)).statusCode).toBe(400)
    expect(
      (await call('cliente-5', 'PUT', '/client/me/anamnesis', { ...body, space: slugA }))
        .statusCode,
    ).toBe(200)

    const client = (await owner('clients', 'GET'))
      .json()
      .clients.find((item: { display_name: string }) => item.display_name === 'Cinco')
    expect((await owner(`clients/${client.id}/anamnesis-request`, 'POST')).statusCode).toBe(200)
    expect((await space()).requestedAt).toBeTruthy()
    expect((await owner(`clients/${client.id}`, 'GET')).json().anamnesis).toMatchObject({
      discoverySource: 'google',
      hasAccount: true,
      validityMonths: 3,
    })
    await owner('settings/anamnesis', 'PUT', { level: null, extra: [] })
  })

  it('responde CORS só para as origens da área do cliente', async () => {
    const app = await makeApp()
    try {
      const allowed = await app.inject({
        method: 'OPTIONS',
        url: '/client/me',
        headers: { origin: 'https://luminix.beauty', 'access-control-request-method': 'GET' },
      })
      expect(allowed.statusCode).toBe(204)
      expect(allowed.headers['access-control-allow-origin']).toBe('https://luminix.beauty')
      const denied = await app.inject({
        method: 'OPTIONS',
        url: '/client/me',
        headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' },
      })
      expect(denied.headers['access-control-allow-origin']).toBeUndefined()
    } finally {
      await app.close()
    }
  })

  it('agenda em domicílio: só nos dias liberados, com endereço e taxa no valor', async () => {
    // No calls to Google from the tests.
    const mapsKey = process.env.GOOGLE_MAPS_API_KEY
    delete process.env.GOOGLE_MAPS_API_KEY
    onTestFinished(() => {
      if (mapsKey) process.env.GOOGLE_MAPS_API_KEY = mapsKey
    })
    const start = new Date(Date.parse(`${nextWeekday()}T12:00:00Z`) + 21 * 86_400_000)
    const date = start.toISOString().slice(0, 10)
    const weekday = start.getUTCDay()
    const body = {
      serviceId: solo,
      localStartsAt: `${date}T10:00`,
      paymentMethod: 'local',
      homeAddress: 'Rua das Flores, 120, Centro',
      homeLat: -23.5614,
      homeLng: -46.6559,
    }
    const book = () => call('cliente-4', 'POST', `/client/spaces/${slugA}/appointments`, body)
    // Not offered until the space turns it on and marks the service.
    expect((await book()).statusCode).toBe(409)
    expect(
      (
        await call('owner-a', 'PUT', `/clinics/${clinicA}/home-service`, {
          enabled: true,
          feeCents: 2500,
          days: [weekday],
        })
      ).statusCode,
    ).toBe(200)
    await db.exec('RESET ROLE')
    await connection.query('UPDATE luminix.services SET home_available = true WHERE id = $1', [
      solo,
    ])
    await db.exec('SET ROLE luminix_api')
    const homeOffer = async () => {
      await db.exec('RESET ROLE')
      const clinic = (
        await connection.query('SELECT luminix.public_clinic_projection($1, true) AS clinic', [
          clinicA,
        ])
      ).rows[0].clinic as { homeService: unknown }
      await db.exec('SET ROLE luminix_api')
      return clinic.homeService
    }
    // A team of several: only who goes to the client's home takes it (0096).
    const team = Number(
      (
        await connection.query(
          `SELECT count(*) AS n FROM luminix.professionals
            WHERE clinic_id = $1 AND status = 'active' AND attends`,
          [clinicA],
        )
      ).rows[0].n,
    )
    if (team > 1) {
      const nobody = (
        await call(
          'cliente-4',
          'GET',
          `/client/spaces/${slugA}/availability?serviceId=${solo}&date=${date}&home=1`,
        )
      ).json()
      expect(nobody.slots[ana]).toBeUndefined()
      expect((await book()).statusCode).toBe(409)
      // Nobody goes: the client is not even offered "Na minha casa", and the panel warns (0098).
      expect(await homeOffer()).toBeNull()
      const warned = (await call('owner-a', 'GET', `/clinics/${clinicA}/notices`)).json()
      expect(warned.notices.map((item: { id: string }) => item.id)).toContain('home-no-team')
    }
    await db.exec('RESET ROLE')
    await connection.query('UPDATE luminix.professionals SET home_visits = true WHERE id = $1', [
      ana,
    ])
    await db.exec('SET ROLE luminix_api')
    expect(await homeOffer()).toEqual({
      feeCents: 2500,
      days: [weekday],
      serviceIds: [solo],
      homeOnly: false,
    })
    // No studio (0186): a visit "no espaço" is refused and the page says so.
    await db.exec('RESET ROLE')
    await connection.query(
      'UPDATE luminix.clinic_profiles SET home_only = true WHERE clinic_id = $1',
      [clinicA],
    )
    await db.exec('SET ROLE luminix_api')
    expect(await homeOffer()).toMatchObject({ homeOnly: true })
    const atStudio = {
      serviceId: body.serviceId,
      localStartsAt: body.localStartsAt,
      paymentMethod: 'local',
    }
    const refused = await call(
      'cliente-4',
      'POST',
      `/client/spaces/${slugA}/appointments`,
      atStudio,
    )
    expect(refused.statusCode).toBe(409)
    expect(refused.json().error).toBe('Home only')
    await db.exec('RESET ROLE')
    await connection.query(
      'UPDATE luminix.clinic_profiles SET home_only = false WHERE clinic_id = $1',
      [clinicA],
    )
    await db.exec('SET ROLE luminix_api')
    // Another weekday has no home times.
    const other = new Date(start.getTime() + 7 * 86_400_000 + (weekday === 5 ? -1 : 1) * 86_400_000)
      .toISOString()
      .slice(0, 10)
    const closed = (
      await call(
        'cliente-4',
        'GET',
        `/client/spaces/${slugA}/availability?serviceId=${solo}&date=${other}&home=1`,
      )
    ).json()
    expect(closed.slots[ana]).toEqual([])
    // Nothing is charged before the space approves (0099).
    expect(
      (
        await call('cliente-4', 'POST', `/client/spaces/${slugA}/appointments`, {
          ...body,
          paymentMethod: 'pix',
          payAmount: 'full',
        })
      ).json().error,
    ).toBe('Pay after approval')
    const offer = (
      await call(
        'cliente-4',
        'GET',
        `/client/spaces/${slugA}/availability?serviceId=${solo}&date=${date}&home=1`,
      )
    ).json()
    expect(offer).toMatchObject({ inAppPayments: false, deposit: null, bookingMode: 'request' })
    const booked = await book()
    expect(booked.statusCode).toBe(201)
    // At home it always waits for the space to approve (0096).
    expect(booked.json().status).toBe('scheduled')
    const mine = (await call('cliente-4', 'GET', `/client/spaces/${slugA}/appointments`)).json()
    const visit = mine.appointments.find((item: { id: string }) => item.id === booked.json().id)
    expect(visit).toMatchObject({
      atHome: true,
      homeAddress: body.homeAddress,
      homeFeeCents: 2500,
      priceCents: 10500,
      priceType: 'fixed',
    })
    // The panel: home fields on the day list, the map point and the approval notice (0098).
    const home = await call('owner-a', 'GET', `/clinics/${clinicA}/appointments/${visit.id}/home`)
    expect(home.statusCode).toBe(200)
    expect(home.json()).toMatchObject({
      address: body.homeAddress,
      point: { lat: -23.5614, lng: -46.6559 },
    })
    const pending = (await call('owner-a', 'GET', `/clinics/${clinicA}/notices`)).json()
    expect(
      pending.notices.some((item: { id: string }) => item.id.startsWith('home-approvals-')),
    ).toBe(true)
    // Without Google Maps configured the address search says so instead of failing.
    const search = await call(
      'cliente-4',
      'GET',
      '/client/address-search?q=Rua%20das%20Flores%20120',
    )
    expect(search.statusCode).toBe(503)
    // Moving it keeps it on the days the space goes out.
    const moved = await call(
      'cliente-4',
      'POST',
      `/client/spaces/${slugA}/appointments/${visit.id}/reschedule`,
      { localStartsAt: `${other}T10:00` },
    )
    expect(moved.statusCode).toBe(409)
    // The space approves: the client gets a push (0097).
    const outbox = async () => {
      await db.exec('RESET ROLE')
      const rows = (
        await connection.query(
          `SELECT title, body FROM luminix.push_outbox
            WHERE audience = 'client' AND clinic_id = $1 ORDER BY id`,
          [clinicA],
        )
      ).rows as { title: string; body: string }[]
      await db.exec('SET ROLE luminix_api')
      return rows
    }
    const status = `/clinics/${clinicA}/appointments/${visit.id}/status`
    expect((await call('owner-a', 'PUT', status, { status: 'confirmed' })).statusCode).toBe(200)
    expect((await outbox()).map((row) => row.title)).toContain('🏠 Atendimento em casa aprovado')
    // The space suggests another time; nothing changes until the client answers (0099).
    const propose = (confirmedWarnings: string[] = []) =>
      call('owner-a', 'PUT', `/clinics/${clinicA}/appointments/${visit.id}/home-proposal`, {
        localStartsAt: `${date}T11:00`,
        confirmedWarnings,
      })
    let proposed = await propose()
    if (proposed.statusCode === 409)
      proposed = await propose(
        (proposed.json().warnings as { code: string }[]).map((warning) => warning.code),
      )
    expect(proposed.statusCode).toBe(200)
    const answer = (accept: boolean) =>
      call('cliente-4', 'POST', `/client/spaces/${slugA}/appointments/${visit.id}/home-proposal`, {
        accept,
      })
    const listed = async () =>
      (await call('cliente-4', 'GET', `/client/spaces/${slugA}/appointments`))
        .json()
        .appointments.find((item: { id: string }) => item.id === visit.id)
    expect(await listed()).toMatchObject({
      proposedStart: { date, clock: '11:00' },
      start: { date, clock: '10:00' },
      status: 'confirmed',
    })
    expect((await outbox()).map((row) => row.title)).toContain('O espaço sugeriu outro horário 🏠')
    // Declined: stays as it was.
    expect((await answer(false)).statusCode).toBe(200)
    expect(await listed()).toMatchObject({ proposedStart: null, start: { date, clock: '10:00' } })
    expect((await answer(true)).statusCode).toBe(409)
    // Suggested again and accepted: the new time, approved.
    proposed = await propose()
    if (proposed.statusCode === 409)
      proposed = await propose(
        (proposed.json().warnings as { code: string }[]).map((warning) => warning.code),
      )
    expect((await answer(true)).statusCode).toBe(200)
    expect(await listed()).toMatchObject({
      proposedStart: null,
      start: { date, clock: '11:00' },
      status: 'confirmed',
    })
    // The client moves it herself: back to waiting for the space.
    await db.exec('RESET ROLE')
    await connection.query('SELECT set_config($1, $2, false)', [
      'luminix.identity_id',
      (
        await connection.query(
          `SELECT p.identity_id FROM luminix.appointments a
             JOIN luminix.clinic_clients cc ON cc.clinic_id = a.clinic_id AND cc.id = a.clinic_client_id
             JOIN luminix.client_profiles p ON p.id = cc.client_profile_id WHERE a.id = $1`,
          [visit.id],
        )
      ).rows[0].identity_id,
    ])
    await connection.query(
      "UPDATE luminix.appointments SET starts_at = starts_at + interval '30 minutes', ends_at = ends_at + interval '30 minutes' WHERE id = $1",
      [visit.id],
    )
    await connection.query("SELECT set_config('luminix.identity_id', '', false)")
    await db.exec('SET ROLE luminix_api')
    expect(await listed()).toMatchObject({ status: 'scheduled' })
    await call('owner-a', 'PUT', status, { status: 'confirmed' })
    // Canceled in the panel: the space's note reaches the client.
    const note = 'Imprevisto na agenda, podemos remarcar'
    expect((await call('owner-a', 'PUT', status, { status: 'canceled', note })).statusCode).toBe(
      200,
    )
    const after = (await call('cliente-4', 'GET', `/client/spaces/${slugA}/appointments`)).json()
    expect(after.appointments.find((item: { id: string }) => item.id === visit.id)).toMatchObject({
      status: 'canceled',
      canceledBySpace: true,
      cancelReason: note,
    })
    expect((await outbox()).some((row) => row.body.endsWith(note))).toBe(true)
  })

  it('excluir a conta cancela o que vem, apaga os dados e preserva o histórico do espaço', async () => {
    const user = 'cliente-excluir'
    await call(user, 'PUT', '/client/me', { name: 'Vai Embora', phone: '(11) 97777-6666' })
    await call(user, 'PUT', '/client/me/anamnesis', anamnesis)
    await call(user, 'POST', '/client/spaces', { slug: slugA, shareAnamnesis: true })
    await db.exec('RESET ROLE')
    const record = (
      await connection.query(
        `SELECT id FROM luminix.clinic_clients WHERE clinic_id = $1 AND display_name = 'Vai Embora'`,
        [clinicA],
      )
    ).rows[0].id as string
    await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinicA])
    await connection.query(
      `INSERT INTO luminix.appointments
         (clinic_id, clinic_client_id, service_id, professional_id, starts_at, ends_at, status,
          at_home, home_address, booking_source)
       VALUES ($1, $2, $3, $4, now() + interval '20 days', now() + interval '20 days 1 hour',
               'confirmed', true, 'Rua das Flores, 100', 'client')`,
      [clinicA, record, solo, ana],
    )
    await db.exec('SET ROLE luminix_api')

    const preview = (await call(user, 'GET', '/client/me/deletion')).json()
    expect(preview.appointments).toEqual([expect.objectContaining({ service: 'Escova' })])
    expect(preview.staffSpaces).toEqual([])

    const stale = await call('stale-session', 'DELETE', '/client/me', { confirm: true })
    expect(stale.statusCode).toBe(403)

    const gone = await call(user, 'DELETE', '/client/me', { confirm: true })
    expect(gone.json()).toEqual({ ok: true, signInKept: false })
    expect(deletedSignIns).toContain(user)

    await db.exec('RESET ROLE')
    const left = (
      await connection.query('SELECT * FROM luminix.clinic_clients WHERE id = $1', [record])
    ).rows[0]
    expect(left).toMatchObject({
      display_name: 'Conta excluída',
      client_profile_id: null,
      contact_phone: null,
      client_anamnesis: null,
      sex: null,
      status: 'archived',
    })
    const visit = (
      await connection.query(
        'SELECT status, home_address FROM luminix.appointments WHERE clinic_client_id = $1',
        [record],
      )
    ).rows[0]
    expect(visit).toEqual({ status: 'canceled', home_address: 'Endereço removido' })
    await db.exec('SET ROLE luminix_api')
    expect((await call(user, 'GET', '/client/me')).json()).toEqual({ profile: null, spaces: [] })
  })

  it('quem também administra um espaço mantém o acesso ao excluir a conta de cliente', async () => {
    await call('owner-a', 'PUT', '/client/me', { name: 'Dona Cliente' })
    const gone = await call('owner-a', 'DELETE', '/client/me', { confirm: true })
    expect(gone.json()).toEqual({ ok: true, signInKept: true })
    expect(deletedSignIns).not.toContain('owner-a')
  })
})
