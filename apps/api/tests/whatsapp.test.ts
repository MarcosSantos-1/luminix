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
      return { rows: [{ claimed: true }] }
    },
  }
  const sent: string[] = []
  vi.stubGlobal('fetch', async (url: unknown, init: { body: string }) => {
    if (!String(url).includes('openai')) {
      sent.push(JSON.parse(init.body).text)
      return new Response(null, { status: 200 })
    }
    const text = JSON.stringify({ reply: 'São 12 dias grátis.', handoff: false })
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
    await post('1', false)
    await post('2', true)
    await post('3', false)
    expect(sent).toEqual(['São 12 dias grátis.'])
  } finally {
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
