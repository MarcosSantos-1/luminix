/**
 * Testes reais do motor em dois espaços FICTÍCIOS (só enquanto não há clientes: AGENTS.md).
 * Cria os espaços uma vez, ligados ao login indicado, e gera as peças pela própria API.
 * Repetir não paga de novo: cada teste tem uma chave fixa.
 *
 *   pnpm --filter @luminix/api marketing:demo --owner=<identity uuid> --only=1,2 --out=<pasta>
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { loadEnvFile } from 'node:process'
import pg from 'pg'

import { buildApp } from '../../src/app.js'
import { marketingConfig } from '../../src/modules/marketing/engine/config.js'
import { createOpenAi } from '../../src/modules/marketing/engine/openai.js'
import { r2MarketingStorage } from '../../src/modules/marketing/engine/storage.js'
import { processNext } from '../../src/modules/marketing/engine/worker.js'
import { createDatabasePool } from '../../src/shared/database/pool.js'

if (existsSync('.env')) loadEnvFile('.env')
const argument = (name: string) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3)
const owner = argument('owner')
const out = argument('out')
if (!owner || !out) throw new Error('Use --owner=<identity uuid> --out=<folder>')
const only = argument('only')?.split(',').map(Number)

const spaces = {
  aurora: {
    slug: 'demo-aurora',
    name: 'Aurora Lume Estética',
    kind: 'clinica',
    theme: 'esmeralda',
    whatsapp: '+5511912345678',
    instagram: 'auroralume.demo',
    services: [
      ['Limpeza de pele', 'Facial', 16000, 70],
      ['Drenagem linfática', 'Corporal', 14000, 60],
      ['Depilação a laser', 'Depilação', 19000, 40],
    ],
  },
  corvo: {
    slug: 'demo-corvo',
    name: 'Corvo Tattoo Club',
    kind: 'studio',
    theme: 'grafite',
    whatsapp: '+5511987654321',
    instagram: 'corvotattoo.demo',
    services: [
      ['Tatuagem fine line', 'Tatuagem', 35000, 120],
      ['Flash tattoo', 'Tatuagem', 22000, 60],
      ['Piercing', 'Piercing', 9000, 30],
    ],
  },
} as const

const direct = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED })
await direct.connect()

async function ensureSpace(space: (typeof spaces)[keyof typeof spaces]) {
  const found = await direct.query('SELECT id FROM luminix.clinics WHERE slug = $1', [space.slug])
  if (found.rows[0]) return String(found.rows[0].id)
  await direct.query('BEGIN')
  const id = String((await direct.query('SELECT gen_random_uuid() AS id')).rows[0].id)
  await direct.query("SELECT set_config('luminix.clinic_id', $1, true)", [id])
  await direct.query(
    "INSERT INTO luminix.clinics (id, name, slug, status, space_kind) VALUES ($1, $2, $3, 'active', $4)",
    [id, space.name, space.slug, space.kind],
  )
  await direct.query('SELECT luminix.ensure_clinic_roles($1)', [id])
  await direct.query(
    `INSERT INTO luminix.roles (clinic_id, name) VALUES ($1, 'owner') ON CONFLICT DO NOTHING`,
    [id],
  )
  const role = (
    await direct.query("SELECT id FROM luminix.roles WHERE clinic_id = $1 AND name = 'owner'", [id])
  ).rows[0].id
  // Same permissions as an existing owner.
  await direct.query(
    `INSERT INTO luminix.role_permissions (clinic_id, role_id, permission_code)
     SELECT $1, $2, p.permission_code FROM luminix.role_permissions p
       JOIN luminix.roles r ON r.id = p.role_id
       JOIN luminix.clinic_memberships m ON m.role_id = r.id
      WHERE m.identity_id = $3 AND r.name = 'owner'
     ON CONFLICT DO NOTHING`,
    [id, role, owner],
  )
  await direct.query(
    'INSERT INTO luminix.clinic_memberships (clinic_id, identity_id, role_id) VALUES ($1, $2, $3)',
    [id, owner, role],
  )
  await direct.query(
    `INSERT INTO luminix.clinic_settings (clinic_id, theme) VALUES ($1, $2)
     ON CONFLICT (clinic_id) DO UPDATE SET theme = EXCLUDED.theme`,
    [id, space.theme],
  )
  await direct.query(
    `INSERT INTO luminix.clinic_profiles (clinic_id, owner_name, contact_email, contact_phone,
       whatsapp_phone, instagram) VALUES ($1, 'Pessoa Fictícia', 'demo@example.com', $2, $2, $3)`,
    [id, space.whatsapp, space.instagram],
  )
  for (const [name, category, price, minutes] of space.services)
    await direct.query(
      `INSERT INTO luminix.services (clinic_id, name, category, price_cents, duration_minutes)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, name, category, price, minutes],
    )
  await direct.query('COMMIT')
  return id
}

const ids = { aurora: await ensureSpace(spaces.aurora), corvo: await ensureSpace(spaces.corvo) }
const serviceId = async (space: keyof typeof ids, name: string) =>
  String(
    (
      await direct.query('SELECT id FROM luminix.services WHERE clinic_id = $1 AND name = $2', [
        ids[space],
        name,
      ])
    ).rows[0].id,
  )

const uid = String(
  (await direct.query('SELECT firebase_uid FROM luminix.identities WHERE id = $1', [owner])).rows[0]
    .firebase_uid,
)

const key = (label: string) => {
  const h = createHash('sha256').update(`marketing-demo-${label}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

const tests = [
  {
    n: 1,
    // Nova chave: a primeira geração saiu com a pessoa pequena demais no recorte.
    revision: 'b',
    space: 'aurora' as const,
    service: 'Limpeza de pele',
    body: {
      objective: 'service',
      formats: ['portrait'],
      family: 'bold_editorial',
      instructions: 'Divulgar a limpeza de pele como um momento de cuidado, com cara de revista.',
    },
  },
  {
    n: 2,
    space: 'aurora' as const,
    service: 'Drenagem linfática',
    body: {
      objective: 'promotion',
      formats: ['square'],
      family: 'commercial_impact',
      priceCents: 9990,
      validUntil: '2026-12-31',
      showContact: true,
      instructions: 'Preço especial de fim de ano.',
    },
  },
  {
    n: 3,
    space: 'aurora' as const,
    service: null,
    body: {
      objective: 'seasonal',
      formats: ['portrait'],
      family: 'seasonal_campaign',
      occasion: 'Natal',
      mode: 'integral',
      instructions: 'Mensagem afetuosa de Natal para quem frequenta o espaço, sem oferta.',
    },
  },
  {
    n: 4,
    space: 'corvo' as const,
    service: 'Flash tattoo',
    body: {
      objective: 'booking',
      formats: ['portrait'],
      showPrice: true,
      showContact: true,
      eventDate: '2026-12-19',
      instructions: 'Flash day: desenhos prontos, por ordem de chegada. Estética alternativa.',
    },
  },
  {
    n: 5,
    space: 'aurora' as const,
    service: 'Depilação a laser',
    body: {
      objective: 'booking',
      formats: ['banner'],
      eventDate: '2026-12-12',
      instructions: 'Dia de depilação a laser com agenda aberta.',
    },
  },
  {
    // Campanha completa: o story e o banner partem da imagem da peça principal.
    n: 6,
    space: 'corvo' as const,
    service: 'Tatuagem fine line',
    body: {
      objective: 'service',
      formats: ['portrait', 'story', 'banner'],
      family: 'urban_alternative',
      instructions: 'Campanha de fine line: traço fino, delicado, com atitude.',
    },
  },
]

const database = createDatabasePool({
  ...process.env,
  DATABASE_URL: process.env.DATABASE_URL_RUNTIME,
})
const config = marketingConfig()
const ai = createOpenAi(config.apiKey)
const storage = r2MarketingStorage
const app = await buildApp(
  {},
  {
    database,
    tenantPool: database,
    // Local script only: the request is made in-process, no server is listening.
    verifyToken: async () => ({ uid }),
    marketing: { config, ai, storage },
  },
)
const headers = { authorization: 'Bearer local-demo' }

for (const test of tests.filter((item) => !only || only.includes(item.n))) {
  const response = await app.inject({
    method: 'POST',
    url: `/clinics/${ids[test.space]}/marketing/ai/campaigns`,
    headers,
    payload: {
      requestKey: key(`${test.n}${'revision' in test ? test.revision : ''}`),
      ...(test.service ? { serviceId: await serviceId(test.space, test.service) } : {}),
      ...test.body,
    },
  })
  console.log(`teste ${test.n}: ${response.statusCode} ${response.body}`)
}

// --recompose: monta de novo as peças prontas (mesma imagem paga), após ajustes no compositor.
if (process.argv.includes('--recompose'))
  for (const test of tests.filter((item) => !only || only.includes(item.n))) {
    const { rows } = await direct.query(
      `SELECT g.id, g.version FROM luminix.marketing_generations g
         JOIN luminix.marketing_campaigns c ON c.id = g.campaign_id
        WHERE c.clinic_id = $1 AND c.request_key = $2 AND g.composition->>'typeset' = 'true'`,
      [ids[test.space], key(`${test.n}${'revision' in test ? test.revision : ''}`)],
    )
    for (const row of rows) {
      const response = await app.inject({
        method: 'PUT',
        url: `/clinics/${ids[test.space]}/marketing/ai/generations/${row.id}`,
        headers,
        payload: { version: row.version },
      })
      console.log(`recompor ${test.n}: ${response.statusCode}`)
    }
  }

const log = {
  info: (value: object) => console.log(JSON.stringify(value)),
  warn: (value: object) => console.log(JSON.stringify(value)),
}
while (await processNext({ pool: database, ai, storage, config, log: log as never })) continue

await mkdir(out, { recursive: true })
for (const test of tests.filter((item) => !only || only.includes(item.n))) {
  const { rows } = await direct.query(
    `SELECT g.id, g.format, g.mode, g.status, g.family, g.cost_usd, g.final_key, g.retries,
            g.error_code, g.reference_ids, g.quality, g.direction->'copy' AS copy, g.prompt
       FROM luminix.marketing_generations g
       JOIN luminix.marketing_campaigns c ON c.id = g.campaign_id
      WHERE c.clinic_id = $1 AND c.request_key = $2`,
    [ids[test.space], key(`${test.n}${'revision' in test ? test.revision : ''}`)],
  )
  for (const row of rows) {
    if (row.final_key)
      await writeFile(`${out}/teste${test.n}-${row.format}.jpg`, await storage.get(row.final_key))
    await writeFile(`${out}/teste${test.n}-${row.format}.json`, JSON.stringify(row, null, 2))
    console.log(
      `teste ${test.n} ${row.format}: ${row.status} modo=${row.mode} família=${row.family} US$ ${row.cost_usd} tentativas extras=${row.retries} erro=${row.error_code ?? '-'}`,
    )
    console.log('  revisão:', JSON.stringify(row.quality?.review?.scores), row.quality?.issues)
  }
}
const spent = await direct.query(
  'SELECT purpose, model, count(*), sum(cost_usd) AS usd, sum(input_tokens) AS input, sum(output_tokens) AS output FROM luminix.marketing_ai_usage GROUP BY 1, 2 ORDER BY 1',
)
console.log(spent.rows)
await app.close()
await database.end()
await direct.end()
