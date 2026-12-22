import { phoneKey } from './cloud.js'
import type { Channel, Message } from './provider.js'

const MAX_MEDIA = 16 * 1024 * 1024

// Zapster (ADR-051). Webhooks carry no documented signature, so each instance gets a secret URL.
export function zapster(env = process.env): Channel[] {
  if (!env.ZAPSTER_CHANNELS) return []
  let entries
  try {
    entries = JSON.parse(env.ZAPSTER_CHANNELS)
  } catch {
    throw new Error('Invalid Zapster channels JSON')
  }
  if (!Array.isArray(entries)) throw new Error('Invalid Zapster channels')
  const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
  const hooks = new Set<string>()
  return entries.map(({ token, instanceId, hook, clinicId, identityId, phones }): Channel => {
    if (
      typeof token !== 'string' ||
      !token ||
      typeof instanceId !== 'string' ||
      !instanceId ||
      typeof hook !== 'string' ||
      !/^[\w-]{32,}$/.test(hook) ||
      hooks.has(hook) ||
      !Array.isArray(phones) ||
      !phones.every((p) => typeof p === 'string' && /^[1-9]\d{7,14}$/.test(p)) ||
      (clinicId === undefined
        ? identityId !== undefined
        : !uuid.test(clinicId) || !uuid.test(identityId))
    )
      throw new Error('Invalid or duplicate Zapster channel')
    hooks.add(hook)
    // The support number serves every space: each notice and command still checks the phone in the
    // space's own profile. A space's own instance stays limited to its list.
    const support = clinicId === undefined
    const call = async (method: string, path: string, body: object) => {
      const response = await fetch('https://api.zapsterapi.com/v1/wa/' + path, {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      await response.body?.cancel()
      return response
    }
    return {
      open: support,
      hook,
      clinicId,
      identityId,
      phones,
      async markRead(messageId: string) {
        await call('POST', `messages/${encodeURIComponent(messageId)}/read`, {
          instance_id: instanceId,
        })
      },
      async download(url: string) {
        const target = new URL(url)
        if (target.protocol !== 'https:') throw new Error('Insecure media link')
        // The token only goes to Zapster itself; other hosts (a CDN) get a plain request.
        const own =
          target.hostname === 'zapsterapi.com' || target.hostname.endsWith('.zapsterapi.com')
        const response = await fetch(target, {
          redirect: 'follow',
          signal: AbortSignal.timeout(20000),
          headers: own ? { authorization: `Bearer ${token}` } : {},
        })
        if (!response.ok) {
          await response.body?.cancel()
          throw new Error(`Media download failed (${response.status})`)
        }
        const size = Number(response.headers.get('content-length') ?? 0)
        if (size > MAX_MEDIA) {
          await response.body?.cancel()
          throw new Error('Media too large')
        }
        const bytes = Buffer.from(await response.arrayBuffer())
        if (bytes.length > MAX_MEDIA) throw new Error('Media too large')
        return bytes
      },
      async typing(number: string) {
        // Lasts until the next message (capped by Zapster); never several chats at once per number.
        await call('PATCH', `instances/${encodeURIComponent(instanceId)}/presence`, {
          recipient: number,
          status: 'typing',
          duration_strategy: 'until_next_message',
        })
      },
      async send({ number, text, imageUrl, buttons, copy }: Message) {
        if (!support && !phones.includes(number)) throw new Error('Recipient outside pilot')
        const post = async (extra: object) => {
          const response = await fetch('https://api.zapsterapi.com/v1/wa/messages', {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              instance_id: instanceId,
              recipient: number,
              ...(imageUrl ? { media: { url: imageUrl, caption: text } } : { text }),
              ...extra,
            }),
          })
          await response.body?.cancel()
          return response
        }
        const extra = copy
          ? [{ type: 'copyable', label: 'Copiar mensagem', copy_code: copy }]
          : buttons?.map((b) => ({ ...b, type: 'reply' }))
        let response = await post(extra ? { buttons: extra } : {})
        // 3 requests per second per token: one wait as long as Zapster asks, then one more try.
        if (response.status === 429) {
          const wait = Math.min(10, Number(response.headers.get('retry-after')) || 1)
          await new Promise((resolve) => setTimeout(resolve, wait * 1000))
          response = await post(extra ? { buttons: extra } : {})
        }
        // Buttons are a beta feature there: a rejected request goes again as plain text.
        if (extra && response.status >= 400 && response.status < 500) response = await post({})
        if (!response.ok) throw new Error(`WhatsApp submission failed (${response.status})`)
      },
    }
  })
}

/**
 * The second chip: one unofficial number that takes over every message to clients, in place of
 * the official one and of the spaces' own numbers. Inactive without WHATSAPP_CLIENT_CHIP
 * (`{"token","instanceId","hook"}` of its Zapster instance).
 */
