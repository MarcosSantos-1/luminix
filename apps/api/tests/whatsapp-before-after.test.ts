import sharp from 'sharp'
import { expect, it, vi } from 'vitest'
import {
  DONE_TEXT,
  FIRST_TEXT,
  WAIT_TEXT,
  TITLE_TEXT,
  ownerPhoto,
  type BeforeAfterDeps,
} from '../src/modules/whatsapp/before-after.js'
import { artRequest } from '../src/modules/whatsapp/owner-art.js'
import { mediaFromZapster } from '../src/modules/whatsapp/zapster.js'
import type { Message } from '../src/modules/whatsapp/provider.js'

const number = '5511987654321'
const event = (content: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  type: 'message.received',
  data: { id: 'm1', sender: { id: number }, recipient: { type: 'chat' }, content, ...extra },
})

it('reads photos and other media from Zapster and leaves text to the text handler', () => {
  expect(
    mediaFromZapster(
      event({
        media: { url: 'https://cdn.test/a.jpg', mimetype: 'image/jpeg', caption: ' antes ' },
      }),
      [number],
    ),
  ).toMatchObject({ id: 'm1', number, url: 'https://cdn.test/a.jpg', caption: 'antes' })
  expect(
    mediaFromZapster(event({ url: 'https://cdn.test/b' }, { type: 'image' }), [number])?.url,
  ).toBe('https://cdn.test/b')
  expect(mediaFromZapster(event({ image: { link: 'https://cdn.test/c' } }), [number])?.url).toBe(
    'https://cdn.test/c',
  )
  // Audio, sticker or an unknown format: still answered (by support), never as a photo.
  expect(
    mediaFromZapster(event({ media: { url: 'https://cdn.test/v.ogg', mimetype: 'audio/ogg' } }), [
      number,
    ]),
  ).toMatchObject({ url: null })
  expect(mediaFromZapster(event({ text: 'Oi' }), [number])).toBeNull()
  expect(mediaFromZapster(event({ button_reply: { id: 'SIM' } }), [number])).toBeNull()
  expect(
    mediaFromZapster({ ...event({}), data: { ...event({}).data, recipient: { type: 'group' } } }, [
      number,
    ]),
  ).toBeNull()
  const timed = mediaFromZapster(event({}, { created_at: '2026-12-13T10:00:00Z' }), [number])
  expect(timed?.sentAt.toISOString()).toBe('2026-12-13T10:00:00.000Z')
})

it('keeps before/after requests away from the art engine', () => {
  expect(artRequest('quero montar uma imagem de antes e depois')).toBeNull()
  expect(artRequest('quero uma arte')).toBe('arte')
})

async function photoBytes(color: string) {
  return sharp({ create: { width: 300, height: 400, channels: 3, background: color } })
    .jpeg()
    .toBuffer()
}

function harness(settled: (count: number) => boolean) {
  const rows: {
    message_id: string
    clinic_id: string
    object_key: string
    used: boolean
    sent_at: unknown
  }[] = []
  const claims = new Set<string>()
  const files = new Map<string, Buffer>()
  const sent: { key: string; message: Message }[] = []
  const removed: string[] = []
  let sleeping = 0
  const waiters: (() => void)[] = []
  const deps: BeforeAfterDeps = {
    db: {
      async query(sql: string, values?: unknown[]) {
        const v = values ?? []
        if (sql.includes('claim_whatsapp_dispatch')) {
          const key = String(v[0])
          const claimed = !claims.has(key)
          claims.add(key)
          return { rows: [{ claimed }] }
        }
        if (sql.includes('add_whatsapp_photo'))
          rows.push({
            sent_at: v[4],
            message_id: String(v[1]),
            clinic_id: String(v[2]),
            object_key: String(v[3]),
            used: false,
          })
        if (sql.includes('pending_whatsapp_photos'))
          return {
            rows: rows
              .filter((r) => !r.used)
              .sort((a, b) => String(a.sent_at).localeCompare(String(b.sent_at))),
          }
        if (sql.includes('use_whatsapp_photos'))
          for (const r of rows) if ((v[1] as string[]).includes(r.message_id)) r.used = true
        return { rows: [] }
      },
    },
    pool: { connect: async () => Promise.reject(new Error('no database')) },
    brand: async () => ({
      name: 'Studio Teste',
      primary: '#c8135f',
      dark: '#2a0614',
      light: '#fdf6f8',
      logo: null,
    }),
    storage: {
      ready: () => true,
      put: async (key, body) => void files.set(key, body),
      publish: async () => undefined,
      get: async (key) => files.get(key)!,
      url: async (key) => 'https://signed.test/' + key,
      assemble: async () => undefined,
      remove: async (keys) => void removed.push(...keys),
    },
    log: { warn: vi.fn() } as unknown as BeforeAfterDeps['log'],
    download: async (url) => photoBytes(url.includes('before') ? '#aa3355' : '#33aa55'),
    pace: async () => undefined,
    send: async (key, message) => {
      if (claims.has(key)) return 'already_claimed'
      claims.add(key)
      sent.push({ key, message: typeof message === 'function' ? await message() : message })
      return 'accepted'
    },
    // Each handler waits until the test says every photo of the burst was saved.
    sleep: () =>
      new Promise<void>((resolve) => {
        sleeping += 1
        waiters.push(resolve)
        if (settled(sleeping)) for (const w of waiters.splice(0)) w()
      }),
  }
  return { deps, sent, removed, rows }
}

