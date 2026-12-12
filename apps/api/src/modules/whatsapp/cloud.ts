import { createHmac } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { matches, TemplateUnavailable, type Channel, type Message } from './provider.js'

// WhatsApp Cloud API (ADR-051): one shared number ("Luminix Agenda") sends for every space.
export type Cloud = {
  phoneId: string
  appSecret: string
  verifyToken: string
  channels: Channel[]
  /** An open channel for a space the database lists as enabled (no secret, no restart). */
  channelFor: (clinicId: string, identityId: string) => Channel
  reply: (message: Message) => Promise<void>
}

const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

// Meta may report a Brazilian mobile without the ninth digit.
export const phoneKey = (phone: string) => phone.replace(/^55(\d{2})9(\d{8})$/, '55$1$2')

const cut = (value: string, max: number) =>
  value.length > max ? value.slice(0, max - 1) + '…' : value

export function cloudBody({ number, text, imageUrl, template, buttons, list }: Message) {
  const base = { messaging_product: 'whatsapp', to: number }
  // Inside the conversation window: the platform's own pick list and reply buttons.
  if (!template && !imageUrl && list?.rows.length)
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: cut(text, 1024) },
        action: {
          button: cut(list.button, 20),
          sections: [
            {
              rows: list.rows.slice(0, 10).map((row) => ({
                id: cut(row.id, 200),
                title: cut(row.title, 24),
                ...(row.description && { description: cut(row.description, 72) }),
              })),
            },
          ],
        },
      },
    }
  if (!template && !imageUrl && buttons?.length)
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: cut(text, 1024) },
        action: {
          buttons: buttons.slice(0, 3).map((b) => ({
            type: 'reply',
            reply: { id: cut(b.id, 256), title: cut(b.label, 20) },
          })),
        },
      },
    }
  if (!template)
    return imageUrl
      ? { ...base, type: 'image', image: { link: imageUrl, caption: text } }
      : { ...base, type: 'text', text: { body: text } }
  const header = imageUrl
    ? [{ type: 'header', parameters: [{ type: 'image', image: { link: imageUrl } }] }]
    : []
  // Template variables reject line breaks, tabs and long runs of spaces.
  const parameters = template.params.map((p) => ({
    type: 'text',
    text: p.replace(/\s+/g, ' ').trim(),
  }))
  return {
    ...base,
    type: 'template',
    template: {
      name: template.name,
      language: { code: 'pt_BR' },
      components: [
        ...header,
        { type: 'body', parameters },
        ...(template.url
          ? [
              {
                type: 'button',
                sub_type: 'url',
                index: '0',
                parameters: [{ type: 'text', text: template.url }],
              },
            ]
          : []),
      ],
    },
  }
}

type Entry = { clinicId: string; identityId: string; phones: string[]; open?: boolean }

export function cloud(env = process.env): Cloud | undefined {
  const {
    WHATSAPP_CLOUD_TOKEN: token,
    WHATSAPP_CLOUD_PHONE_ID: phoneId,
    WHATSAPP_APP_SECRET: appSecret,
    WHATSAPP_VERIFY_TOKEN: verifyToken,
  } = env
  if (!token && !phoneId) return undefined
  if (!token || !/^\d+$/.test(phoneId ?? '') || !appSecret || (verifyToken?.length ?? 0) < 16)
    throw new Error('Incomplete WhatsApp Cloud API configuration')
  const post = async (message: Message) => {
    const response = await fetch(`https://graph.facebook.com/v25.0/${phoneId}/messages`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(cloudBody(message)),
    })
    if (response.ok) {
      const body = (await response.json().catch(() => null)) as {
        messages?: { id?: string }[]
      } | null
      return body?.messages?.[0]?.id
    }
    const failure = (await response.json().catch(() => null)) as {
      error?: { code?: number }
    } | null
    const code = Number(failure?.error?.code)
    // 132xxx are Meta's template errors: the message did not go out.
    if (message.template && code >= 132000 && code < 133000) throw new TemplateUnavailable(code)
    throw new Error('WhatsApp submission failed')
  }
  let entries
  try {
    entries = JSON.parse(env.WHATSAPP_CLOUD_CLINICS || '[]')
  } catch {
    throw new Error('Invalid WhatsApp Cloud clinics JSON')
  }
  if (!Array.isArray(entries)) throw new Error('Invalid WhatsApp Cloud clinics')
  const make = ({ clinicId, identityId, phones, open }: Entry): Channel => ({
    official: true,
    clinicId,
    identityId,
    phones,
    open: open === true,
    async send(message) {
      if (open !== true && !phones.includes(message.number))
        throw new Error('Recipient outside pilot')
      return post(message)
    },
  })
  const seen = new Set<string>()
  const channels = entries.map((entry): Channel => {
    const { clinicId, identityId, phones, open } = entry
    if (
      !uuid.test(clinicId) ||
      !uuid.test(identityId) ||
      seen.has(clinicId) ||
      (open !== undefined && typeof open !== 'boolean') ||
      !Array.isArray(phones) ||
      !phones.every((p) => typeof p === 'string' && /^[1-9]\d{7,14}$/.test(p))
    )
      throw new Error('Invalid or duplicate WhatsApp Cloud clinic')
    seen.add(clinicId)
    return make(entry)
  })
  return {
    phoneId: phoneId!,
    appSecret,
    verifyToken: verifyToken!,
    channels,
    channelFor: (clinicId, identityId) => make({ clinicId, identityId, phones: [], open: true }),
    reply: async (message) => void (await post(message)),
  }
}

