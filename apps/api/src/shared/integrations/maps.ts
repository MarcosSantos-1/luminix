/**
 * Google Maps on the server (key GOOGLE_MAPS_API_KEY, never sent to browsers).
 * Address search tries Places API (New) and falls back to the Geocoding API, which is the one
 * already enabled for the project: search works either way and gets better when Places is on.
 */
export type GeoPoint = { lat: number; lng: number }
export type AddressMatch = GeoPoint & { label: string }

const timeout = 8_000
// Places denied (not enabled): skip it for a while instead of paying a failed call each time.
let placesDeniedUntil = 0
const geocodeCache = new Map<string, { point: GeoPoint | null; until: number }>()

function key() {
  return process.env.GOOGLE_MAPS_API_KEY?.trim() || null
}

const isPoint = (lat: unknown, lng: unknown): lat is number =>
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180

async function searchPlaces(apiKey: string, query: string): Promise<AddressMatch[] | null> {
  if (Date.now() < placesDeniedUntil) return null
  const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'places.formattedAddress,places.location',
    },
    body: JSON.stringify({
      textQuery: query,
      languageCode: 'pt-BR',
      regionCode: 'BR',
      maxResultCount: 5,
    }),
    signal: AbortSignal.timeout(timeout),
  })
  if (response.status === 403) {
    placesDeniedUntil = Date.now() + 10 * 60_000
    return null
  }
  if (!response.ok) return null
  const body = (await response.json()) as {
    places?: { formattedAddress?: string; location?: { latitude?: unknown; longitude?: unknown } }[]
  }
  return (body.places ?? []).flatMap((place) => {
    const lat = place.location?.latitude
    const lng = place.location?.longitude
    return place.formattedAddress && isPoint(lat, lng)
      ? [{ label: place.formattedAddress, lat, lng: lng as number }]
      : []
  })
}

async function geocodeAll(apiKey: string, address: string): Promise<AddressMatch[]> {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json')
  url.searchParams.set('address', address)
  url.searchParams.set('components', 'country:BR')
  url.searchParams.set('region', 'br')
  url.searchParams.set('language', 'pt-BR')
  url.searchParams.set('key', apiKey)
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) })
  if (!response.ok) return []
  const body = (await response.json()) as {
    status?: string
    results?: {
      formatted_address?: string
      geometry?: { location?: { lat?: unknown; lng?: unknown } }
    }[]
  }
  if (body.status !== 'OK') return []
  return (body.results ?? []).slice(0, 5).flatMap((result) => {
    const lat = result.geometry?.location?.lat
    const lng = result.geometry?.location?.lng
    return result.formatted_address && isPoint(lat, lng)
      ? [{ label: result.formatted_address, lat, lng: lng as number }]
      : []
  })
}

/** Up to 5 addresses in Brazil for what the client typed; null when Maps is not configured. */
export async function searchAddresses(query: string): Promise<AddressMatch[] | null> {
  const apiKey = key()
  if (!apiKey) return null
  const places = await searchPlaces(apiKey, query).catch(() => null)
  if (places?.length) return places
  return geocodeAll(apiKey, query).catch(() => [])
}

/** One point for a written address (cached for a day; the clinic's own address repeats a lot). */
export async function geocodeAddress(address: string): Promise<GeoPoint | null> {
  const apiKey = key()
  const text = address.trim()
  if (!apiKey || text.length < 5) return null
  const now = Date.now()
  const cached = geocodeCache.get(text)
  if (cached && cached.until > now) return cached.point
  const found = await geocodeAll(apiKey, text).catch(() => null)
  if (found === null) return null
  const point = found[0] ? { lat: found[0].lat, lng: found[0].lng } : null
  if (geocodeCache.size > 2_000) geocodeCache.clear()
  geocodeCache.set(text, { point, until: now + 86_400_000 })
  return point
}

/** Straight-line distance in meters (haversine). */
export function distanceMeters(from: GeoPoint, to: GeoPoint) {
  const radius = 6_371_000
  const rad = (value: number) => (value * Math.PI) / 180
  const dLat = rad(to.lat - from.lat)
  const dLng = rad(to.lng - from.lng)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLng / 2) ** 2
  return Math.round(2 * radius * Math.asin(Math.sqrt(a)))
}
