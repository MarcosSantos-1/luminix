import { createHmac } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { cloud, cloudBody, phoneKey } from '../src/modules/whatsapp/cloud.js'
import { channels } from '../src/modules/whatsapp/provider.js'
import { incoming } from '../src/modules/whatsapp/routes.js'

it('accepts only inbound direct conversations', () => {
  const message = {
    id: 'abc',
    fromMe: false,
    chatid: '5511987654321@s.whatsapp.net',
    text: 'Horários',
  }
  const event = { EventType: 'messages', message }
  expect(incoming(event)?.number).toBe('5511987654321')
  for (const change of [
    { fromMe: true },
    { isGroup: true },
    { wasSentByApi: true },
    { chatid: '123@g.us' },
  ])
    expect(incoming({ ...event, message: { ...message, ...change } })).toBeNull()
})
it('uses the configured origin and instance credential for a permitted image recipient', async () => {
  const token = 'synthetic-instance-token'
  const phones = ['5511987654321']
  const channel = channels({
    UAZAPI_ORIGIN: 'https://test.invalid',
    UAZAPI_CHANNELS: JSON.stringify([{ token, phones }]),
  })[0]!
  const fetcher = vi.fn(async () => new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', fetcher)
  try {
    await expect(channel.send({ number: '5511000000000', text: 'test' }, 'k')).rejects.toThrow()
    await channel.send(
      { number: phones[0]!, text: 'test', imageUrl: 'https://media.invalid/file' },
      'k',
    )
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(
      new URL('https://test.invalid/send/media'),
      expect.objectContaining({
        redirect: 'error',
        headers: { token, 'content-type': 'application/json' },
      }),
    )
  } finally {
    vi.unstubAllGlobals()
  }
})

it('authenticates support callbacks, ignores a forged base URL and consumes replays once', async () => {
  const { default: Fastify } = await import('fastify')
  const { whatsappRoutes } = await import('../src/modules/whatsapp/routes.js')
  const app = Fastify()
  const token = 'synthetic-support-token'
  const number = '5511987654321'
  vi.stubEnv('UAZAPI_CHANNELS', JSON.stringify([{ token, phones: [number] }]))
  vi.stubEnv('UAZAPI_ORIGIN', 'https://test.invalid')
  const references = new Set<unknown>()
  const db = {
    async query(sql: string, values?: unknown[]) {
      if (!sql.includes('claim_whatsapp_dispatch')) return { rows: [] }
      const key = values?.[0]
      const claimed = !references.has(key)
      references.add(key)
      return { rows: [{ claimed }] }
    },
  }
  const send = vi.fn(async () => new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', send)
  try {
    whatsappRoutes(
      app,
      db,
      {
        connect: async () => {
          throw new Error('Support accessed tenant data')
        },
      },
      async () => null,
    )
    const event = {
      token,
      EventType: 'messages',
      BaseUrl: 'https://wrong.invalid',
      message: { id: 'm1', fromMe: false, text: 'Stripe', chatid: number + '@s.whatsapp.net' },
    }
    const post = (payload: typeof event) =>
      app.inject({ method: 'POST', url: '/webhooks/uazapi', payload })
    expect((await post({ ...event, token: 'wrong' })).statusCode).toBe(401)
    expect((await post(event)).statusCode).toBe(204)
    expect((await post(event)).statusCode).toBe(204)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(new URL('https://test.invalid/send/text'), expect.anything())
  } finally {
    await app.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it('builds approved templates and matches Brazilian numbers with or without the ninth digit', () => {
  expect(phoneKey('5511987654321')).toBe(phoneKey('551187654321'))
  expect(
    cloudBody({
      number: '5511987654321',
      text: 'x',
      template: { name: 'lembrete_atendimento', params: ['Espaço\nA', '09/12'] },
    }),
  ).toMatchObject({
    type: 'template',
    template: {
      name: 'lembrete_atendimento',
      components: [{ type: 'body', parameters: [{ text: 'Espaço A' }, { text: '09/12' }] }],
    },
  })
  expect(cloud({})).toBeUndefined()
  expect(() => cloud({ WHATSAPP_CLOUD_TOKEN: 't' })).toThrow()
})

it('answers only signed Meta callbacks from pilot phones, once', async () => {
  const { default: Fastify } = await import('fastify')
  const { whatsappRoutes } = await import('../src/modules/whatsapp/routes.js')
  const app = Fastify()
  const id = '00000000-0000-4000-8000-000000000001'
  const env = {
    WHATSAPP_CLOUD_TOKEN: 'synthetic-token',
    WHATSAPP_CLOUD_PHONE_ID: '123',
    WHATSAPP_APP_SECRET: 'synthetic-app-secret',
    WHATSAPP_VERIFY_TOKEN: 'synthetic-verify-token',
    WHATSAPP_CLOUD_CLINICS: JSON.stringify([
      { clinicId: id, identityId: id, phones: ['5511987654321'] },
    ]),
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  const references = new Set<unknown>()
  const db = {
    async query(sql: string, values?: unknown[]) {
      if (!sql.includes('claim_whatsapp_dispatch')) return { rows: [] }
      const claimed = !references.has(values?.[0])
      references.add(values?.[0])
      return { rows: [{ claimed }] }
    },
  }
  const send = vi.fn(async () => new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', send)
  try {
    whatsappRoutes(
      app,
      db,
      {
        connect: async () => {
          throw new Error('Inbound message accessed tenant data')
        },
      },
      async () => null,
    )
    const post = (from: string, secret = env.WHATSAPP_APP_SECRET) => {
      const payload = JSON.stringify({
        entry: [
          {
            changes: [
              {
                value: {
                  metadata: { phone_number_id: '123' },
                  messages: [{ id: 'wamid.' + from, from, text: { body: 'Olá' } }],
                },
              },
            ],
          },
        ],
      })
      const signature = 'sha256=' + createHmac('sha256', secret).update(payload).digest('hex')
      return app.inject({
        method: 'POST',
        url: '/webhooks/meta',
        headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
        payload,
      })
    }
    const verify = await app.inject({
      url: '/webhooks/meta?hub.mode=subscribe&hub.challenge=42&hub.verify_token=synthetic-verify-token',
    })
    expect(verify.body).toBe('42')
    expect((await post('551187654321', 'wrong')).statusCode).toBe(401)
    expect((await post('5511900000000')).statusCode).toBe(200)
    expect(send).not.toHaveBeenCalled()
    expect((await post('551187654321')).statusCode).toBe(200)
    expect((await post('551187654321')).statusCode).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
  } finally {
    await app.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it('answers support with AI until a person takes over the chat', async () => {
  const { default: Fastify } = await import('fastify')
  const { whatsappRoutes } = await import('../src/modules/whatsapp/routes.js')
  const app = Fastify()
  const token = 'synthetic-support-token'
  const number = '5511987654321'
  vi.stubEnv('UAZAPI_CHANNELS', JSON.stringify([{ token, phones: [number] }]))
  vi.stubEnv('UAZAPI_ORIGIN', 'https://test.invalid')
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-key')
  const paused = new Set<unknown>()
  const db = {
    async query(sql: string, values?: unknown[]) {
      if (sql.includes('pause_whatsapp_chat')) paused.add(values?.[0])
      if (sql.includes('whatsapp_chat_paused'))
        return { rows: [{ paused: paused.has(values?.[0]) }] }
      if (sql.includes('whatsapp_support_context')) return { rows: [] }
      return { rows: [{ claimed: true }] }
    },
  }
  const sent: string[] = []
  vi.stubGlobal('fetch', async (url: unknown, init: { body: string }) => {
    if (!String(url).includes('openai')) {
      sent.push(JSON.parse(init.body).text)
      return new Response(null, { status: 200 })
    }
    const text = JSON.stringify({
      messages: ['São 12 dias grátis.', 'Quer que eu explique como começar?'],
      handoff: false,
    })
    return Response.json({
      output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    })
  })
  try {
    whatsappRoutes(app, db, { connect: async () => Promise.reject(new Error()) }, async () => null)
    const post = (id: string, fromMe: boolean) =>
      app.inject({
        method: 'POST',
        url: '/webhooks/uazapi',
        payload: {
          token,
          EventType: 'messages',
          message: { id, fromMe, text: 'teste', chatid: number + '@s.whatsapp.net' },
        },
      })
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await post('1', false)
    // Answered at a person's pace: nothing goes out at once.
    expect(sent).toEqual([])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent).toEqual(['São 12 dias grátis.', 'Quer que eu explique como começar?'])
    await post('2', true)
    await post('3', false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent).toHaveLength(2)
  } finally {
    vi.useRealTimers()
    await app.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it('receives and answers through Zapster only on the secret address', async () => {
  const { default: Fastify } = await import('fastify')
  const { whatsappRoutes } = await import('../src/modules/whatsapp/routes.js')
  const app = Fastify()
  const hook = 'synthetic-hook-secret-0123456789abcdef'
  const number = '5511987654321'
  vi.stubEnv(
    'ZAPSTER_CHANNELS',
    JSON.stringify([{ token: 't', instanceId: 'i', hook, phones: [number] }]),
  )
  const send = vi.fn(async () => new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', send)
  const db = { query: async () => ({ rows: [{ claimed: true }] }) }
  try {
    whatsappRoutes(app, db, { connect: async () => Promise.reject(new Error()) }, async () => null)
    const payload = {
      type: 'message.received',
      data: {
        id: 'z1',
        sender: { id: '551187654321' },
        recipient: { type: 'chat' },
        content: { text: 'Oi' },
      },
    }
    const post = (path: string) =>
      app.inject({ method: 'POST', url: '/webhooks/zapster/' + path, payload })
    expect((await post('wrong')).statusCode).toBe(401)
    expect((await post(hook)).statusCode).toBe(204)
    expect(send).toHaveBeenCalledWith(
      'https://api.zapsterapi.com/v1/wa/messages',
      expect.objectContaining({ body: expect.stringContaining('"recipient":"' + number + '"') }),
    )
  } finally {
    await app.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it('keeps support answers short and paced like a person', async () => {
  const { cleanParts } = await import('../src/modules/whatsapp/support-ai.js')
  const { humanPace } = await import('../src/modules/whatsapp/human.js')
  expect(cleanParts(['  oi ', '', 3, 'b', 'c', 'd'])).toEqual(['oi', 'b', 'c'])
  expect(cleanParts('texto')).toEqual([])
  expect(cleanParts(['Abra **Agenda** > **“Horários”**'])).toEqual(['Abra *Agenda* > *“Horários”*'])
  expect(cleanParts(['x'.repeat(2000)])[0]).toHaveLength(900)
  const low = humanPace(() => 0)
  const high = humanPace(() => 1)
  // Short texts still "type" for a few seconds; long ones are capped.
  expect(low.typing('ok')).toBe(2400)
  expect(high.typing('x'.repeat(5000))).toBe(16800)
  expect(low.typing('x'.repeat(200))).toBeLessThan(high.typing('x'.repeat(200)))
  expect(low.read()).toBeGreaterThanOrEqual(1500)
})

it('remembers the support chat for every machine and caps it per hour', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { applyMigrations } = await import('../src/shared/database/migrations.js')
  const db = new PGlite()
  await applyMigrations({
    async query(text, values) {
      if (values) return db.query(text, values)
      const results = await db.exec(text)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  })
  const chat = 'a'.repeat(64)
  const add = (role: string, body: string) =>
    db.query('SELECT luminix.add_whatsapp_support_turn($1, $2, $3)', [chat, role, body])
  await add('person', 'Como agendo?')
  await add('support', 'Pelo Novo agendamento.')
  const context = await db.query<{ role: string; body: string; sent_last_hour: number }>(
    'SELECT * FROM luminix.whatsapp_support_context($1)',
    [chat],
  )
  expect(context.rows.map((row) => row.role)).toEqual(['person', 'support'])
  expect(context.rows[0]!.sent_last_hour).toBe(1)
  await db.query(
    "UPDATE luminix.whatsapp_support_turns SET created_at = now() - interval '7 hours'",
  )
  await add('person', 'Oi')
  const fresh = await db.query('SELECT * FROM luminix.whatsapp_support_context($1)', [chat])
  // Old turns are dropped on the next write.
  expect(fresh.rows).toHaveLength(1)
  await db.close()
}, 60_000)

it('marks as read and shows typing on Zapster', async () => {
  const { zapster } = await import('../src/modules/whatsapp/zapster.js')
  const calls: { url: string; method: string; body: Record<string, unknown> }[] = []
  vi.stubGlobal('fetch', async (url: unknown, init: { method: string; body: string }) => {
    calls.push({ url: String(url), method: init.method, body: JSON.parse(init.body) })
    return new Response(null, { status: 204 })
  })
  try {
    const [support] = zapster({
      ZAPSTER_CHANNELS: JSON.stringify([
        { token: 't', instanceId: 'inst1', hook: 'h'.repeat(32), phones: [] },
      ]),
    })
    await support!.markRead!('msg 1')
    await support!.typing!('5511987654321')
    expect(calls).toEqual([
      {
        url: 'https://api.zapsterapi.com/v1/wa/messages/msg%201/read',
        method: 'POST',
        body: { instance_id: 'inst1' },
      },
      {
        url: 'https://api.zapsterapi.com/v1/wa/instances/inst1/presence',
        method: 'PATCH',
        body: {
          recipient: '5511987654321',
          status: 'typing',
          duration_strategy: 'until_next_message',
        },
      },
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})
