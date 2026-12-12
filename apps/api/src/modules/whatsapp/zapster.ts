import { phoneKey } from './cloud.js'
import type { Channel, Message } from './provider.js'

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
    return {
      open: support,
      hook,
      clinicId,
      identityId,
      phones,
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
        // Buttons are a beta feature there: a rejected request goes again as plain text.
        if (extra && response.status >= 400 && response.status < 500) response = await post({})
        if (!response.ok) throw new Error(`WhatsApp submission failed (${response.status})`)
      },
    }
  })
}

export type ZapsterEvent = {
  type?: string
  data?: {
    id?: string
    origin?: string
    sender?: { id?: string }
    recipient?: { id?: string; type?: string }
    content?: { text?: string; button_reply?: { id?: string } }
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
