import { cloud } from './cloud.js'
import { channels } from './provider.js'
import { zapster } from './zapster.js'

/**
 * Which automatic WhatsApp messages can actually leave for this space. The birthday one has an
 * approved template on the official number; "sentimos sua falta" only goes through a space's own
 * number, which sends free text.
 */
export function automaticWhatsApp(clinicId: string, enabled: boolean, env = process.env) {
  try {
    const own = [...channels(env), ...zapster(env)].some((c) => c.clinicId === clinicId)
    const official = cloud(env)
    const listed = official?.channels.some((c) => c.clinicId === clinicId) === true
    return { birthday: own || listed || (Boolean(official) && enabled), winback: own }
  } catch {
    return { birthday: false, winback: false }
  }
}
