import { expect, it, vi } from 'vitest'
import { clientChip } from '../src/modules/whatsapp/zapster.js'

const chip = { token: 'synthetic-token', instanceId: 'chip-instance', hook: 'c'.repeat(32) }
const clinic = '00000000-0000-0000-0000-000000000001'
const identity = '00000000-0000-0000-0000-000000000002'

it('stays off without the secret and serves any client of a space with it', () => {
  expect(clientChip({})).toBeUndefined()
  expect(() => clientChip({ WHATSAPP_CLIENT_CHIP: '{' })).toThrow('client chip')
  expect(() => clientChip({ WHATSAPP_CLIENT_CHIP: '{}' })).toThrow('Zapster')
  const space = clientChip({ WHATSAPP_CLIENT_CHIP: JSON.stringify(chip) })!.channelFor(
    clinic,
    identity,
  )
  expect(space).toMatchObject({ shared: true, open: true, clinicId: clinic })
  expect(space.official).toBeUndefined()
})

it('answers a client from the second chip, once, in place of the official number', async () => {
  const { default: Fastify } = await import('fastify')
  const { whatsappRoutes } = await import('../src/modules/whatsapp/routes.js')
  vi.stubEnv('WHATSAPP_CLIENT_CHIP', JSON.stringify(chip))
  vi.stubEnv('FLY_PROCESS_GROUP', 'app')
  const references = new Set<unknown>()
  const db = {
    async query(sql: string, values?: unknown[]) {
      if (sql.includes('whatsapp_enabled_clinics'))
        return { rows: [{ clinic_id: clinic, identity_id: identity }] }
      if (!sql.includes('claim_whatsapp_dispatch')) return { rows: [] }
      const claimed = !references.has(values?.[0])
      references.add(values?.[0])
      return { rows: [{ claimed }] }
    },
  }
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', send)
  const app = Fastify()
  try {
    whatsappRoutes(
      app,
      db,
      {
        connect: async () => {
          throw new Error('No tenant data in this test')
        },
      },
      async () => null,
    )
    await new Promise((resolve) => setImmediate(resolve))
    const post = (hook: string) =>
      app.inject({
        method: 'POST',
        url: '/webhooks/zapster/' + hook,
        payload: {
          type: 'message.received',
          data: {
            id: 'm1',
            sender: { id: '5511911112222' },
            recipient: { type: 'chat' },
            content: { text: 'Oi' },
          },
        },
      })
    expect((await post('x'.repeat(32))).statusCode).toBe(401)
    expect((await post(chip.hook)).statusCode).toBe(204)
    // A redelivered webhook does not answer again.
    expect((await post(chip.hook)).statusCode).toBe(204)
    expect(send).toHaveBeenCalledTimes(1)
    const body = JSON.parse(String(send.mock.calls[0]![1]?.body))
    expect(body).toMatchObject({ instance_id: chip.instanceId, recipient: '5511911112222' })
  } finally {
    await app.close()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  }
})
