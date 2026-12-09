import { isClinicRef } from '@/lib/clinic-ref'
import { staffApiWrite } from '@/lib/staff-api-proxy'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Rename, move or send to/restore from the trash. */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ clinicId: string; itemId: string }> },
) {
  const { clinicId, itemId } = await params
  if (!isClinicRef(clinicId) || !uuid.test(itemId))
    return Response.json({ error: 'Not found' }, { status: 404 })
  return staffApiWrite(request, `/clinics/${clinicId}/library/items/${itemId}`)
}

/** Permanent deletion of a photo that is already in the trash. */
export const DELETE = PUT
