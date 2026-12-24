import type { FamilyId } from './families.js'
import type { VisualIdentity } from './identity.js'
import type { Format, Objective } from './types.js'

/**
 * Tudo o que o motor pode saber sobre um pedido. É uma lista fechada, montada no servidor no
 * momento do pedido: nenhum dado de cliente, prontuário ou anamnese entra aqui.
 */
export type Brief = {
  revisionRoot?: string
  business: {
    name: string
    kind: string
    categories: string[]
    whatsapp: string | null
    instagram: string | null
  }
  request: {
    objective: Objective
    instructions: string
    occasion: string
    family: FamilyId | 'auto'
    mode: 'auto' | 'integral' | 'hybrid'
    formats: Format[]
    showContact: boolean
    showQr: boolean
    /**
     * Clean piece (app banner): only these words plus the date; no logo, no name, no extra copy.
     */
    minimal?: { headline: string; cta: string }
    /** What the piece was made for, so its card can show the images. */
    promotionId?: string
    packageId?: string
    /** Before/after piece built on two real photos the client agreed to share. */
    beforeAfter?: boolean
    /** Only a verse or a phrase: nothing is sold (see message.ts). */
    message?: 'bible' | 'phrase'
    exactHeadline?: string
  }
  service: {
    id: string
    name: string
    category: string
    description: string
    durationMinutes: number
  } | null
  /** Promotion flyer: every service on sale, with exact strings written by the Luminix. */
  offers?: { name: string; price: string; oldPrice?: string; detail?: string }[]
  promotionName?: string
  /** Last day the piece is valid; an app banner is archived after it. */
  expiresOn?: string
  /** Exact strings the Luminix writes itself. */
  facts: {
    price?: string
    oldPrice?: string
    discount?: string
    date?: string
    conditions?: string
    contact?: string
  }
  identity: VisualIdentity
  voice: {
    audience: string
    wordsUse: string[]
    wordsAvoid: string[]
    hashtags: string[]
    rules: string
  }
  feedback: { liked: string[]; disliked: string[] }
  recentReferences: string[]
  media: {
    logoKey: string | null
    logoPrivate: boolean
    photoKey: string | null
    beforeKey?: string | null
    afterKey?: string | null
  }
}

export const money = (cents: number) =>
  (cents / 100)
    .toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    // Intl uses a no-break space; a plain one measures and wraps like the other words.
    .replace(/\u00a0/g, ' ')

export const phone = (value: string) => {
  const digits = value.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')
  const match = /^(\d{2})(\d{4,5})(\d{4})$/.exec(digits)
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : value
}