export function clientChip(env = process.env) {
  if (!env.WHATSAPP_CLIENT_CHIP) return undefined
  let entry
  try {
    entry = JSON.parse(env.WHATSAPP_CLIENT_CHIP)
  } catch {
    throw new Error('Invalid WhatsApp client chip JSON')
  }
  const { token, instanceId, hook } = entry ?? {}
  const [base] = zapster({
    ZAPSTER_CHANNELS: JSON.stringify([{ token, instanceId, hook, phones: [] }]),
  })
  return {
    ...base!,
    channelFor: (clinicId: string, identityId: string): Channel => ({
      ...base!,
      shared: true,
      clinicId,
      identityId,
    }),
  }
}

export type ZapsterEvent = {
  type?: string
  data?: {
    id?: string
    origin?: string
    sender?: { id?: string }
    recipient?: { id?: string; type?: string }
    content?: { text?: string; button_reply?: { id?: string } } & Record<string, unknown>
  } & Record<string, unknown>
}

type Found = { url: string; image: boolean; caption?: string }

/**
 * The photo in a received message. Zapster has no public schema for media, so this reads the
 * usual shapes (content.media / content.image / content.url…): the first https link in the
 * content, marked as image when a type or mimetype around it says so.
 */
export function mediaOf(content: unknown, hint = false): Found | null {
  const visit = (node: unknown, depth: number, hint: boolean): Found | null => {
    if (!node || typeof node !== 'object' || depth > 3) return null
    const record = node as Record<string, unknown>
    const kind = [
      record.type,
      record.mimetype,
      record.mime_type,
      record.mimeType,
      record.content_type,
    ]
      .filter((v): v is string => typeof v === 'string')
      .join(' ')
    const image = hint || /image|photo|jpe?g|png|webp|heic/i.test(kind)
    for (const key of ['url', 'link', 'media_url', 'file', 'download_url', 'src']) {
      const value = record[key]
      if (typeof value === 'string' && /^https:\/\//.test(value)) {
        const caption = typeof record.caption === 'string' ? record.caption : undefined
        return { url: value, image, ...(caption ? { caption } : {}) }
      }
    }
    for (const [key, value] of Object.entries(record))
      if (value && typeof value === 'object') {
        const found = visit(value, depth + 1, image || /image|photo|picture/i.test(key))
        if (found)
          return {
            ...found,
            caption:
              found.caption ?? (typeof record.caption === 'string' ? record.caption : undefined),
          }
      }
    return null
  }
  const found = visit(content, 0, hint)
  return found?.image ? found : null
}

/** Masked layout of a payload (key paths, types, hosts only) to learn a provider's format. */
export function shapeOf(node: unknown, depth = 0): unknown {
  if (Array.isArray(node)) return node.slice(0, 3).map((item) => shapeOf(item, depth + 1))
  if (node && typeof node === 'object')
    return depth > 4
      ? '{…}'
      : Object.fromEntries(Object.entries(node).map(([k, v]) => [k, shapeOf(v, depth + 1)]))
  if (typeof node === 'string') {
    try {
      if (/^https?:\/\//.test(node)) return 'url:' + new URL(node).hostname
    } catch {
      return 'url'
    }
    return /^\d{4}-\d\d-\d\dT/.test(node) ? 'date' : 'string(' + node.length + ')'
  }
  return typeof node
}

/**
 * A received message that is not plain text: a photo (with its link) or other media (audio,
 * sticker, document: `url` null). Plain text and button replies stay with fromZapster.
 */
export function mediaFromZapster({ type, data }: ZapsterEvent, phones: string[]) {
  if (type !== 'message.received' || !data?.id || data.recipient?.type !== 'chat') return null
  const media = mediaOf(
    data.content,
    /image|photo/i.test(String(data.type ?? data.message_type ?? '')),
  )
  const text = typeof data.content?.text === 'string' ? data.content.text.trim() : ''
  if (!media && (text || data.content?.button_reply?.id)) return null
  const id = data.sender?.id ?? ''
  const number = phones.find((p) => phoneKey(p) === phoneKey(id)) ?? id
  if (!/^[1-9]\d{7,14}$/.test(number)) return null
  const when = [data.created_at, data.timestamp, data.sent_at].find(
    (v) => typeof v === 'string' || typeof v === 'number',
  ) as string | number | undefined
  const ms =
    typeof when === 'number' ? (when < 1e12 ? when * 1000 : when) : when ? Date.parse(when) : NaN
  return {
    id: data.id,
    number,
    url: media?.url ?? null,
    caption: (media?.caption ?? text).trim(),
    sentAt: Number.isFinite(ms) ? new Date(ms) : new Date(),
  }
}

// Translates to the event shape the shared handler already understands.
export function fromZapster({ type, data }: ZapsterEvent, phones: string[]) {
  const received = type === 'message.received'
  if (!data || (!received && type !== 'message.sent')) return null
  const id = (received ? data.sender?.id : data.recipient?.id) ?? ''
  const number = phones.find((p) => phoneKey(p) === phoneKey(id)) ?? id
  return {
    EventType: 'messages',
    message: {
      id: data.id,
      fromMe: !received,
      isGroup: data.recipient?.type !== 'chat',
      // Only what was typed on the phone counts as a person taking over.
      wasSentByApi: !received && data.origin !== 'whatsapp',
      chatid: number + '@s.whatsapp.net',
      text: data.content?.button_reply?.id ?? data.content?.text,
    },
  }
}
