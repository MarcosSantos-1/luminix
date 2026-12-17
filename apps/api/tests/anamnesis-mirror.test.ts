import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'

// A ficha preenchida pela equipe e a da cliente são a mesma, vista dos dois lados.
let db: PGlite
let connection: SqlConnection
let clinic: string
let slug: string

const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=='
const staffAnswers = {
  sex: 'female',
  birthDate: '1992-04-10',
  allergies: 'yes',
  allergiesDetails: 'látex',
  cosmeticAllergy: 'no',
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

const staff = (method: 'GET' | 'POST' | 'PUT', path: string, payload?: object) =>
  call('dona', method, `/clinics/${clinic}/${path}`, payload)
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
    await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', ['dona'])
  ).rows[0].identity_id
  clinic = String(
    (
      await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
        identity,
        'Studio Espelho',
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
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone,
       public_enabled, anamnesis_level)
     VALUES ($1, 'Dona', 'dona@example.com', '+5511999999999', true, 1)`,
    [clinic],
  )
  await db.exec('SET ROLE luminix_api')
  await call('ana', 'PUT', '/client/me', {
    name: 'Ana Espelho',
    email: 'ana@example.com',
    phone: '(11) 98888-7777',
  })
})

afterAll(async () => {
  await db.close()
})

describe('ficha espelhada entre a equipe e a cliente', () => {
  let client: string

  it('cria a cliente e a ficha juntas, ou nenhuma das duas', async () => {
    const count = async () =>
      Number(
        (await asOwner(() => sql('SELECT count(*)::int AS n FROM luminix.clinic_clients')))[0]!.n,
      )
    const base = { name: 'Ana Espelho', phone: '+5511988887777', whatsappOptIn: true }
    const before = await count()
    // Health answers need the client's confirmation: without it nothing is created.
    const unconfirmed = await staff('POST', 'clients', {
      ...base,
      anamnesis: { level: 1, answers: { allergies: 'yes' } },
    })
    expect(unconfirmed.statusCode).toBe(400)
    expect(await count()).toBe(before)
    // The record is optional and may be partial: what was answered is kept, the rest stays empty.
    const partial = await staff('POST', 'clients', {
      name: 'Bia Parcial',
      phone: '+5511966554433',
      anamnesis: { level: 1, consent: true, answers: { sex: 'female', allergies: 'no' } },
    })
    expect(partial.json()).toBeTruthy()
    expect(partial.statusCode, partial.body).toBe(201)
    const partialDetail = (await staff('GET', `clients/${partial.json().client.id}`)).json()
    expect(partialDetail.anamnesis.record.answers).toEqual({ sex: 'female', allergies: 'no' })
    expect(await count()).toBe(before + 1)
    // Without any answer there is no record at all, and the client is still created.
    const bare = await staff('POST', 'clients', {
      name: 'Cris Sem Ficha',
      anamnesis: { level: 1, answers: {} },
    })
    expect(bare.statusCode).toBe(201)
    expect(bare.json().anamnesis).toBeNull()

    const created = await staff('POST', 'clients', {
      ...base,
      anamnesis: { level: 1, consent: true, answers: staffAnswers, photo },
    })
    expect(created.statusCode).toBe(201)
    client = created.json().client.id
    // Sexo e nascimento da ficha completa viram os do cadastro.
    expect(created.json().client).toMatchObject({ sex: 'female' })
    expect(String(created.json().client.birth_date).slice(0, 10)).toBe('1992-04-10')
    const detail = (await staff('GET', `clients/${client}`)).json()
    expect(detail.anamnesis.record.answers).toMatchObject({ allergies: 'yes' })
  })

  it('a cliente entra pelo convite e já encontra o que a equipe respondeu', async () => {
    const invite = (await staff('POST', `clients/${client}/invite`, {})).json().url as string
    const token = invite.slice(invite.lastIndexOf('/') + 1)
    const accepted = await call('ana', 'POST', `/client/invites/${token}/accept`, {
      shareAnamnesis: false,
    })
    expect(accepted.statusCode).toBe(200)
    const me = (await call('ana', 'GET', '/client/me')).json()
    expect(me.spaces[0].ownAnamnesis.answers).toMatchObject(staffAnswers)
    // A foto que a equipe registrou também acompanha; sem ela a cliente só precisaria dela.
    expect(me.spaces[0].ownPhoto).toBe(photo)
  })

  it('o que a equipe muda depois chega à cliente, e o que ela responde aparece para a equipe', async () => {
    const changed = await staff('PUT', `clients/${client}/anamnesis`, {
      level: 1,
      consent: true,
      answers: { ...staffAnswers, cosmeticAllergy: 'yes' },
    })
    expect(changed.statusCode).toBe(200)
    let me = (await call('ana', 'GET', '/client/me')).json()
    expect(me.spaces[0].ownAnamnesis.answers.cosmeticAllergy).toBe('yes')

    const own = await call('ana', 'PUT', `/client/spaces/${slug}/anamnesis`, {
      level: 1,
      photo,
      consent: true,
      answers: { ...staffAnswers, allergies: 'no', cosmeticAllergy: 'yes' },
    })
    expect(own.statusCode).toBe(200)
    const detail = (await staff('GET', `clients/${client}`)).json()
    expect(detail.anamnesis.record.answers.allergies).toBe('no')
    me = (await call('ana', 'GET', '/client/me')).json()
    expect(me.spaces[0].ownAnamnesis.answers.allergies).toBe('no')
  })

  it('ficha compartilhada: a equipe só completa o que falta, sem mudar respostas da cliente', async () => {
    await asOwner(() =>
      sql(
        `UPDATE luminix.clinic_clients SET anamnesis_shared = true, client_anamnesis = NULL
          WHERE id = $1`,
        [client],
      ),
    )
    await asOwner(() =>
      sql(
        `UPDATE luminix.client_profiles
            SET anamnesis = jsonb_build_object('version', 2, 'level', 1,
              'answeredAt', now()::text, 'answers', jsonb_build_object(
                'sex', 'female', 'birthDate', '1992-04-10', 'allergies', 'no'))`,
      ),
    )
    await staff('PUT', `clients/${client}/anamnesis`, {
      level: 1,
      consent: true,
      answers: { ...staffAnswers, allergies: 'yes', cosmeticAllergy: 'yes' },
    })
    const me = (await call('ana', 'GET', '/client/me')).json()
    // allergies continua o da cliente; cosmeticAllergy, que faltava, veio da equipe.
    expect(me.profile.anamnesis.answers).toMatchObject({ allergies: 'no', cosmeticAllergy: 'yes' })
  })
})
