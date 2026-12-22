import { createHash, timingSafeEqual } from 'node:crypto'

export type Message = {
  number: string
  text: string
  imageUrl?: string
  // Quick replies; the text must also say what to type, for channels without buttons.
  buttons?: { id: string; label: string }[]
  // A button that copies this text (unofficial support number only; others ignore it).
  copy?: string
  // Sent right after this one, under the same claim: each on its own, ready to forward.
  then?: Message[]
  // A pick list (up to 10). The text must also number the options, for channels without lists.
  list?: { button: string; rows: { id: string; title: string; description?: string }[] }
  // Business-initiated messages on the official API must use an approved template.
  // `url`: the variable end of the template's link button (e.g. the /pagar token).
  template?: { name: string; params: string[]; url?: string }
}
/** Resolves to the provider's id of the message, when it gives one (to match delivery reports). */
export type Sender = (message: Message, reference: string) => Promise<string | void>
/** The provider refused the template (still under review, paused…): nothing was sent. */
export class TemplateUnavailable extends Error {
  constructor(readonly code: number) {
    super('WhatsApp template unavailable')
  }
}
export type Channel = {
  // Uazapi instance credential; absent on the shared official number.
  token?: string
  official?: boolean
  // The second chip (WHATSAPP_CLIENT_CHIP) on behalf of a space: it only talks to clients.
  shared?: boolean
  // Secret webhook path segment of a Zapster instance.
  hook?: string
  clinicId?: string
  identityId?: string
  phones: string[]
  // Official number open to every client who gave WhatsApp consent (the database checks it);
  // without it, only `phones` (pilot allow-list) can receive and write.
  open?: boolean
  send: Sender
  /** Blue ticks on a received message (by the id in the webhook). Optional per provider. */
  markRead?: (messageId: string) => Promise<void>
  /** Shows "digitando…" in that chat until the next message goes out. Optional per provider. */
  typing?: (number: string) => Promise<void>
  /** Bytes of a photo received in this chat (the provider's link may need its credential). */
  download?: (url: string) => Promise<Buffer>
}

export const allows = (c: Pick<Channel, 'open' | 'phones'>, number: string) =>
  Boolean(c.open) || c.phones.includes(number)
/** Phones for the SQL filter: null means "any client with consent". */
export const phoneFilter = (c: Pick<Channel, 'open' | 'phones'>) =>
  c.open ? null : c.phones.map((n) => '+' + n)

export const digest = (s: string) => createHash('sha256').update(s).digest()
export const matches = (a: string, b: unknown) =>
  typeof b === 'string' && timingSafeEqual(digest(a), digest(b))

export function channels(env = process.env): Channel[] {
  if (!env.UAZAPI_CHANNELS) return []
  const url = new URL(env.UAZAPI_ORIGIN ?? '')
  if (url.protocol !== 'https:' || url.origin !== env.UAZAPI_ORIGIN)
    throw new Error('Invalid Uazapi origin')
  let entries
  try {
    entries = JSON.parse(env.UAZAPI_CHANNELS)
  } catch {
    throw new Error('Invalid Uazapi channels JSON')
  }
  if (!Array.isArray(entries)) throw new Error('Invalid Uazapi channels')
  const tokens = new Set<string>()
  const clinics = new Set<string>()
  const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
  return entries.map(({ token, clinicId, identityId, phones }) => {
    if (
      typeof token !== 'string' ||
      token.length < 16 ||
      tokens.has(token) ||
      clinics.has(clinicId ?? 'support') ||
      !Array.isArray(phones) ||
      !phones.every((p) => typeof p === 'string' && /^[1-9]\d{7,14}$/.test(p)) ||
      (clinicId === undefined
        ? identityId !== undefined
        : !uuid.test(clinicId) || !uuid.test(identityId))
    )
      throw new Error('Invalid or duplicate Uazapi channel')
    tokens.add(token)
    clinics.add(clinicId ?? 'support')
    return {
      token,
      clinicId,
      identityId,
      phones,
      async send(message: Message, reference: string) {
        if (!phones.includes(message.number)) throw new Error('Recipient outside pilot')
        const media = message.imageUrl
        const response = await fetch(new URL(media ? '/send/media' : '/send/text', url), {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          headers: { token, 'content-type': 'application/json' },
          body: JSON.stringify({
            number: message.number,
            text: message.text,
            track_id: reference,
            ...(media ? { type: 'image', file: media } : {}),
          }),
        })
        await response.body?.cancel()
        if (!response.ok) throw new Error('WhatsApp submission failed')
      },
    }
  })
}
