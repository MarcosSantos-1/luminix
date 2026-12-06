import type { FamilyId } from './families.js'
import type { CampaignType, Reference } from './reference-schema.js'
import { referenceCatalog } from './references.catalog.js'
import type { Format, Objective } from './types.js'
import type { VisualIdentity } from './identity.js'

const campaignOf: Record<Objective, CampaignType> = {
  service: 'service',
  promotion: 'promotion',
  booking: 'booking',
  seasonal: 'seasonal',
  institutional: 'institutional',
  product: 'product',
  free: 'institutional',
}

function hash(value: string) {
  let h = 2166136261
  for (const char of value) h = Math.imul(h ^ char.charCodeAt(0), 16777619)
  return (h >>> 0) / 4294967295
}

/**
 * Shortlist offered to the art director, who picks one to three. Scoring uses only the structured
 * descriptions; `seed` and `recent` keep a space from getting the same look every time.
 */
export function shortlistReferences(options: {
  objective: Objective
  family: FamilyId | 'auto'
  formats: Format[]
  identity: VisualIdentity
  recent: string[]
  seed: string
  size?: number
  catalog?: Reference[]
}): Reference[] {
  const wanted = options.family === 'auto' ? options.identity.families : [options.family]
  const banner = options.formats.length === 1 && options.formats[0] === 'banner'
  const scored = (options.catalog ?? referenceCatalog).map((reference) => {
    let score = hash(options.seed + reference.id) * 2.5
    if (reference.campaignTypes.includes(campaignOf[options.objective])) score += 3
    if (wanted.length && reference.families.some((family) => wanted.includes(family))) {
      score += options.family === 'auto' ? 2 : 5
      if (wanted.includes(reference.families[0]!)) score += 1
    }
    if (banner) score += reference.ratio >= 1.6 ? 6 : 0
    else if (reference.ratio >= 1.6) score -= 2
    if (options.identity.intensity === 'vivid' && reference.intensity === 'high') score += 1
    if (options.identity.intensity === 'soft' && reference.intensity === 'low') score += 2
    if (options.identity.textAmount === 'little' && reference.textAmount === 'low') score += 1
    if (reference.textAmount === 'high') score -= 2
    if (reference.cautions.includes('before_after')) score -= 4
    if (reference.cautions.includes('generic_ai_look')) score -= 3
    if (options.recent.includes(reference.id)) score -= 2
    return { reference, score }
  })
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, options.size ?? 6)
    .map((item) => item.reference)
}

/** Compact text sent to the model instead of the image. */
export function describeReference(reference: Reference) {
  return [
    `[${reference.id}] ${reference.styleSummary}`,
    `composição: ${reference.composition}`,
    `posições: ${reference.placement}`,
    `tipografia: ${reference.typography}`,
    `cor: ${reference.colorNotes} (intensidade ${reference.intensity}, contraste ${reference.contrast})`,
    `formas: ${reference.shapes}; texturas: ${reference.textures}; camadas: ${reference.layering}`,
    `foto: ${reference.photography}; luz: ${reference.depthLight}`,
    `decoração: ${reference.decoration}; texto: ${reference.textAmount}`,
  ].join(' | ')
}

export const referenceById = (id: string) => referenceCatalog.find((item) => item.id === id)
