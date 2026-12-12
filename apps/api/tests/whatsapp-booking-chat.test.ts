import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import {
  bookingChat,
  recordPhone,
  type BookingChatDeps,
} from '../src/modules/whatsapp/booking-chat.js'
import { cloudBody, cloudStatuses, cloudIncoming } from '../src/modules/whatsapp/cloud.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// ADR-052 §6: agendamento pela conversa do WhatsApp. Catalog and free times come from the public
// routes (as on the site); the booking goes through whatsapp_book_appointment.
let db: PGlite
let connection: SqlConnection
let clinic: string
let other: string
let simple: string
let withDeposit: string
let deps: BookingChatDeps
let app: Awaited<ReturnType<typeof buildApp>>
let sequence = 0

const sql = async (text: string, values: unknown[] = []) =>
  (await db.query<Record<string, unknown>>(text, values)).rows

async function space(uid: string, name: string) {
  const identity = (
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', [uid])
  ).rows[0].identity_id
  const id = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        name,
      ])
    ).rows[0].clinic_id,
  )
  await connection.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [id])
  await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [id])
  await connection.query(
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone,
       public_enabled, anamnesis_level)
     VALUES ($1, 'Dona', 'dona@example.com', '+5511999999999', true, 1)`,
    [id],
  )
  for (let weekday = 0; weekday <= 6; weekday++)
    await connection.query(
      `INSERT INTO luminix.weekly_availability (clinic_id, weekday, is_available, periods)
       VALUES ($1, $2, true, '[{"start":"09:00","end":"12:00"}]')`,
      [id, weekday],
    )
  await connection.query(
    `INSERT INTO luminix.booking_policies (clinic_id, booking_notice_minutes, booking_window_days,
       deposit_scope, deposit_percent, pix_key, pix_key_type)
     VALUES ($1, 0, 30, 'selected', 30, 'pix@studio.com', 'email')`,
    [id],
  )
  return id
}

const say = (text: string, number = '5511912345678', clinics = [clinic], shared = false) =>
  bookingChat(deps, { clinics, shared, number, text, messageId: `wamid.${++sequence}` })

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
  clinic = await space('dona-chat', 'Studio Conversa')
  simple = String(
    (
      await sql(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
         VALUES ($1, 'Design de sobrancelhas', 8000, 30, 'instant') RETURNING id`,
        [clinic],
      )
    )[0]!.id,
  )
  withDeposit = String(
    (
      await sql(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode,
           deposit_required)
         VALUES ($1, 'Laser', 20000, 60, 'instant', true) RETURNING id`,
        [clinic],
      )
    )[0]!.id,
  )
  await sql(
    `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone, source,
       whatsapp_opt_in_at)
     VALUES ($1, 'Ana Lima', '+5511912345678', 'manager', now())`,
    [clinic],
  )
  other = await space('dona-outra-chat', 'Ateliê Outro')
  await sql(
    `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone, source,
       whatsapp_opt_in_at)
     VALUES ($1, 'Ana Lima', '+5511912345678', 'manager', now())`,
    [other],
  )
  await db.exec('SET ROLE luminix_api')
  app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: { connect: async () => ({ ...connection, release: () => {} }) },
      verifyToken: async (token) => ({ uid: token }),
    },
  )
  deps = {
    db: connection,
    get: async (url, query, chat) => {
      const response = await app.inject({
        method: 'GET',
        url,
        query,
        remoteAddress: 'whatsapp-' + chat.slice(0, 16),
      })
      return response.statusCode === 200 ? response.json() : null
    },
  }
})

afterAll(async () => {
  await app.close()
  await db.close()
})

describe('agendamento pela conversa', () => {
  it('books a service step by step on the space number and confirms it', async () => {
    const services = await say('oi')
    expect(services?.text).toContain('Qual serviço')
    expect(services?.list?.rows.map((r) => r.title)).toContain('Design de sobrancelhas')
    const index = services!.list!.rows.findIndex((r) => r.title === 'Design de sobrancelhas')

    const days = await say(String(index + 1))
    expect(days?.text).toContain('Qual dia')
    expect(days?.list?.rows.length).toBeGreaterThan(0)

    const times = await say('1')
    expect(times?.text).toContain('Escolha o horário')
    expect(times?.list?.rows.length).toBeGreaterThan(0)

    const summary = await say('1')
    expect(summary?.text).toContain('Confere?')
    expect(summary?.buttons?.map((b) => b.id)).toEqual(['1', '2'])

    const done = await say('1')
    expect(done?.text).toMatch(/Agendado!/)
    await db.exec('RESET ROLE')
    const [visit] = await sql(
      `SELECT status, booking_source, client_payment_method FROM luminix.appointments
        WHERE clinic_id = $1 AND service_id = $2`,
      [clinic, simple],
    )
    await db.exec('SET ROLE luminix_api')
    expect(visit).toMatchObject({
      status: 'confirmed',
      booking_source: 'client',
      client_payment_method: 'local',
    })
  })

  it('holds a service with deposit and answers with the payment link', async () => {
    const services = await say('agendar')
    const index = services!.list!.rows.findIndex((r) => r.title === 'Laser')
    await say(String(index + 1))
    await say('1')
    await say('1')
    const done = await say('1')
    expect(done?.text).toContain('falta o sinal')
    expect(done?.text).toMatch(/\/pagar\/[A-Za-z0-9_-]{43}/)
    await db.exec('RESET ROLE')
    const [held] = await sql(
      `SELECT status, deposit_status, deposit_cents FROM luminix.appointments
        WHERE clinic_id = $1 AND service_id = $2`,
      [clinic, withDeposit],
    )
    await db.exec('SET ROLE luminix_api')
    expect(held).toMatchObject({
      status: 'scheduled',
      deposit_status: 'awaiting',
      deposit_cents: 6000,
    })
  })

  it('ignores a repeated delivery and leaves on "sair"', async () => {
    const first = await bookingChat(deps, {
      clinics: [clinic],
      shared: false,
      number: '5511912345678',
      text: 'oi',
      messageId: 'wamid.repeat',
    })
    expect(first?.text).toContain('Qual serviço')
    const again = await bookingChat(deps, {
      clinics: [clinic],
      shared: false,
      number: '5511912345678',
      text: 'oi',
      messageId: 'wamid.repeat',
    })
    expect(again).toBeNull()
    expect((await say('sair'))?.text).toContain('Tudo bem')
    expect(await say('sair')).toBeNull()
  })

  it('does nothing for a phone without a record, and matches mobiles without the ninth digit', async () => {
    expect(await say('oi', '5511900000000')).toBeNull()
    expect(recordPhone('551112345678')).toBe('+551112345678')
    expect(recordPhone('551191234567')).toBe('+5511991234567')
  })

  it('lets the person pick among her consenting spaces on the shared number', async () => {
    const pick = await say('oi', '5511912345678', [clinic, other], true)
    expect(pick?.text).toContain('Em qual espaço')
    expect(pick?.list?.rows.map((r) => r.title).sort()).toEqual(['Ateliê Outro', 'Studio Conversa'])
    // A space outside the configured ones never shows up.
    const only = await say('oi', '5511912345678', [clinic], true)
    expect(only?.text).toContain('Qual serviço')
    await say('sair', '5511912345678', [clinic], true)
  })
})

describe('listas e botões no número oficial', () => {
  it('sends pick lists and reply buttons, and reads the replies back', () => {
    const list = cloudBody({
      number: '5511912345678',
      text: 'Escolha',
      list: {
        button: 'Ver serviços',
        rows: [{ id: '1', title: 'Design de sobrancelhas extra longo' }],
      },
    }) as { type: string; interactive: { action: { sections: { rows: { title: string }[] }[] } } }
    expect(list.type).toBe('interactive')
    expect(list.interactive.action.sections[0]!.rows[0]!.title.length).toBeLessThanOrEqual(24)
    const buttons = cloudBody({
      number: '5511912345678',
      text: 'Confere?',
      buttons: [{ id: '1', label: 'Confirmar ✅' }],
    }) as { interactive: { type: string } }
    expect(buttons.interactive.type).toBe('button')

    const incoming = cloudIncoming(
      {
        entry: [
          {
            changes: [
              {
                value: {
                  metadata: { phone_number_id: '123' },
                  messages: [
                    { id: 'a', from: '5511912345678', interactive: { list_reply: { id: '3' } } },
                    { id: 'b', from: '5511912345678', interactive: { button_reply: { id: '1' } } },
                  ],
                },
              },
            ],
          },
        ],
      },
      '123',
    )
    expect(incoming.map((m) => m.text)).toEqual(['3', '1'])
  })
})

it('reads what became of the messages Meta accepted', () => {
  const status = (value: string, code?: number) => ({
    status: value,
    ...(code && { errors: [{ code }] }),
  })
  expect(
    cloudStatuses({
      entry: [
        { changes: [{ value: { statuses: [status('delivered'), status('failed', 131049)] } }] },
      ],
    }),
  ).toEqual([
    { id: '', status: 'delivered', code: 0 },
    { id: '', status: 'failed', code: 131049 },
  ])
})
