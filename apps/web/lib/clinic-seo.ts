import type { PublicClinic } from './public-clinic'

/** How each kind of space is called in the search title and in the structured data. */
const kinds: Record<string, { label: string; schema: string }> = {
  cabelo: { label: 'Salão de beleza', schema: 'HairSalon' },
  barbearia: { label: 'Barbearia', schema: 'HairSalon' },
  unhas: { label: 'Manicure e unhas', schema: 'NailSalon' },
  'estetica-facial': { label: 'Estética facial', schema: 'BeautySalon' },
  'estetica-corporal': { label: 'Estética corporal', schema: 'BeautySalon' },
  'estetica-avancada': { label: 'Estética avançada', schema: 'BeautySalon' },
  depilacao: { label: 'Depilação', schema: 'BeautySalon' },
  cilios: { label: 'Cílios', schema: 'BeautySalon' },
  sobrancelhas: { label: 'Sobrancelhas', schema: 'BeautySalon' },
  massoterapia: { label: 'Massoterapia', schema: 'HealthAndBeautyBusiness' },
  quiropraxia: { label: 'Quiropraxia', schema: 'HealthAndBeautyBusiness' },
  tatuagem: { label: 'Estúdio de tatuagem', schema: 'TattooParlor' },
  piercing: { label: 'Estúdio de piercing', schema: 'HealthAndBeautyBusiness' },
}

const kindOf = (clinic: PublicClinic) => kinds[clinic.spaceCategory ?? clinic.heroCategory ?? '']

/** "Nome · Barbearia em Santos": the city only when the space shows its address. */
export function clinicSearchTitle(clinic: PublicClinic) {
  const kind = kindOf(clinic)?.label
  const city = clinic.location?.city?.trim()
  const detail = kind ? (city ? `${kind} em ${city}` : kind) : city
  return detail ? `${clinic.name} · ${detail}` : clinic.name
}

export function clinicSearchDescription(clinic: PublicClinic) {
  const own = clinic.subtitle?.trim()
  if (own) return own
  const names = clinic.services.slice(0, 3).map((service) => service.name)
  const city = clinic.location?.city?.trim()
  return `${clinic.name}${city ? ` em ${city}` : ''}: ${
    names.length ? `${names.join(', ')}. ` : ''
  }Veja preços e horários e agende online.`
}

/** Local business data for search engines, only with what the page itself shows. */
export function clinicJsonLd(clinic: PublicClinic, siteUrl: string) {
  const location = clinic.location
  const street = [location?.line, location?.number].filter(Boolean).join(', ')
  const data = {
    '@context': 'https://schema.org',
    '@type': kindOf(clinic)?.schema ?? 'HealthAndBeautyBusiness',
    name: clinic.name,
    url: `${siteUrl}/c/${clinic.slug}`,
    description: clinicSearchDescription(clinic),
    image: clinic.logoUrl ?? undefined,
    telephone: clinic.whatsapp ?? undefined,
    address: location?.city
      ? {
          '@type': 'PostalAddress',
          streetAddress: street || undefined,
          addressLocality: location.city,
          addressRegion: location.state ?? undefined,
          postalCode: location.postalCode ?? undefined,
          addressCountry: 'BR',
        }
      : undefined,
  }
  // Space names are free text: "<" must never close the script tag.
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