const space = {
  clinicId: '11111111-1111-4111-8111-111111111111',
  identityId: '22222222-2222-4222-8222-222222222222',
}
const photo = (id: string, url: string, minute: number) => ({
  id,
  number,
  url,
  caption: '',
  sentAt: new Date(Date.UTC(2026, 11, 13, 10, minute)),
})

it('builds one montage when two photos arrive together, in the order they were sent', async () => {
  const { deps, sent, removed, rows } = harness((n) => n === 2)
  // The "after" webhook lands first: the order still comes from WhatsApp's time.
  await Promise.all([
    ownerPhoto(deps, space, photo('B', 'https://cdn.test/after', 2)),
    ownerPhoto(deps, space, photo('A', 'https://cdn.test/before', 1)),
  ])
  expect(sent.map((s) => s.message.text)).toEqual([WAIT_TEXT, DONE_TEXT])
  expect(sent[1]!.message.imageUrl).toMatch(/^https:\/\/signed\.test\/.+-final\.jpg$/)
  expect(rows.every((r) => r.used)).toBe(true)
  // Only the montage stays: the client's original photos are removed.
  expect(removed).toHaveLength(2)
  expect(removed.every((key) => key.startsWith(space.clinicId + '/whatsapp/'))).toBe(true)
})

it('waits for the title after preparing the pair exactly once', async () => {
  const { deps, sent } = harness((n) => n === 2)
  const art = vi.fn(async () => ({ before: 'a', after: 'b' }))
  deps.prepare = art
  await Promise.all([
    ownerPhoto(deps, space, { ...photo('A', 'https://cdn.test/before', 1), caption: 'Limpeza' }),
    ownerPhoto(deps, space, photo('B', 'https://cdn.test/after', 2)),
  ])
  expect(sent.map((s) => s.message.text)).toEqual([TITLE_TEXT])
  expect(art).toHaveBeenCalledOnce()
  const [, before, after] = art.mock.calls[0] as unknown as [unknown, Buffer, Buffer]
  // The original photos go to the engine, in their order (before is the red one).
  const red = async (b: Buffer) => (await sharp(b).stats()).channels[0]!.mean > 120
  expect(await red(before)).toBe(true)
  expect(await red(after)).toBe(false)
})

it('does not send an unsolicited montage when photo preparation fails', async () => {
  const { deps, sent } = harness((n) => n === 2)
  deps.prepare = async () => {
    throw new Error('plan limit')
  }
  await Promise.all([
    ownerPhoto(deps, space, photo('A', 'https://cdn.test/before', 1)),
    ownerPhoto(deps, space, photo('B', 'https://cdn.test/after', 2)),
  ])
  expect(sent).toHaveLength(1)
  expect(sent[0]!.message.text).toContain('mandar as duas fotos')
  expect(sent[0]!.message.imageUrl).toBeUndefined()
})

it('never pairs a lone photo of an earlier try with a new one', async () => {
  const { deps, sent, rows } = harness(() => true)
  await ownerPhoto(deps, space, photo('OLD', 'https://cdn.test/after', 1))
  await ownerPhoto(deps, space, photo('NEW', 'https://cdn.test/before', 20))
  expect(sent.map((s) => s.message.text)).toEqual([FIRST_TEXT, FIRST_TEXT])
  expect(rows.find((r) => r.message_id === 'OLD')!.used).toBe(true)
})

it('asks for the second photo when only one arrives', async () => {
  const { deps, sent } = harness(() => true)
  await ownerPhoto(deps, space, photo('A', 'https://cdn.test/before', 1))
  expect(sent.map((s) => s.message.text)).toEqual([FIRST_TEXT])
})

