import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { newLinkToken } from '../src/modules/client/appointment-links.js'
import { clientNotices, welcomeNotices } from '../src/modules/whatsapp/notices.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// ADR-052 §6: link de pagamento do sinal (sem login) e boas-vindas pelo WhatsApp com consentimento.
let db: PGlite
let connection: SqlConnection
let clinic: string
let client: string
let service: string
let identity: string

const pool = () => ({ connect: async () => ({ ...connection, release: () => {} }) })

async function call(method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, user?: string) {
  const app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: pool(),
      verifyToken: async (token) => ({ uid: token }),
      onlinePayments: {
        openUrl: async () => 'https://checkout.stripe.test/s',
      } as never,
    },
  )
  try {
    return await app.inject({
      method,
      url,
      remoteAddress: '10.0.0.7',
      headers: user ? { authorization: `Bearer ${user}` } : {},
      ...(payload ? { payload } : {}),
    })
  } finally {
    await app.close()
  }
}

const sql = async (text: string, values: unknown[] = []) =>
  (await db.query<Record<string, unknown>>(text, values)).rows

async function asOwner<T>(work: () => Promise<T>) {
  await db.exec('RESET ROLE')
  try {
    return await work()
  } finally {
    await db.exec('SET ROLE luminix_api')
  }
}

async function visit(deposit: 'awaiting' | null, hoursAhead = 48) {
  const starts = new Date(Date.now() + hoursAhead * 3_600_000)
  return asOwner(async () =>
    String(
      (
        await sql(
          `INSERT INTO luminix.appointments (clinic_id, clinic_client_id, service_id, starts_at, ends_at,
             status, booking_source, deposit_cents, deposit_status, deposit_due_at)
           VALUES ($1, $2, $3, $4, $5, 'scheduled', 'client', $6, $7, $4) RETURNING id`,
          [
            clinic,
            client,
            service,
            starts,
            new Date(starts.getTime() + 3_600_000),
            deposit ? 3000 : null,
            deposit,
          ],
        )
      )[0].id,
    ),
  )
}

