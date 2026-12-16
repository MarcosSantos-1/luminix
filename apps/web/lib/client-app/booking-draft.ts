/**
 * What she had picked on the site when the page had to leave: Google/Apple open in the same window
 * on phones, and the health record has its own page. Coming back, the booking reopens where it was.
 */
export type BookingDraft = {
  slug: string
  serviceId: string
  day: string
  time: string
  professional: string | null
}

const KEY = 'luminix.agendamento'
/** Long enough for a sign-in and a health record; short enough not to surprise on a later visit. */
const TTL = 60 * 60_000

export function saveBookingDraft(draft: BookingDraft, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...draft, at: now }))
  } catch {
    // Without storage she picks the day again.
  }
}

export function readBookingDraft(slug: string, now = Date.now()): BookingDraft | null {
  try {
    const found = JSON.parse(localStorage.getItem(KEY) ?? 'null') as
      (BookingDraft & { at: number }) | null
    if (!found || found.slug !== slug || now - found.at > TTL) return null
    const { serviceId, day, time, professional } = found
    return { slug, serviceId, day, time, professional }
  } catch {
    return null
  }
}

export function clearBookingDraft() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nothing to clear.
  }
}

/** A `?voltar=` target is followed only inside this site. */
export function safeReturnPath(value: string | null) {
  return value && /^\/(?![/\\])[^\s\\]*$/.test(value) ? value : null
}
