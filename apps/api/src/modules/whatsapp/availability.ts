import { clientTemplatesReady } from '../notifications/vouchers.js'
import { cloud } from './cloud.js'
import { channels } from './provider.js'
import { zapster } from './zapster.js'

/**
 * Which automatic WhatsApp messages can actually leave for this space. On the official number
 * "sentimos sua falta" (and the separate voucher) wait for their templates to be approved; a
 * space's own number sends free text.
 */
export function automaticWhatsApp(clinicId: string, enabled: boolean, env = process.env) {
  try {
    const own = [...channels(env), ...zapster(env)].some((c) => c.clinicId === clinicId)
    const official = cloud(env)
    const listed = official?.channels.some((c) => c.clinicId === clinicId) === true
    const shared = listed || (Boolean(official) && enabled)
    return { birthday: own || shared, winback: own || (shared && clientTemplatesReady(env)) }
  } catch {
    return { birthday: false, winback: false }
  }
}
