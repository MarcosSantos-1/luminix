import { isEvaluation, type PublicService } from './public-clinic.ts'

export const clinicCategories = {
  cabelo: { label: 'Cabeleireiro feminino', hero: '/clinic/demo-portrait.webp' },
  tatuagem: { label: 'Tatuagem', hero: '/clinic/heroes/tatuagem.webp' },
  barbearia: { label: 'Barbearia', hero: '/clinic/heroes/barbearia.webp' },
  unhas: { label: 'Nail design', hero: '/clinic/heroes/unhas.webp' },
  depilacao: { label: 'Depilação', hero: '/clinic/heroes/depilacao.webp' },
  massoterapia: { label: 'Massoterapia', hero: '/clinic/heroes/massoterapia.webp' },
  quiropraxia: { label: 'Quiropraxia', hero: '/clinic/heroes/massoterapia.webp' },
  'estetica-avancada': {
    label: 'Estética',
    hero: '/clinic/heroes/estetica-avancada.webp',
  },
  'estetica-facial': { label: 'Estética', hero: '/clinic/heroes/estetica-facial.webp' },
  'estetica-corporal': {
    label: 'Estética',
    hero: '/clinic/heroes/estetica-corporal.webp',
  },
  sobrancelhas: { label: 'Sobrancelhas', hero: '/clinic/heroes/sobrancelhas-cilios.webp' },
  cilios: { label: 'Cílios', hero: '/clinic/heroes/sobrancelhas-cilios.webp' },
  piercing: { label: 'Piercing', hero: '/clinic/heroes/piercing.webp' },
} as const

export type ClinicCategory = keyof typeof clinicCategories

function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

export function categoryForService({
  category,
  name,
}: Pick<PublicService, 'category' | 'name'>): ClinicCategory | null {
  const label = normalize(category)
  if (/tatuag|tattoo/.test(label)) return 'tatuagem'
  if (/piercing/.test(label)) return 'piercing'
  if (/sobrancelha/.test(label)) return 'sobrancelhas'
  if (/cilio/.test(label)) return 'cilios'
  if (/barbear|barbeiro/.test(label)) return 'barbearia'
  if (/cabel|capilar/.test(label))
    return /\b(masculin\w*|barba|barbear\w*|fade|navalh\w*)\b/.test(normalize(name))
      ? 'barbearia'
      : 'cabelo'
  if (/unha|nail|manicure|pedicure/.test(label)) return 'unhas'
  if (/depil/.test(label)) return 'depilacao'
  if (/quiropr/.test(label)) return 'quiropraxia'
  if (/massag|massoterap/.test(label)) return 'massoterapia'
  if (/avancad|biomedic|harmoniza/.test(label)) return 'estetica-avancada'
  if (/facial/.test(label)) return 'estetica-facial'
  if (/corporal/.test(label)) return 'estetica-corporal'
  return null
}

export function dominantClinicCategory(services: PublicService[]): ClinicCategory | null {
  const counts = new Map<ClinicCategory, number>()
  for (const service of services) {
    const category = categoryForService(service)
    if (category) counts.set(category, (counts.get(category) ?? 0) + 1)
  }
  return (
    [...counts].sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))[0]?.[0] ??
    null
  )
}

/** The space's own category: what it chose, or what most of its services are. */
export function spaceCategoryOf(clinic: {
  heroCategory?: string | null
  spaceCategory?: string | null
  services: PublicService[]
}) {
  const chosen = clinic.spaceCategory ?? clinic.heroCategory
  return chosen && Object.hasOwn(clinicCategories, chosen)
    ? (chosen as ClinicCategory)
    : dominantClinicCategory(clinic.services)
}

/**
 * Default picture of a service. An evaluation has no category of its own, so it gets the one of
 * the space (aesthetics: the skin cleansing photo); the space's own photo always wins upstream.
 */
export function serviceCategoryArt(service: PublicService, spaceCategory?: ClinicCategory | null) {
  const category =
    isEvaluation(service) && spaceCategory ? spaceCategory : categoryForService(service)
  if (!category) return null
  return `/clinic/categories/${category === 'barbearia' ? 'cabelo' : category}.webp`
}

const linksBackgrounds: Record<ClinicCategory, string> = {
  cabelo: 'salao-flores',
  barbearia: 'tatuagem-sofisticado',
  tatuagem: 'tatuagem-luz-baixa',
  piercing: 'tatuagem-sofisticado',
  unhas: 'unhas-acolhedor',
  depilacao: 'clinica-espelho',
  massoterapia: 'clinica-espelho',
  quiropraxia: 'clinica-espelho',
  'estetica-avancada': 'clinica-espelho',
  'estetica-facial': 'facial-elegante',
  'estetica-corporal': 'clinica-espelho',
  sobrancelhas: 'facial-elegante',
  cilios: 'facial-elegante',
}

/** Photo behind the "links" page when the space has none; the theme color tints it. */
export function defaultLinksBackground(category: string | null | undefined) {
  const id =
    category && Object.hasOwn(linksBackgrounds, category)
      ? linksBackgrounds[category as ClinicCategory]
      : 'salao-flores'
  return `/clinic/hero-bg/${id}.webp`
}