it('answers a photo from someone who is not a space owner through support', async () => {
  const { default: Fastify } = await import('fastify')
  const { whatsappRoutes } = await import('../src/modules/whatsapp/routes.js')
  const app = Fastify()
  const hook = 'synthetic-hook-secret-0123456789abcdef'
  vi.stubEnv(
    'ZAPSTER_CHANNELS',
    JSON.stringify([{ token: 't', instanceId: 'i', hook, phones: [] }]),
  )
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-key')
  const asked: string[] = []
  const sent: string[] = []
  vi.stubGlobal('fetch', async (url: unknown, init: { body?: string }) => {
    if (String(url).includes('openai')) {
      asked.push(String(init.body))
      const text = JSON.stringify({
        messages: ['Recebi sua foto! O que você precisa?'],
        handoff: false,
      })
      return Response.json({
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
      })
    }
    if (String(url).endsWith('/messages')) sent.push(JSON.parse(init.body!).text)
    return new Response(null, { status: 204 })
  })
  const db = {
    async query(sql: string) {
      if (sql.includes('whatsapp_chat_paused')) return { rows: [{ paused: false }] }
      if (sql.includes('whatsapp_support_context')) return { rows: [] }
      return { rows: [{ claimed: true }] }
    },
  }
  try {
    whatsappRoutes(app, db, { connect: async () => Promise.reject(new Error()) }, async () => null)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/zapster/' + hook,
      payload: event({ media: { url: 'https://cdn.test/x.jpg', mimetype: 'image/jpeg' } }),
    })
    expect(response.statusCode).toBe(204)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked.join()).toContain('[A pessoa enviou uma foto]')
    expect(sent).toEqual(['Recebi sua foto! O que você precisa?'])
  } finally {
    vi.useRealTimers()
    await app.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it('pauses only for a while and e-mails the team when the AI hands a chat over', async () => {
  const { default: Fastify } = await import('fastify')
  const { whatsappRoutes, HANDOFF_MINUTES } = await import('../src/modules/whatsapp/routes.js')
  const app = Fastify()
  const hook = 'synthetic-hook-secret-0123456789abcdef'
  vi.stubEnv(
    'ZAPSTER_CHANNELS',
    JSON.stringify([{ token: 't', instanceId: 'i', hook, phones: [] }]),
  )
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-key')
  vi.stubEnv('RESEND_API_KEY', 'synthetic-resend')
  vi.stubEnv('EMAIL_FROM', 'Luminix <no-reply@test.invalid>')
  const emails: { to: string[]; subject: string; html: string }[] = []
  const sent: string[] = []
  vi.stubGlobal('fetch', async (url: unknown, init: { body?: string }) => {
    if (String(url).includes('zapster') && init.body) sent.push(init.body)
    if (String(url).includes('openai')) {
      const text = JSON.stringify({ messages: ['Vou chamar a equipe.'], handoff: true })
      return Response.json({
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
      })
    }
    if (String(url).includes('resend')) {
      emails.push(JSON.parse(init.body!))
      return Response.json({ id: 'e1' })
    }
    return new Response(null, { status: 204 })
  })
  const pauses: unknown[][] = []
  const db = {
    async query(sql: string, values?: unknown[]) {
      if (sql.includes('pause_whatsapp_chat')) pauses.push(values ?? [])
      if (sql.includes('whatsapp_chat_paused')) return { rows: [{ paused: false }] }
      if (sql.includes('whatsapp_support_context')) return { rows: [] }
      if (sql.includes('support_alert_email')) return { rows: [{ email: 'dono@test.invalid' }] }
      return { rows: [{ claimed: true }] }
    },
  }
  try {
    whatsappRoutes(app, db, { connect: async () => Promise.reject(new Error()) }, async () => null)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await app.inject({
      method: 'POST',
      url: '/webhooks/zapster/' + hook,
      payload: event({ text: 'Quero cancelar meu plano' }),
    })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(HANDOFF_MINUTES).toBe(30)
    expect(pauses).toEqual([[expect.any(String), 30]])
    expect(emails).toHaveLength(1)
    expect(emails[0]!.to).toEqual(['dono@test.invalid'])
    expect(emails[0]!.subject).toContain('(11) 98765-4321')
    expect(emails[0]!.html).toContain('Quero cancelar meu plano')
    expect(emails[0]!.html).toContain('https://wa.me/' + number)
    // The owner's personal phone hears it too, from the support number.
    const phoned = sent.filter((body) => body.includes('"recipient":"5511993005062"'))
    expect(phoned).toHaveLength(1)
    expect(phoned[0]).toContain('Quero cancelar meu plano')
  } finally {
    vi.useRealTimers()
    await app.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})
