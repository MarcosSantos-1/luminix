import { expect, it, vi } from 'vitest'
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