async function issue(appointment: string) {
  const { token, hash } = newLinkToken()
  const [row] = await sql('SELECT luminix.issue_payment_link($1, $2, $3) AS issued', [
    clinic,
    appointment,
    hash,
  ])
  return { token, issued: row!.issued }
}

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
  identity = String(
    (await connection.query("SELECT * FROM luminix.resolve_staff_identity('dona-pagar')")).rows[0]
      .identity_id,
  )
  clinic = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        'Studio Pagar',
      ])
    ).rows[0].clinic_id,
  )
  await connection.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [clinic])
  await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [clinic])
  await connection.query(
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone)
     VALUES ($1, 'Dona', 'dona@example.com', '+5511999999999')`,
    [clinic],
  )
  await connection.query(
    `INSERT INTO luminix.booking_policies (clinic_id, booking_notice_minutes, booking_window_days,
       deposit_scope, deposit_percent, pix_key, pix_key_type)
     VALUES ($1, 0, 60, 'selected', 30, 'pix@studio.com', 'email')`,
    [clinic],
  )
  service = String(
    (
      await sql(
        `INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes, booking_mode)
         VALUES ($1, 'Limpeza de pele', 10000, 60, 'instant') RETURNING id`,
        [clinic],
      )
    )[0].id,
  )
  client = String(
    (
      await sql(
        `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone, source)
         VALUES ($1, 'Maria Clara Souza', '+5511912345678', 'manager') RETURNING id`,
        [clinic],
      )
    )[0].id,
  )
  await db.exec('SET ROLE luminix_api')
})

afterAll(async () => {
  await db.close()
})

describe('link de pagamento do sinal', () => {
  it('shows the essentials and the Pix code to whoever has the link, and only the hash is kept', async () => {
    const appointment = await visit('awaiting')
    const { token, issued } = await issue(appointment)
    expect(issued).toBe(true)

    const page = await call('GET', `/client/payment-links/${token}`)
    expect(page.statusCode).toBe(200)
    const body = page.json()
    expect(body.open).toBe(true)
    expect(body.appointment).toMatchObject({ firstName: 'Maria', service: 'Limpeza de pele' })
    expect(body.deposit).toEqual({ cents: 3000, status: 'awaiting' })
    expect(body.pix.code).toMatch(/^000201.*br\.gov\.bcb\.pix.*6304[0-9A-F]{4}$/)
    // No contact data of the client in a page anyone with the link can open.
    expect(page.body).not.toContain('912345678')
    expect(page.body).not.toContain('Souza')

    const stored = await asOwner(() =>
      sql('SELECT token_hash FROM luminix.payment_links WHERE appointment_id = $1', [appointment]),
    )
    expect(Buffer.from(stored[0]!.token_hash as Uint8Array).toString('base64url')).not.toBe(token)
  })

  it('takes "Já paguei" once and then stops showing the code', async () => {
    const appointment = await visit('awaiting')
    const { token } = await issue(appointment)
    expect((await call('POST', `/client/payment-links/${token}/paid`)).statusCode).toBe(200)
    const [row] = await asOwner(() =>
      sql('SELECT deposit_status FROM luminix.appointments WHERE id = $1', [appointment]),
    )
    expect(row!.deposit_status).toBe('reported')
    expect((await call('POST', `/client/payment-links/${token}/paid`)).statusCode).toBe(409)
    expect((await call('GET', `/client/payment-links/${token}`)).json().pix).toBeNull()
  })

  it('replaces the token when issued again and refuses visits that owe nothing', async () => {
    const appointment = await visit('awaiting')
    const first = await issue(appointment)
    const second = await issue(appointment)
    expect((await call('GET', `/client/payment-links/${first.token}`)).statusCode).toBe(404)
    expect((await call('GET', `/client/payment-links/${second.token}`)).statusCode).toBe(200)

    const free = await visit(null)
    expect((await issue(free)).issued).toBe(false)
    expect((await call('GET', '/client/payment-links/curto')).statusCode).toBe(400)
  })

  it('closes when the visit is canceled and has no checkout without an open Stripe session', async () => {
    const appointment = await visit('awaiting')
    const { token } = await issue(appointment)
    expect((await call('POST', `/client/payment-links/${token}/checkout`)).statusCode).toBe(409)
    await asOwner(() =>
      sql("UPDATE luminix.appointments SET status = 'canceled' WHERE id = $1", [appointment]),
    )
    const closed = (await call('GET', `/client/payment-links/${token}`)).json()
    expect(closed.open).toBe(false)
    expect(closed.pix).toBeNull()
    expect((await call('POST', `/client/payment-links/${token}/paid`)).statusCode).toBe(409)
  })

  it('sends the deposit notice with a fresh /pagar link only when it goes out', async () => {
    const appointment = await visit('awaiting', 30)
    const channel = { phones: ['5511912345678'], send: async () => {}, official: true }
    const notices = await clientNotices(pool(), channel, clinic, identity)
    const due = notices.find((n) => n.key.startsWith('deposit-due:') && n.key.includes(appointment))
    expect(due).toBeDefined()
    // Derived every minute without touching the link.
    const before = await asOwner(() =>
      sql('SELECT count(*)::int AS n FROM luminix.payment_links WHERE appointment_id = $1', [
        appointment,
      ]),
    )
    expect(before[0]!.n).toBe(0)
    if (typeof due!.message !== 'function') throw new Error('expected a lazy message')
    const message = await due!.message()
    expect(message.text).toMatch(/\/pagar\/[A-Za-z0-9_-]{43}/)
    expect(message.template).toMatchObject({ name: 'pagamento_do_sinal' })
    const token = message.template!.url!
    expect((await call('GET', `/client/payment-links/${token}`)).statusCode).toBe(200)
  })
})

describe('boas-vindas pelo WhatsApp', () => {
  it('records the consent from the client form and welcomes only consenting, unlinked records', async () => {
    const created = await call(
      'POST',
      `/clinics/${clinic}/clients`,
      { name: 'Ana do mercado', phone: '+5511900001111', whatsappOptIn: true },
      'dona-pagar',
    )
    expect(created.statusCode).toBe(201)
    const ana = created.json().client
    expect(ana.whatsapp_opt_in_at).toBeTruthy()

    const silent = await call(
      'POST',
      `/clinics/${clinic}/clients`,
      { name: 'Bia Lima', phone: '+5511900002222' },
      'dona-pagar',
    )
    expect(silent.json().client.whatsapp_opt_in_at).toBeNull()

    const channel = {
      phones: ['5511900001111', '5511900002222'],
      send: async () => {},
      official: true,
    }
    const notices = await welcomeNotices(pool(), channel, clinic, identity)
    expect(notices.map((n) => n.key)).toEqual([`welcome:${clinic}:${ana.id}`])
    const message = notices[0]!.message
    if (typeof message !== 'function') throw new Error('expected a lazy message')
    const sent = await message()
    expect(sent.number).toBe('5511900001111')
    // Never the owner's private note in the name.
    expect(sent.text).toContain('Oi, Ana! Seu cadastro')
    expect(sent.text).not.toContain('mercado')
    expect(sent.text).toMatch(/\/convite\/[A-Za-z0-9_-]{43}/)
    expect(sent.template).toMatchObject({ name: 'boas_vindas_espaco', params: ['Studio Pagar'] })
    // Same record, same invite link.
    const again = await (notices[0]!.message as () => Promise<typeof sent>)()
    expect(again.template!.url).toBe(sent.template!.url)

    // Withdrawing the consent (the edit form always sends the whole record) stops the welcome.
    const edited = await call(
      'PUT',
      `/clinics/${clinic}/clients/${ana.id}`,
      { name: 'Ana Lima', phone: '+5511900001111', whatsappOptIn: false },
      'dona-pagar',
    )
    expect(edited.statusCode).toBe(200)
    expect(edited.json().client.whatsapp_opt_in_at).toBeNull()
    expect(await welcomeNotices(pool(), channel, clinic, identity)).toEqual([])
  })
})

describe('avisos de agenda pelo WhatsApp', () => {
  const channel = { phones: ['5511912345678'], send: async () => {}, official: true }
  const keysFor = async (appointment: string) =>
    (await clientNotices(pool(), channel, clinic, identity))
      .filter((n) => n.key.includes(appointment))
      .map((n) => n.key.split(':')[0])
  const set = (text: string, values: unknown[]) => asOwner(() => sql(text, values))

  it('tells the client when the space cancels, but not when she canceled herself', async () => {
    const bySpace = await visit(null)
    await set(
      `UPDATE luminix.appointments SET status = 'canceled', cancellation_origin = 'clinic',
         canceled_at = now() WHERE id = $1`,
      [bySpace],
    )
    expect(await keysFor(bySpace)).toEqual(['canceled'])
    const notice = (await clientNotices(pool(), channel, clinic, identity)).find((n) =>
      n.key.includes(bySpace),
    )!
    if (typeof notice.message === 'function') throw new Error('expected a ready message')
    expect(notice.message.template).toMatchObject({ name: 'horario_cancelado' })

    const byClient = await visit(null)
    await set(
      "UPDATE luminix.appointments SET status = 'canceled', canceled_at = now() WHERE id = $1",
      [byClient],
    )
    expect(await keysFor(byClient)).toEqual([])
  })

  it('sends the new and the previous time after a reschedule, once per new time', async () => {
    const appointment = await visit(null, 72)
    await set(
      `UPDATE luminix.appointments SET previous_starts_at = starts_at,
         starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day',
         rescheduled_at = now(), created_at = now() - interval '3 days',
         client_confirmed_at = NULL, reconfirm_starts_at = starts_at + interval '1 day' WHERE id = $1`,
      [appointment],
    )
    const notice = (await clientNotices(pool(), channel, clinic, identity)).find(
      (n) => n.key.startsWith('rescheduled:') && n.key.includes(appointment),
    )!
    // Built when it is sent: it carries the confirmation screen of the new time.
    const message = typeof notice.message === 'function' ? await notice.message() : notice.message
    expect(message.template?.name).toBe('horario_remarcado')
    expect(message.template?.params).toHaveLength(4)
    expect(message.text).toContain('Antes:')
    expect(message.text).toContain('/confirmar/')
  })

  it('approves a home visit once and offers the time the space proposed', async () => {
    const appointment = await visit(null, 96)
    await set(
      `UPDATE luminix.appointments SET at_home = true, home_address = 'Rua A, 1',
         created_at = now() - interval '3 days', booking_source = 'client' WHERE id = $1`,
      [appointment],
    )
    // Waiting for the space: neither "marcado" nor "aprovado".
    expect(await keysFor(appointment)).toEqual([])
    await set(
      `UPDATE luminix.appointments SET proposed_starts_at = starts_at + interval '2 hours',
         proposed_ends_at = ends_at + interval '2 hours' WHERE id = $1`,
      [appointment],
    )
    expect(await keysFor(appointment)).toEqual(['home-proposal'])
    await set(
      `UPDATE luminix.appointments SET status = 'confirmed', proposed_starts_at = NULL,
         proposed_ends_at = NULL, updated_at = now() WHERE id = $1`,
      [appointment],
    )
    const approved = (await clientNotices(pool(), channel, clinic, identity)).filter((n) =>
      n.key.includes(appointment),
    )
    expect(approved.map((n) => n.key)).toEqual([`home-approved:${appointment}`])
  })
})
