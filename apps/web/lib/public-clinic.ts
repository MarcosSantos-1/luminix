import { isClientTheme } from '@luminix/contracts/client-theme'
export type PublicService = {
  id: string
  name: string
  category: string
  description: string | null
  priceCents: number
  priceType: 'fixed' | 'from' | 'quote'
  /** Also done at the client's home (from the space's homeService). */
  homeAvailable?: boolean
  rentalDates?: string[] | null
  durationMinutes: number
  bookingMode: string
  /** First-visit evaluation/consultation (0062): offered first when booking from the site. */
  isEvaluation?: boolean
  /** Active promotion shown on the site (percent off), when any. */
  promoPercent?: number | null
  promoPriceCents?: number | null
  promoEndsOn?: string | null
}
/** A first-visit evaluation, by its flag (0062) or its name. */
export const isEvaluation = (service: PublicService) =>
  Boolean(service.isEvaluation) || /avalia|consulta/i.test(service.name)
export type PublicPackage = {
  id: string
  name: string
  kind: 'sessions' | 'combo' | string
  sessions: number
  priceCents: number
  validityDays: number | null
  items: {
    serviceId: string
    name: string
    sessions: number
    priceCents: number
    priceType: string
  }[]
}
export type PublicClinic = {
  /** Approved 2:1 banners of released rentals (ADR-048). */
  banners?: { id: string; title: string; imageUrl: string; serviceId: string | null }[]
  slug: string
  /** Space code used by clients in the app (e.g. KW-4374). */
  code?: string | null
  name: string
  theme: string
  heroCategory?: string | null
  /** Chosen hero artwork ids (packages/contracts hero-art); unknown ids are ignored. */
  hero?: { bg?: string; art?: string } | null
  /** "links" page style (0084): buttons in order and the space's own background photo. */
  links?: { kind: string; label: string; url?: string; color?: string }[]
  linksBgUrl?: string | null
  /** Round photo of the "links" page; null = the space's logo. */
  linksAvatarUrl?: string | null
  /** Page look (0085), resolved with siteLayout() from @luminix/contracts/site-layout. */
  layout?: Record<string, unknown> | null
  /** Active packages (0086): sessions of one service or a combo, sold by the space. */
  packages?: PublicPackage[]
  style?: string | null
  subtitle?: string | null
  featured?: { serviceId: string; photoUrl: string | null }[]
  gallery?: string[]
  servicePhotos?: { serviceId: string; photoUrl: string }[]
  /** Client area (portal /cliente) look, set in Vitrine e site: own color and pinned services. */
  clientApp?: { theme?: string; services?: string[] } | null
  /** Optional blocks hidden by the clinic: hours, foundedYear, app, socials. */
  hidden?: string[]
  foundedYear: number | null
  logoUrl: string | null
  whatsapp: string | null
  instagram: string | null
  facebook: string | null
  website: string | null
  location: {
    line: string | null
    number: string | null
    district: string | null
    city: string | null
    state: string | null
    postalCode: string | null
  } | null
  hours: { weekday: number; available: boolean; periods: { start: string; end: string }[] }[]
  services: PublicService[]
  /** Home visits (0095): travel fee, weekdays and which services go; null when not offered. */
  homeService?: { feeCents: number; days: number[]; serviceIds: string[] } | null
}

// External links are never rendered verbatim from onboarding strings.
export function publicLink(
  value: string | null,
  kind: 'instagram' | 'facebook' | 'website',
): string | null {
  if (!value?.trim()) return null
  const text = value.trim()
  if (kind === 'instagram' && /^@?[a-zA-Z0-9._]{1,30}$/.test(text))
    return `https://www.instagram.com/${text.replace(/^@/, '')}/`
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      !url.hostname.includes('.')
    )
      return null
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    if (kind === 'instagram' && host !== 'instagram.com') return null
    if (kind === 'facebook' && !['facebook.com', 'm.facebook.com', 'fb.com'].includes(host))
      return null
    return url.href
  } catch {
    return null
  }
}
export function whatsappLink(phone: string | null): string | null {
  return phone && /^\+[1-9]\d{7,14}$/.test(phone) ? `https://wa.me/${phone.slice(1)}` : null
}

export function categoryIntroduction(category: string): string {
  const text = category
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  if (/facial|pele|rosto/.test(text))
    return 'Um momento de atenção para a sua pele, com cuidados escolhidos para você.'
  if (/corpo|corporal|massag|relax/.test(text))
    return 'Desacelere e descubra cuidados para o corpo e para o seu bem-estar.'
  if (/cabelo|capilar|corte|coloracao/.test(text))
    return 'Seu estilo, sua expressão. Encontre o cuidado que combina com seus cabelos.'
  if (/unha|manicure|pedicure/.test(text)) return 'Cuidado e personalidade nos pequenos detalhes.'
  if (/cilio|sobrancelha|olhar/.test(text))
    return 'Detalhes que valorizam a sua expressão e o seu jeito de ser.'
  if (/depil|laser/.test(text))
    return 'Conheça as opções e converse com a equipe sobre o cuidado adequado para você.'
  if (/maquiagem|make/.test(text))
    return 'Para celebrar seu estilo, do cotidiano aos momentos especiais.'
  return `Conheça os serviços de ${category.toLocaleLowerCase('pt-BR')} e encontre seu próximo cuidado.`
}

