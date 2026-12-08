import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import type { StaffDirectory } from '../src/shared/integrations/firebase/staff-directory.js'
import type { OutgoingEmail } from '../src/shared/integrations/email/mailer.js'

let db: PGlite
let connection: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
const clinics = new Map<
  string,
  { id: string; service: string; sensitive: string; professional: string }
>()
const accounts = new Map<string, string>()
const directory: StaffDirectory = {
  async ensureAccount(email) {
    const existing = accounts.get(email)
    if (existing) return { uid: existing, created: false }
    const uid = `staff-${accounts.size + 1}`
    accounts.set(email, uid)
    return { uid, created: true }
  },
  async describe(uids) {
    const emails = new Map([...accounts].map(([email, uid]) => [uid, email]))
    return new Map(
      uids.map((uid) => [uid, { lastSignInAt: null, disabled: false, email: emails.get(uid) }]),
    )
  },
  async signInLink(email, continueUrl, options) {
    if (options?.existingOnly && !accounts.has(email)) return null
    return `https://auth.example/link?email=${encodeURIComponent(email)}&continue=${encodeURIComponent(continueUrl)}`
  },
}
const outbox: OutgoingEmail[] = []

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
  for (const label of ['a', 'b']) {
    const identity = (
      await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', [`owner-${label}`])
    ).rows[0].identity_id
    const id = String(
      (
        await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
          identity,
          `Espaço ${label}`,
        ])
      ).rows[0].clinic_id,
    )
    await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [id])
    await connection.query(
      `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone)
       VALUES ($1, 'Dona', 'dona@example.com', '+5511999999999')`,
      [id],
    )
    for (const weekday of [0, 1, 2, 3, 4, 5, 6])
      await connection.query(
        `INSERT INTO luminix.weekly_availability (clinic_id, weekday, is_available, periods)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [id, weekday, weekday > 0, weekday > 0 ? '[{"start":"08:00","end":"18:00"}]' : '[]'],
      )
    const service = (
      await connection.query(
        `INSERT INTO luminix.services (clinic_id, name, category, price_cents, duration_minutes)
         VALUES ($1, 'Corte', 'Cabelo', 8000, 60) RETURNING id`,
        [id],
      )
    ).rows[0].id
    const sensitive = (
      await connection.query(
        `INSERT INTO luminix.services (clinic_id, name, category, price_cents, duration_minutes, is_sensitive)
         VALUES ($1, 'Depilação íntima', 'Depilação', 9000, 40, true) RETURNING id`,
        [id],
      )
    ).rows[0].id
    const professional = (
      await connection.query(
        `INSERT INTO luminix.professionals (clinic_id, display_name) VALUES ($1, 'Primeira') RETURNING id`,
        [id],
      )
    ).rows[0].id
    await connection.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [id])
    clinics.set(label, {
      id,
      service: String(service),
      sensitive: String(sensitive),
      professional: String(professional),
    })
  }
  await db.exec('SET ROLE luminix_api')
  app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: { connect: async () => ({ ...connection, release() {} }) },
      verifyToken: async (uid) => ({ uid }),
      staffDirectory: directory,
      mailer: { send: async (email) => void outbox.push(email) },
      adminOrigin: 'https://app.luminix.beauty',
    },
  )
})
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const as = (uid: string) => ({ authorization: `Bearer ${uid}` })
const clinic = (label: string) => clinics.get(label)!
const week = (enabled: (weekday: number) => boolean, start = '09:00', end = '17:00') =>
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    enabled: enabled(weekday),
    start,
    end,
    breaks: enabled(weekday) ? [{ start: '12:00', end: '13:00' }] : [],
  }))
const professional = (overrides: Record<string, unknown> = {}) => ({
  name: 'Joana',
  role: 'Cabeleireira',
  gender: 'female',
  audience: 'all',
  serviceIds: [clinic('a').service],
  days: week((day) => day >= 1 && day <= 5),
  ...overrides,
})
const put = (uid: string, label: string, id: string, body: unknown) =>
  app.inject({
    method: 'PUT',
    url: `/clinics/${clinic(label).id}/team/${id}`,
    headers: as(uid),
    payload: body as Record<string, unknown>,
  })
const invite = (uid: string, label: string, body: Record<string, string>) =>
  app.inject({
    method: 'POST',
    url: `/clinics/${clinic(label).id}/staff`,
    headers: as(uid),
    payload: body,
  })
const agenda = (uid: string, label: string) =>
  app.inject({
    url: `/clinics/${clinic(label).id}/agenda?from=2026-11-01T00:00:00.000Z&to=2026-11-08T00:00:00.000Z`,
    headers: as(uid),
  })

describe('role presets', () => {
  it('creates the four access levels and gives the owner the agenda grants', async () => {
    await db.exec('RESET ROLE')
    const roles = await connection.query(
      `SELECT r.name, array_agg(p.permission_code ORDER BY p.permission_code) AS grants
         FROM luminix.roles r JOIN luminix.role_permissions p ON p.clinic_id = r.clinic_id AND p.role_id = r.id
        WHERE r.clinic_id = $1 GROUP BY r.name ORDER BY r.name`,
      [clinic('a').id],
    )
    await db.exec('SET ROLE luminix_api')
    expect(roles.rows.map((row) => row.name)).toEqual(['manager', 'owner', 'team'])
    const grants = Object.fromEntries(roles.rows.map((row) => [row.name, row.grants as string[]]))
    expect(grants.owner).toContain('agenda:manage')
    expect(grants.team).toEqual([
      'agenda:manage',
      'agenda:read',
      'client:manage',
      'client:read',
      'inventory:manage',
      'media:manage',
      'media:read',
      'schedule:manage',
      'service:manage',
    ])
    expect(grants.team).not.toContain('finance:manage')
  })
})

describe('service professionals', () => {
  it('sets who does a service from the service itself, only with own active professionals', async () => {
    const base = `/clinics/${clinic('a').id}/catalog`
    const catalog = async () =>
      (
        await app.inject({ url: base, headers: as('owner-a'), remoteAddress: '10.9.9.9' })
      ).json() as {
        team: { id: string }[]
        services: {
          id: string
          name: string
          category: string
          description: string
          priceCents: number
          priceType: string
          durationMinutes: number
          bookingMode: string
          audience: string
          sensitive: boolean
          professionalIds: string[]
        }[]
      }
    const first = await catalog()
    const target = first.services.find((item) => item.id === clinic('a').service)!
    const professional = clinic('a').professional
    expect(first.team.map((item) => item.id)).toContain(professional)
    const body = (professionalIds: string[]) => ({
      name: target.name,
      category: target.category,
      description: target.description,
      priceCents: target.priceCents,
      priceType: target.priceType,
      durationMinutes: target.durationMinutes,
      bookingMode: target.bookingMode,
      audience: target.audience,
      sensitive: target.sensitive,
      professionalIds,
    })
    const save = (uid: string, ids: string[], clinicLabel = 'a') =>
      app.inject({
        method: 'PUT',
        url: `/clinics/${clinic(clinicLabel).id}/catalog/services/${target.id}`,
        headers: as(uid),
        payload: body(ids),
        // Own address: the staff rate limit (per IP) must not spill into the next suites.
        remoteAddress: '10.9.9.9',
      })
    expect((await save('owner-a', [])).statusCode).toBe(200)
    expect(
      (await catalog()).services.find((item) => item.id === target.id)?.professionalIds,
    ).toEqual([])
    expect((await save('owner-a', [professional])).statusCode).toBe(200)
    expect(
      (await catalog()).services.find((item) => item.id === target.id)?.professionalIds,
    ).toEqual([professional])
    // Another clinic's professional is refused; another clinic cannot change it.
    expect((await save('owner-a', [clinic('b').professional])).statusCode).toBe(400)
    expect((await save('owner-b', [])).statusCode).toBe(403)
  })
})

describe('team', () => {
  const joana = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
  it('adds and edits a professional with services, sensitive audience and hours', async () => {
    const created = await put('owner-a', 'a', joana, {
      ...professional(),
      serviceIds: [clinic('a').service, clinic('a').sensitive],
      serviceAudiences: { [clinic('a').sensitive]: 'women' },
    })
    expect(created.statusCode).toBe(200)
    const team = (
      await app.inject({ url: `/clinics/${clinic('a').id}/team`, headers: as('owner-a') })
    ).json()
    const saved = team.professionals.find((item: { id: string }) => item.id === joana)
    expect(saved).toMatchObject({ name: 'Joana', role: 'Cabeleireira', membershipId: null })
    expect(saved.serviceAudiences).toEqual({ [clinic('a').sensitive]: 'women' })
    expect(saved.days[1]).toMatchObject({
      enabled: true,
      start: '09:00',
      breaks: [{ start: '12:00', end: '13:00' }],
    })
    expect(team.clinicHours[0].enabled).toBe(false)

    expect(
      (await put('owner-a', 'a', joana, { ...professional(), name: 'Joana Lima' })).statusCode,
    ).toBe(200)
  })

  it('rejects hours outside the clinic, foreign services and other tenants', async () => {
    const id = '1b4e28ba-2fa1-41d2-883f-0016d3cca427'
    expect(
      (await put('owner-a', 'a', id, professional({ days: week(() => true) }))).statusCode,
    ).toBe(400)
    expect(
      (
        await put(
          'owner-a',
          'a',
          id,
          professional({ days: week((day) => day === 1, '07:00', '12:00') }),
        )
      ).statusCode,
    ).toBe(400)
    expect(
      (await put('owner-a', 'a', id, professional({ serviceIds: [clinic('b').service] })))
        .statusCode,
    ).toBe(400)
    expect((await put('owner-b', 'a', id, professional())).statusCode).toBe(403)
    // An id that belongs to another clinic is never overwritten.
    expect((await put('owner-a', 'a', clinic('b').professional, professional())).statusCode).toBe(
      400,
    )
  })

  it('links the owner as a professional and keeps at least one active professional', async () => {
    const team = (
      await app.inject({ url: `/clinics/${clinic('b').id}/team`, headers: as('owner-b') })
    ).json()
    const self = '9b2e3f5a-6c7d-4e8f-9a0b-1c2d3e4f5a6b'
    const body = professional({
      name: 'Dona B',
      serviceIds: [clinic('b').service],
      membershipId: team.selfMembershipId,
    })
    expect((await put('owner-b', 'b', self, body)).statusCode).toBe(200)
    const archive = (id: string) =>
      app.inject({
        method: 'POST',
        url: `/clinics/${clinic('b').id}/team/${id}/archive`,
        headers: as('owner-b'),
        payload: {},
      })
    expect((await archive(clinic('b').professional)).statusCode).toBe(200)
    expect((await archive(self)).statusCode).toBe(400)
    const after = (
      await app.inject({ url: `/clinics/${clinic('b').id}/team`, headers: as('owner-b') })
    ).json()
    expect(after.professionals).toHaveLength(1)
    expect(after.professionals[0].membershipId).toBe(team.selfMembershipId)
  })
})

describe('access', () => {
  it('invites Equipe with agenda access but no settings or team management', async () => {
    const response = await invite('owner-a', 'a', {
      name: 'Recepção Ana',
      email: 'Ana@Example.com',
      role: 'team',
    })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({
      accountCreated: true,
      member: { email: 'ana@example.com' },
    })
    const uid = accounts.get('ana@example.com')!
    expect((await agenda(uid, 'a')).statusCode).toBe(200)
    expect(
      (await app.inject({ url: `/clinics/${clinic('a').id}/settings`, headers: as(uid) }))
        .statusCode,
    ).toBe(403)
    expect(
      (await app.inject({ url: `/clinics/${clinic('a').id}/staff`, headers: as(uid) })).statusCode,
    ).toBe(403)
    expect(
      (await invite(uid, 'a', { name: 'X', email: 'x@example.com', role: 'team' })).statusCode,
    ).toBe(403)
    // Unauthorized callers never create Firebase accounts.
    expect(accounts.has('x@example.com')).toBe(false)
    expect(
      (await invite('owner-a', 'a', { name: 'Ana', email: 'ana@example.com', role: 'team' }))
        .statusCode,
    ).toBe(409)
  })

  it('lists members, protects the owner and the manager level, and revokes immediately', async () => {
    expect(
      (
        await invite('owner-a', 'a', {
          name: 'Gerente Bia',
          email: 'bia@example.com',
          role: 'manager',
        })
      ).statusCode,
    ).toBe(200)
    const manager = accounts.get('bia@example.com')!
    const list = (
      await app.inject({ url: `/clinics/${clinic('a').id}/staff`, headers: as(manager) })
    ).json()
    const owner = list.members.find((member: { role: string }) => member.role === 'owner')
    const ana = list.members.find((member: { email: string }) => member.email === 'ana@example.com')
    expect(list.members.find((member: { isSelf: boolean }) => member.isSelf).email).toBe(
      'bia@example.com',
    )
    expect(JSON.stringify(list)).not.toContain('staff-')

    const change = (uid: string, id: string, body: Record<string, string>) =>
      app.inject({
        method: 'PUT',
        url: `/clinics/${clinic('a').id}/staff/${id}`,
        headers: as(uid),
        payload: body,
      })
    expect((await change(manager, owner.id, { status: 'revoked' })).statusCode).toBe(403)
    expect(
      (await invite(manager, 'a', { name: 'Outra', email: 'o@example.com', role: 'manager' }))
        .statusCode,
    ).toBe(403)
    expect((await change(manager, ana.id, { role: 'manager' })).statusCode).toBe(403)

    const anaUid = accounts.get('ana@example.com')!
    expect((await change(manager, ana.id, { status: 'revoked' })).statusCode).toBe(200)
    expect((await agenda(anaUid, 'a')).statusCode).toBe(403)
    expect((await change(manager, ana.id, { status: 'active', role: 'team' })).statusCode).toBe(200)
    const back = await agenda(anaUid, 'a')
    expect(back.statusCode).toBe(200)
    expect(
      (await app.inject({ url: `/clinics/${clinic('a').id}/finance`, headers: as(anaUid) }))
        .statusCode,
    ).toBe(403)
  })

  it('keeps clinics isolated', async () => {
    expect(
      (await app.inject({ url: `/clinics/${clinic('a').id}/staff`, headers: as('owner-b') }))
        .statusCode,
    ).toBe(403)
  })
})

describe('access levels and options', () => {
  const ip = { remoteAddress: '10.7.7.7' }
  const base = () => `/clinics/${clinic('b').id}`
  let pro = ''

  it('invites with the Luminix e-mail and resends a sign-in link', async () => {
    outbox.length = 0
    const response = await app.inject({
      method: 'POST',
      url: `${base()}/staff`,
      headers: as('owner-b'),
      payload: { name: 'Carla Souza', email: 'carla@example.com', role: 'team' },
      ...ip,
    })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ emailSent: true })
    expect(response.json()).not.toHaveProperty('clinicName')
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({ to: 'carla@example.com', tag: 'staff_invite' })
    expect(outbox[0].subject).toContain('Espaço b')
    expect(decodeURIComponent(outbox[0].text)).toContain(
      `https://app.luminix.beauty/login?acesso=link&c=${clinic('b').id}`,
    )
    // The logo travels with the message (cid), not as a remote image.
    expect(outbox[0].html).toContain('src="cid:luminix-logo"')
    expect(outbox[0].inline?.[0]).toMatchObject({ contentId: 'luminix-logo' })
    pro = accounts.get('carla@example.com')!

    const members = (
      await app.inject({ url: `${base()}/staff`, headers: as('owner-b'), ...ip })
    ).json().members as { id: string; email: string }[]
    const carla = members.find((member) => member.email === 'carla@example.com')!
    const resend = (uid: string, id: string) =>
      app.inject({
        method: 'POST',
        url: `${base()}/staff/${id}/access-link`,
        headers: as(uid),
        payload: {},
        ...ip,
      })
    expect((await resend('owner-b', carla.id)).statusCode).toBe(200)
    expect(outbox).toHaveLength(2)
    expect((await resend(pro, carla.id)).statusCode).toBe(403)
    expect((await resend('owner-a', carla.id)).statusCode).toBe(403)
  })

  it('gives Equipe schedule and services; marketing and vacations only when switched on', async () => {
    const closure = (uid: string, kind: string) =>
      app.inject({
        method: 'POST',
        url: `${base()}/closures`,
        headers: as(uid),
        payload: { startsOn: '2026-12-24', endsOn: '2026-12-26', kind },
        ...ip,
      })
    const dayOff = await app.inject({
      method: 'PUT',
      url: `${base()}/availability`,
      headers: as(pro),
      payload: { mode: 'override', date: '2026-12-08', isAvailable: false },
      ...ip,
    })
    expect(dayOff.statusCode).toBe(200)
    expect((await closure(pro, 'maintenance')).statusCode).toBe(201)
    expect((await closure(pro, 'collective_vacation')).statusCode).toBe(403)
    const post = await app.inject({
      method: 'PUT',
      url: `${base()}/marketing/posts/5f1d7a3e-2b4c-4d6e-8f90-1a2b3c4d5e6f`,
      headers: as(pro),
      payload: { title: 'Natal' },
      ...ip,
    })
    expect(post.statusCode).toBe(403)
    const marketingOn = await app.inject({
      method: 'PUT',
      url: `${base()}/access-levels`,
      headers: as('owner-b'),
      payload: { role: 'team', permission: 'marketing:manage', enabled: true },
      ...ip,
    })
    expect(marketingOn.statusCode).toBe(200)
    const again = await app.inject({
      method: 'PUT',
      url: `${base()}/marketing/posts/5f1d7a3e-2b4c-4d6e-8f90-1a2b3c4d5e6f`,
      headers: as(pro),
      payload: { title: 'Natal' },
      ...ip,
    })
    expect(again.statusCode).toBe(200)
    for (const path of ['finance', 'reports', 'settings', 'staff', 'access-levels'])
      expect(
        (await app.inject({ url: `${base()}/${path}`, headers: as(pro), ...ip })).statusCode,
      ).toBe(403)
    const agendaBody = (
      await app.inject({
        url: `${base()}/agenda?from=2026-11-01T00:00:00.000Z&to=2026-11-08T00:00:00.000Z`,
        headers: as(pro),
        remoteAddress: '10.6.6.6',
      })
    ).json()
    expect(agendaBody).toMatchObject({ canManageHours: true, canManageVacations: false })
  })

  it('lets the owner switch whitelisted Equipe options, never finance or access', async () => {
    const set = (uid: string, permission: string, enabled: boolean, role = 'team') =>
      app.inject({
        method: 'PUT',
        url: `${base()}/access-levels`,
        headers: as(uid),
        payload: { role, permission, enabled },
        ...ip,
      })
    const list = await app.inject({ url: `${base()}/access-levels`, headers: as('owner-b'), ...ip })
    expect(list.statusCode).toBe(200)
    const options = list.json().options as { role: string; permission: string; enabled: boolean }[]
    expect(
      options.find((o) => o.role === 'team' && o.permission === 'vacation:manage'),
    ).toMatchObject({ enabled: false })
    expect(options.some((o) => o.permission === 'finance:manage')).toBe(false)

    expect((await set('owner-b', 'finance:manage', true)).statusCode).toBe(400)
    expect((await set('owner-b', 'vacation:manage', true, 'professional')).statusCode).toBe(400)
    expect((await set(pro, 'vacation:manage', true)).statusCode).toBe(403)
    expect((await set('owner-a', 'vacation:manage', true)).statusCode).toBe(403)

    expect((await set('owner-b', 'vacation:manage', true)).statusCode).toBe(200)
    const vacation = await app.inject({
      method: 'POST',
      url: `${base()}/closures`,
      headers: as(pro),
      payload: { startsOn: '2027-01-05', endsOn: '2027-01-10', kind: 'collective_vacation' },
      ...ip,
    })
    expect(vacation.statusCode).toBe(201)
    expect((await set('owner-b', 'schedule:manage', false)).statusCode).toBe(200)
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `${base()}/availability`,
          headers: as(pro),
          payload: { mode: 'override', date: '2026-12-09', isAvailable: false },
          ...ip,
        })
      ).statusCode,
    ).toBe(403)
    // A vacation cannot be turned into "maintenance" to dodge the permission, and vice versa.
    const id = vacation.json().closure?.id as string
    expect(id).toBeTruthy()
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `${base()}/closures/${id}`,
          headers: as(pro),
          payload: { startsOn: '2027-01-05', endsOn: '2027-01-10', kind: 'maintenance' },
          ...ip,
        })
      ).statusCode,
    ).toBe(403)
    // Clinic A keeps its own defaults.
    const other = (
      await app.inject({
        url: `/clinics/${clinic('a').id}/access-levels`,
        headers: as('owner-a'),
        ...ip,
      })
    ).json().options as { role: string; permission: string; enabled: boolean }[]
    expect(
      other.find((o) => o.role === 'team' && o.permission === 'vacation:manage')?.enabled,
    ).toBe(false)
  })

  it('welcomes a new client by e-mail in the name of the space, only when she has one', async () => {
    outbox.length = 0
    const create = (payload: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: `${base()}/clients`,
        headers: as('owner-b'),
        payload,
        ...ip,
      })
    const withEmail = await create({ name: 'Bruna Lima', email: 'bruna@example.com' })
    expect(withEmail.statusCode).toBe(201)
    expect(withEmail.json()).not.toHaveProperty('welcome')
    expect(withEmail.json().client.display_name).toBe('Bruna Lima')
    expect((await create({ name: 'Sem Email' })).statusCode).toBe(201)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(outbox).toHaveLength(1)
    expect(outbox[0]).toMatchObject({
      to: 'bruna@example.com',
      tag: 'client_welcome',
      fromName: 'Espaço b',
    })
    expect(outbox[0].subject).toContain('Bruna')
  })
})

