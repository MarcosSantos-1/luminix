// Public space data (search, services, address) comes from the Luminix site, the same projection
// as the clinic page. Private data (account, record, bookings) goes through src/store.tsx.
const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://luminix.beauty').replace(/\/$/, '')

export type SpaceSummary = {
  slug: string
  code: string | null
  name: string
  theme: string
  logoUrl: string | null
  city: string | null
  address: string | null
  category: string | null
  mapQuery: string | null
  /** Record level the space will ask for (preview; the API decides after linking). */
  anamnesisLevel?: 1 | 2 | 3
  demo: boolean
}

/** Home visits (0095): travel fee, weekdays and which services go. */
/** homeOnly (0186): no studio, the visit is always at the client's home. */
export type HomeService = {
  feeCents: number
  days: number[]
  serviceIds: string[]
  homeOnly?: boolean
}

export type Service = {
  spaceCategory?: string | null
  audience?: 'men' | 'women'
  photoUrl?: string | null
  id: string
  name: string
  category: string
  description: string | null
  priceCents: number
  priceType: 'fixed' | 'from' | 'quote'
  rentalDates?: string[] | null
  durationMinutes: number
  bookingMode?: string
  promoPercent?: number | null
  promoPriceCents?: number | null
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const response = await fetch(`${WEB_URL}${path}`, { signal })
    return response.ok ? ((await response.json()) as T) : null
  } catch {
    return null
  }
}

export async function searchSpaces(query: string, signal?: AbortSignal) {
  const data = await get<{ spaces: SpaceSummary[] }>(
    `/api/espacos?q=${encodeURIComponent(query)}`,
    signal,
  )
  return data?.spaces ?? null
}

export type Banner = { id: string; title: string; imageUrl: string; serviceId: string | null }

export async function loadSpace(slug: string) {
  return get<{
    summary: SpaceSummary
    clinic: {
      spaceCategory?: string | null
      heroCategory?: string | null
      services: Service[]
      whatsapp?: string | null
      homeService?: HomeService | null
      /** Approved 2:1 banners of released rentals. */
      banners?: Banner[]
      /** Services the clinic pinned to the home, in its chosen order. */
      clientApp?: { services?: string[] }
      featured?: { serviceId: string; photoUrl: string | null }[]
      servicePhotos?: { serviceId: string; photoUrl: string | null }[]
    }
  }>(`/api/espacos/${encodeURIComponent(slug)}`)
}

/** Space codes look like KW-4374: two letters, a hyphen, four digits. */
export function maskSpaceCode(input: string) {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const letters = clean.slice(0, 2).replace(/[^A-Z]/g, '')
  const digits = letters.length === 2 ? clean.slice(2).replace(/\D/g, '').slice(0, 4) : ''
  return digits ? `${letters}-${digits}` : letters
}

export const isCompleteSpaceCode = (value: string) => /^[A-Z]{2}-\d{4}$/.test(value)

export function formatMoney(cents: number) {
  return `R$ ${(cents / 100)
    .toFixed(2)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
}

export function priceLabel(service: Service) {
  if (service.priceType === 'quote') return 'Sob consulta'
  const value = formatMoney(service.promoPriceCents ?? service.priceCents)
  return service.priceType === 'from' ? `A partir de ${value}` : value
}

/** What a booked visit costs, honest about prices the space has not set yet. */
export function visitPrice(item: {
  priceCents: number
  priceType?: 'fixed' | 'from' | 'quote'
  priceAgreed?: boolean
  packageName?: string | null
}) {
  const open = !item.priceAgreed && !item.packageName
  if (open && item.priceType === 'quote') return 'Sob consulta'
  if (item.priceCents <= 0) return null
  return open && item.priceType === 'from'
    ? `A partir de ${formatMoney(item.priceCents)}`
    : formatMoney(item.priceCents)
}

export function durationLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return rest ? `${Math.floor(minutes / 60)}h${String(rest).padStart(2, '0')}` : `${minutes / 60}h`
}

/** How long a visit takes: a combo that pauses at lunch says until when, not 6h30. */
export function visitLength(visit: { durationMinutes: number; endsAt?: string | null }) {
  return visit.endsAt ? `até ${visit.endsAt}` : durationLabel(visit.durationMinutes)
}

export const effectivePrice = (service: Pick<Service, 'priceCents' | 'promoPriceCents'>) =>
  service.promoPriceCents ?? service.priceCents
