import { familyIds, type FamilyId } from './families.js'
import { flag, list, object, oneOf, text } from './schemas.js'

export const campaignTypes = [
  'service',
  'promotion',
  'seasonal',
  'educational',
  'institutional',
  'product',
  'booking',
] as const
export type CampaignType = (typeof campaignTypes)[number]

const levels = ['low', 'medium', 'high'] as const

export const referenceSchema = object({
  styleSummary: text('Estilo visual em uma frase'),
  families: list(oneOf(familyIds), 'Uma a três famílias, a principal primeiro'),
  segment: oneOf(['beauty', 'health', 'food', 'retail', 'services', 'religious', 'other']),
  composition: text(),
  hierarchy: text(),
  placement: text('Onde ficam pessoa, título, apoio, chamada e marca'),
  typography: text(),
  colorNotes: text('Relação entre as cores, sem códigos de marca'),
  intensity: oneOf(levels),
  contrast: oneOf(levels),
  lightness: oneOf(['light', 'mid', 'dark']),
  shapes: text(),
  textures: text(),
  layering: text(),
  photography: text(),
  textAmount: oneOf(levels),
  decoration: text(),
  depthLight: text(),
  campaignTypes: list(oneOf(campaignTypes)),
  hasPerson: flag(),
  mood: list(text(), 'Três palavras'),
  cautions: list(
    oneOf([
      'before_after',
      'result_promise',
      'third_party_brand',
      'watermark',
      'medical_procedure',
      'too_much_text',
      'generic_ai_look',
    ]),
  ),
})

export type Reference = {
  id: string
  sha256: string
  file: string
  ratio: number
  styleSummary: string
  families: FamilyId[]
  segment: string
  composition: string
  hierarchy: string
  placement: string
  typography: string
  colorNotes: string
  intensity: 'low' | 'medium' | 'high'
  contrast: 'low' | 'medium' | 'high'
  lightness: 'light' | 'mid' | 'dark'
  shapes: string
  textures: string
  layering: string
  photography: string
  textAmount: 'low' | 'medium' | 'high'
  decoration: string
  depthLight: string
  campaignTypes: CampaignType[]
  hasPerson: boolean
  mood: string[]
  cautions: string[]
}