describe('cadastro unificado de funcionários', () => {
  it('vincula a recepção ao convite, preserva permissões de equipe e bloqueia agendamento em seu nome', async () => {
    const root = '/clinics/' + clinic('a').id
    const id = '968bbd4c-018e-4603-a53b-14a437db10d0'
    expect(
      (
        await put(
          'owner-a',
          'a',
          id,
          professional({
            name: 'Vanessa',
            role: 'Recepcionista',
            staffKind: 'reception',
            attends: true,
          }),
        )
      ).statusCode,
    ).toBe(200)
    const email = 'nova-recepcao@example.com'
    const invitation = await invite('owner-a', 'a', {
      name: 'Vanessa',
      role: 'team',
      email,
      professionalId: id,
    })
    expect(invitation.statusCode).toBe(200)
    const login = accounts.get(email)!
    const roster = (await app.inject({ url: root + '/team', headers: as('owner-a') })).json()
      .professionals
    expect(roster).toContainEqual(
      expect.objectContaining({
        id,
        membershipId: invitation.json().member.id,
        staffKind: 'reception',
        attends: false,
        commissionBps: null,
      }),
    )
    const view = await agenda(login, 'a')
    expect(view.statusCode).toBe(200)
    expect(view.json().professionals).not.toContainEqual(expect.objectContaining({ id }))
    const client = await app.inject({
      method: 'POST',
      url: root + '/clients',
      headers: as(login),
      payload: { name: 'Cliente da recepção' },
    })
    expect(client.statusCode).toBe(201)
    const booking = await app.inject({
      method: 'POST',
      url: root + '/appointments',
      headers: as(login),
      payload: {
        clientId: client.json().client.id,
        serviceId: clinic('a').service,
        professionalId: id,
        localStartsAt: '2030-06-10T13:00',
      },
    })
    expect(booking.statusCode).toBe(400)
    const photo = 'data:image/jpeg;base64,YWJj'
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: root + '/account',
          headers: as(login),
          payload: { name: 'Vanessa', photo },
        })
      ).statusCode,
    ).toBe(200)
    const changed = 'vanessa-novo@example.com'
    accounts.delete(email)
    accounts.set(changed, login)
    const staff = (await app.inject({ url: root + '/staff', headers: as('owner-a') })).json()
      .members
    expect(staff).toContainEqual(
      expect.objectContaining({ professionalId: id, email: changed, photo }),
    )
    outbox.length = 0
    expect(
      (
        await app.inject({
          method: 'POST',
          url: root + '/staff/' + invitation.json().member.id + '/access-link',
          headers: as('owner-a'),
        })
      ).statusCode,
    ).toBe(200)
    expect(outbox).toContainEqual(expect.objectContaining({ to: changed }))
  })

  it('salva a comissão no perfil de quem atende', async () => {
    const id = clinic('a').professional
    expect((await put('owner-a', 'a', id, professional({ commissionBps: 1550 }))).statusCode).toBe(
      200,
    )
    const view = await app.inject({
      url: '/clinics/' + clinic('a').id + '/team',
      headers: as('owner-a'),
    })
    expect(view.json().professionals).toContainEqual(
      expect.objectContaining({ id, attends: true, commissionBps: 1550 }),
    )
  })

  it('runs the dashboard, reports and finance queries over local-day ranges', async () => {
    const base = `/clinics/${clinic('a').id}`
    const urls = [
      `${base}/dashboard`,
      `${base}/reports?from=2026-11-01&to=2026-12-31`,
      `${base}/finance?month=2026-12`,
      `${base}/finance/team/00000000-0000-4000-8000-000000000000/appointments?month=2026-12`,
    ]
    for (const url of urls) {
      const response = await app.inject({ url, headers: as('owner-a') })
      expect(response.statusCode, url).toBe(200)
    }
  })
})
