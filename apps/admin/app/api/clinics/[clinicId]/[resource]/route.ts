import { isClinicRef } from '@/lib/clinic-ref'
import { staffApiGet, staffApiWrite } from '@/lib/staff-api-proxy'

const notFound = () =>
  Response.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })

const readable = [
  'context',
  'settings',
  'onboarding',
  'overview',
  'clients',
  'contacts',
  'agenda',
  'profile',
  'booking-rules',
  'slug',
  'team',
  'staff',
  'catalog',
  'dashboard',
  'finance',
  'reports',
  'marketing',
  'inventory',
  'activity',
  'notices',
  'announcements',
  'search',
  'account',
  'closures',
  'access-levels',
  'billing',
  'client-app',
  'first-steps',
] as const
const writable = [
  'onboarding',
  'availability',
  'schedule-plan',
  'holiday-defaults',
  'theme',
  'space-kind',
  'profile',
  'booking-rules',
  'slug',
  'account',
  'access-levels',
  'client-app',
  'home-service',
] as const

export async function GET(
  request: Request,
  { params }: { params: Promise<{ clinicId: string; resource: string }> },
) {
  const { clinicId, resource } = await params
  const match = readable.find((item) => item === resource)
  if (!isClinicRef(clinicId) || !match) return notFound()
  return staffApiGet(request, `/clinics/${clinicId}/${match}`)
}
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ clinicId: string; resource: string }> },
) {
  const { clinicId, resource } = await params
  const match = writable.find((item) => item === resource)
  if (!isClinicRef(clinicId) || !match) return notFound()
  return staffApiWrite(request, `/clinics/${clinicId}/${match}`)
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ clinicId: string; resource: string }> },
) {
  const { clinicId, resource } = await params
  if (
    !isClinicRef(clinicId) ||
    !['clients', 'contacts', 'appointments', 'staff', 'closures'].includes(resource)
  )
    return notFound()
  return staffApiWrite(
    request,
    resource === 'clients'
      ? `/clinics/${clinicId}/clients`
      : resource === 'contacts'
        ? `/clinics/${clinicId}/contacts`
        : resource === 'staff'
          ? `/clinics/${clinicId}/staff`
          : resource === 'closures'
            ? `/clinics/${clinicId}/closures`
            : `/clinics/${clinicId}/appointments`,
  )
}

/** Only the imported contact list can be cleared as a whole. */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ clinicId: string; resource: string }> },
) {
  const { clinicId, resource } = await params
  if (!isClinicRef(clinicId) || resource !== 'contacts') return notFound()
  return staffApiWrite(request, `/clinics/${clinicId}/contacts`)
}
