import { isClinicRef } from '@/lib/clinic-ref'
import { staffApiAiWrite } from '@/lib/staff-api-proxy'

// The model can take more than a minute to read a long price list.
export const maxDuration = 180

export async function POST(
  request: Request,
  { params }: { params: Promise<{ clinicId: string }> },
) {
  const { clinicId } = await params
  if (!isClinicRef(clinicId))
    return Response.json(
      { error: 'Not found' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    )
  return staffApiAiWrite(request, `/clinics/${clinicId}/onboarding/service-import`)
}