type Envelope = {
  entry?: {
    changes?: {
      value?: {
        metadata?: { phone_number_id?: string }
        statuses?: { id?: string; status?: string; errors?: { code?: number }[] }[]
        messages?: {
          id?: string
          from?: string
          type?: string
          text?: { body?: string }
          button?: { text?: string }
          interactive?: { list_reply?: { id?: string }; button_reply?: { id?: string } }
        }[]
      }
    }[]
  }[]
}

export function cloudIncoming(body: Envelope, phoneId: string) {
  return (body.entry ?? [])
    .flatMap((e) => e.changes ?? [])
    .filter((c) => c.value?.metadata?.phone_number_id === phoneId)
    .flatMap((c) => c.value?.messages ?? [])
    .flatMap((m) => {
      const raw = (
        m.text?.body ??
        m.button?.text ??
        m.interactive?.list_reply?.id ??
        m.interactive?.button_reply?.id ??
        ''
      ).trim()
      const text = raw.toLowerCase()
      return m.id && /^[1-9]\d{7,14}$/.test(m.from ?? '') && text
        ? [{ id: m.id, number: m.from!, text, raw }]
        : []
    })
}

/** What became of each message: sent, delivered, read or failed with its code (never the number). */
export function cloudStatuses(body: Envelope) {
  return (body.entry ?? [])
    .flatMap((e) => e.changes ?? [])
    .flatMap((c) => c.value?.statuses ?? [])
    .map((s) => ({
      id: String(s.id ?? ''),
      status: String(s.status ?? ''),
      code: Number(s.errors?.[0]?.code) || 0,
    }))
}

export function cloudWebhook(
  app: FastifyInstance,
  config: Cloud,
  answer: (message: { id: string; number: string; text: string; raw: string }) => Promise<void>,
  report: (delivery: ReturnType<typeof cloudStatuses>[number]) => Promise<void>,
) {
  // Encapsulated so the raw-body parser, required by the signature, stays on these routes.
  app.register(async (scope) => {
    scope.removeContentTypeParser('application/json')
    scope.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) =>
      done(null, body),
    )
    scope.get<{ Querystring: Record<string, string> }>('/webhooks/meta', async (req, reply) => {
      const q = req.query
      if (q['hub.mode'] !== 'subscribe' || !matches(config.verifyToken, q['hub.verify_token']))
        return reply.code(403).send()
      return reply.type('text/plain').send(q['hub.challenge'] ?? '')
    })
    scope.post<{ Body: Buffer }>('/webhooks/meta', { bodyLimit: 256000 }, async (req, reply) => {
      if (!Buffer.isBuffer(req.body)) return reply.code(400).send()
      const expected =
        'sha256=' + createHmac('sha256', config.appSecret).update(req.body).digest('hex')
      if (!matches(expected, req.headers['x-hub-signature-256'])) return reply.code(401).send()
      let body: Envelope
      try {
        body = JSON.parse(req.body.toString('utf8'))
      } catch {
        return reply.code(400).send()
      }
      for (const delivery of cloudStatuses(body)) {
        if (delivery.status === 'failed')
          req.log.warn({ event: 'whatsapp_delivery_failed', code: delivery.code })
        // Never holds back the answer to Meta, which would send the whole batch again.
        await report(delivery).catch(() => req.log.warn({ event: 'whatsapp_status_unsaved' }))
      }
      for (const message of cloudIncoming(body, config.phoneId)) await answer(message)
      return reply.code(200).send()
    })
  })
}