export function groupServices(services: PublicService[]) {
  const groups = new Map<string, PublicService[]>()
  for (const service of services) {
    const category = service.category.trim() || 'Cuidados'
    groups.set(category, [...(groups.get(category) ?? []), service])
  }
  return [...groups].map(([name, items], index) => ({
    name,
    items,
    anchor: `categoria-${index + 1}`,
    introduction: categoryIntroduction(name),
  }))
}

/**
 * Services a client can pick now (client area: home, Serviços and Agendar). Paused services never
 * reach the public projection; a special-agenda service (manual release, or one needing a machine
 * released by date) only shows while it has
 * an open date from today on.
 */
export function bookableServices(services: PublicService[], today = localToday()) {
  return services.filter(
    (service) =>
      (service as { status?: string }).status !== 'archived' &&
      ((service.bookingMode !== 'manual_release' && !Array.isArray(service.rentalDates)) ||
        (service.rentalDates ?? []).some((date) => date >= today)),
  )
}

function localToday() {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Color of the client area: its own choice when set, else the site theme. */
export function clientAreaTheme(clinic: Pick<PublicClinic, 'theme' | 'clientApp'>) {
  const own = clinic.clientApp?.theme
  return isClientTheme(own) ? own : clinicTheme(clinic.theme)
}

/** Small seeded generator, so a shuffle is stable for one seed (no hydration surprises). */
function seeded(seed: number) {
  let value = seed >>> 0 || 1
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0
    return value / 4294967296
  }
}

/**
 * Services on the client area home: the ones the manager pinned come first, in their order; the
 * rest is drawn at random (by seed) taking one service per category in turn, so the home mixes
 * categories instead of showing only the first one of the alphabetical catalog.
 */
export function homeServices(
  clinic: Pick<PublicClinic, 'services' | 'clientApp'>,
  count: number,
  seed: number,
) {
  const byId = new Map(clinic.services.map((service) => [service.id, service]))
  const pinned = (clinic.clientApp?.services ?? [])
    .map((id) => byId.get(id))
    .filter((service): service is PublicService => Boolean(service))
  const used = new Set(pinned.map((service) => service.id))
  const random = seeded(seed)
  const shuffle = <T>(items: T[]) => {
    const list = [...items]
    for (let index = list.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1))
      ;[list[index], list[other]] = [list[other]!, list[index]!]
    }
    return list
  }
  const groups = shuffle(
    groupServices(clinic.services.filter((service) => !used.has(service.id))).map((group) =>
      shuffle(group.items),
    ),
  )
  // Categories already pinned go to the end of the round, so new ones show first.
  const pinnedCategories = new Set(pinned.map((service) => service.category.trim() || 'Cuidados'))
  groups.sort(
    (left, right) =>
      Number(pinnedCategories.has(left[0]!.category.trim() || 'Cuidados')) -
      Number(pinnedCategories.has(right[0]!.category.trim() || 'Cuidados')),
  )
  const result = [...pinned]
  for (
    let round = 0;
    result.length < count && groups.some((group) => group.length > round);
    round += 1
  )
    for (const group of groups) {
      const service = group[round]
      if (service && result.length < count) result.push(service)
    }
  return result.slice(0, count)
}

export function clinicTheme(theme: string) {
  return ['rosa', 'grafite', 'violeta', 'dourado', 'esmeralda', 'azul'].includes(theme)
    ? theme
    : 'rosa'
}

export function showcaseServices(clinic: PublicClinic) {
  const byId = new Map(clinic.services.map((service) => [service.id, service]))
  const result: PublicService[] = []
  const used = new Set<string>()
  // Up to 6 when the space chose more than 4; otherwise 4, filled from the catalog.
  const limit = Math.max(4, Math.min(6, clinic.featured?.length ?? 0))
  const categories = new Set<string>()
  for (const { serviceId } of clinic.featured ?? []) {
    const service = byId.get(serviceId)
    if (!service || used.has(serviceId)) continue
    result.push(service)
    used.add(serviceId)
    categories.add(service.category)
    if (result.length === limit) return result
  }
  // Prefer one per category, then fill any remaining slots from the full catalog.
  for (const service of clinic.services) {
    if (categories.has(service.category)) continue
    result.push(service)
    categories.add(service.category)
    used.add(service.id)
    if (result.length === limit) return result
  }
  return [...result, ...clinic.services.filter(({ id }) => !used.has(id))].slice(0, limit)
}

export function clinicServicePhotos(clinic: PublicClinic) {
  return new Map(
    [...(clinic.featured ?? []), ...(clinic.servicePhotos ?? [])].map(({ serviceId, photoUrl }) => [
      serviceId,
      photoUrl,
    ]),
  )
}

/**
 * Every photo the space published: the gallery first, then the service photos (also edited in
 * the client area editor), without repeats.
 */
export function allGalleryPhotos(clinic: PublicClinic) {
  return [
    ...new Set([
      ...(clinic.gallery ?? []),
      ...[...clinicServicePhotos(clinic).values()].filter((url): url is string => Boolean(url)),
    ]),
  ]
}
